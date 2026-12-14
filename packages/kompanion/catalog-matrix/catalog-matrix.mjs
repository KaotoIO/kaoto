/**
 * Runs the Kompanion against every Camel version of the Kaoto catalog (@kaoto/camel-catalog), see README.md here.
 *
 *   node catalog-matrix.mjs entries                Prints the catalog entries as JSON, for a GitHub Actions matrix
 *   node catalog-matrix.mjs run <entry> [<cell>]   Runs the cells of one entry, e.g. `run main-4.23.0 camel-run/file`
 *   node catalog-matrix.mjs summary <dir>...       Merges the results.tsv files of the runs into Markdown tables
 *
 * `run` and `summary` compare the results with known-failures.tsv and exit with 1 when a result differs: a step that
 * fails without being known, or a known failure that passes now (remove it from the file then).
 *
 * `run` needs the Kompanion runner jar (`./mvnw package -pl kaoto-kompanion -am -DskipTests`), Java and JBang on the
 * PATH, and writes to target/catalog-matrix/<entry>.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const KOMPANION = resolve(HERE, '..');
const REPO = resolve(KOMPANION, '../..');
const FIXTURES = join(KOMPANION, 'kaoto-e2e-fixtures');
const ROUTE = join(FIXTURES, 'file-main/src/main/resources/camel/fixture.camel.yaml');
const OUT = join(KOMPANION, 'target/catalog-matrix');
const MVNW = join(KOMPANION, process.platform === 'win32' ? 'mvnw.cmd' : 'mvnw');

const RUNTIMES = { Main: 'main', 'Spring Boot': 'spring-boot', Quarkus: 'quarkus' };
const STEPS = [
  'ready',
  'route-stop',
  'route-start',
  'route-suspend',
  'route-resume',
  'route-unknown',
  'inject',
  'send-inout',
  'send-failing',
  'inject-base64',
  'trace-on',
  'trace-off',
  'reset-stats',
  'route-dump',
  'action-422',
  'subscription',
  'worker-stop',
  'jvm-exit',
];
/** Minutes until the Kompanion must have found the app: camel run first downloads its dependencies */
const START_MINUTES = { maven: 3, 'camel-run': { main: 5, 'spring-boot': 12, quarkus: 12 } };
const RED_HAT_MAVEN_REPOSITORY = 'https://maven.repository.redhat.com/ga/';
const WEBSOCKET_PROPERTIES = [
  'camel.cli.transport=websocket',
  'camel.cli.websocket.url={WSURL}',
  'camel.cli.websocket.token={TOKEN}',
];

// ---- catalog ----

/** The Camel entries of the catalog the workspace installed */
function catalogEntries() {
  const index = join(REPO, 'node_modules/@kaoto/camel-catalog/dist/camel-catalog/index.json');
  const { definitions } = JSON.parse(readFileSync(index, 'utf8'));
  return definitions
    .filter((d) => RUNTIMES[d.runtime])
    .map((d) => ({ ...d, id: `${RUNTIMES[d.runtime]}-${d.version}`, kind: RUNTIMES[d.runtime] }));
}

/** major.minor of a version such as 4.18.3.redhat-00005 */
function minor(version) {
  const [major, min] = version.split(/[.-]/).map(Number);
  return major * 1000 + min;
}

const atLeast = (version, wanted) => minor(version) >= minor(wanted);
const isRedHatBuild = (version) => version.includes('.redhat-');

/** The cells of an entry: launch/transport. The WebSocket transport needs Camel 4.23 */
function cells(entry) {
  const transports = atLeast(entry.camelCatalogVersion, '4.23') ? ['file', 'websocket'] : ['file'];
  return ['maven', 'camel-run'].flatMap((launch) => transports.map((transport) => `${launch}/${transport}`));
}

// ---- launch commands ----

/** Builds the fixture app of the entry with Maven; returns the command that starts it */
function buildMavenApp(entry, logFile) {
  const dir = join(FIXTURES, 'catalog-matrix', entry.kind);
  const properties = {
    main: () => [`-Dcamel.version=${entry.camelCatalogVersion}`],
    'spring-boot': () => [
      `-Dspring-boot.version=${entry.frameworkVersion}`,
      `-Dcamel-spring-boot.version=${entry.runtimeProviderVersion}`,
    ],
    quarkus: () => [
      `-Dquarkus.platform.group-id=${isRedHatBuild(entry.frameworkVersion) ? 'com.redhat.quarkus.platform' : 'io.quarkus.platform'}`,
      `-Dquarkus.platform.version=${entry.frameworkVersion}`,
      `-Dcamel-quarkus.version=${entry.runtimeProviderVersion}`,
    ],
  }[entry.kind]();
  const build = spawnSync(MVNW, ['-B', '-f', join(dir, 'pom.xml'), 'clean', 'package', ...properties], {
    encoding: 'utf8',
  });
  appendFileSync(logFile, build.stdout + build.stderr);
  if (build.status !== 0) {
    return null;
  }
  const start = {
    main: ['-cp', `${join(dir, 'target/classes')}:${join(dir, 'target/lib')}/*`, 'org.apache.camel.main.Main'],
    'spring-boot': ['-jar', join(dir, 'target/app.jar')],
    quarkus: ['-jar', join(dir, 'target/quarkus-app/quarkus-run.jar')],
  }[entry.kind];
  return { dir, command: (transport) => ['java', ...systemProperties(transport), ...start] };
}

function systemProperties(transport) {
  return transport === 'websocket' ? WEBSOCKET_PROPERTIES.map((p) => `-D${p}`) : ['-Duser.home={HOME}'];
}

/**
 * The camel run command the VS Code extension builds for the entry with its default settings (JBang executor, run
 * arguments, Red Hat Maven repository with `#repos`). Keep it in step with packages/kaoto-vscode/src/executors:
 * JBangExecutor (system properties), CamelCommandAPI.run and CamelSettingsHelper (arguments).
 */
function camelRunCommand(entry, transport, port) {
  // the version the extension calls the Camel version: the Quarkus platform for Quarkus
  const camelVersion = entry.kind === 'quarkus' ? entry.frameworkVersion : entry.camelCatalogVersion;
  const useManagementPort = entry.kind !== 'main' || atLeast(camelVersion, '4.14');
  const websocket = transport === 'websocket' ? WEBSOCKET_PROPERTIES.flatMap((p) => ['--prop', p]) : [];
  const repos = isRedHatBuild(camelVersion) ? [`--repos=#repos,${RED_HAT_MAVEN_REPOSITORY}`] : [];
  return [
    'jbang',
    `-Dcamel.jbang.version=${entry.cliVersion}`,
    ...jbangSystemProperties(entry, camelVersion),
    'camel@apache/camel',
    'run',
    'fixture.camel.yaml',
    useManagementPort ? `--management-port=${port}` : `--port=${port}`,
    ...runtimeArgument(entry, camelVersion),
    '--dev',
    '--logging-level=info',
    '*.xsl',
    ...websocket,
    ...versionArguments(entry, camelVersion),
    ...repos,
  ];
}

/** The system properties of JBang for the runtime (JBangExecutor) */
function jbangSystemProperties(entry, camelVersion) {
  if (entry.kind === 'spring-boot') {
    return [
      `-Dcamel.jbang.camelSpringBootVersion=${entry.runtimeProviderVersion}`,
      `-Dcamel.jbang.springBootVersion=${entry.frameworkVersion}`,
    ];
  }
  if (entry.kind !== 'quarkus') {
    return [];
  }
  const redHat = isRedHatBuild(camelVersion)
    ? [
        '-Dcamel.jbang.quarkusGroupId=com.redhat.quarkus.platform',
        '-Dcamel.jbang.quarkus.platform.url=https://registry.quarkus.redhat.com/client/platforms',
        '-Dcamel.jbang.quarkusExtensionRegistryBaseUri=https://registry.quarkus.redhat.com/',
      ]
    : [];
  return [`-Dcamel.jbang.quarkusVersion=${camelVersion}`, ...redHat];
}

/**
 * --runtime: the runtime for Spring Boot and Quarkus. Camel Main runs in the Camel CLI itself, camel-main before Camel
 * CLI 4.23 and jbang since; none when the CLI of JBang and the one of --camel-version disagree.
 */
function runtimeArgument(entry, camelVersion) {
  if (entry.kind !== 'main') {
    return [`--runtime=${entry.kind}`];
  }
  const runtimes = new Set([entry.cliVersion, camelVersion].map((v) => (atLeast(v, '4.23') ? 'jbang' : 'camel-main')));
  return runtimes.size === 1 ? [`--runtime=${[...runtimes][0]}`] : [];
}

/** The version arguments of the runtime (CamelSettingsHelper) */
function versionArguments(entry, camelVersion) {
  if (entry.kind === 'main') {
    return [`--camel-version=${camelVersion}`];
  }
  if (entry.kind === 'quarkus') {
    const groupId = isRedHatBuild(camelVersion) ? ['--quarkus-group-id=com.redhat.quarkus.platform'] : [];
    return [`--quarkus-version=${entry.frameworkVersion}`, ...groupId];
  }
  return [
    `--camel-spring-boot-version=${entry.runtimeProviderVersion}`,
    `--spring-boot-version=${entry.frameworkVersion}`,
  ];
}

// ---- run ----

function runEntry(id, only) {
  const entry = catalogEntries().find((e) => e.id === id);
  if (!entry) {
    throw new Error(
      `No catalog entry ${id}; known: ${catalogEntries()
        .map((e) => e.id)
        .join(', ')}`,
    );
  }
  const dir = join(OUT, id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const results = join(dir, 'results.tsv');

  let mavenApp;
  let port = 18080;
  for (const cell of cells(entry).filter((c) => !only || c === only)) {
    const [launch, transport] = cell.split('/');
    const cellDir = join(dir, cell.replace('/', '-'));
    mkdirSync(cellDir, { recursive: true });
    let command;
    let workDir;
    if (launch === 'maven') {
      mavenApp ??= buildMavenApp(entry, join(dir, 'maven-build.log')) ?? false;
      if (!mavenApp) {
        appendFileSync(
          results,
          `${launch}\t${transport}\t${id}\tready\tFAIL\tthe Maven build failed (maven-build.log)\n`,
        );
        continue;
      }
      command = mavenApp.command(transport);
      workDir = mavenApp.dir;
    } else {
      workDir = join(cellDir, 'app');
      mkdirSync(workDir, { recursive: true });
      copyFileSync(ROUTE, join(workDir, 'fixture.camel.yaml'));
      command = camelRunCommand(entry, transport, port++);
    }
    console.log(`::group::${id} ${cell}: ${command.join(' ')}`);
    const minutes = launch === 'maven' ? START_MINUTES.maven : START_MINUTES['camel-run'][entry.kind];
    const it = spawnSync(
      MVNW,
      ['-B', 'verify', '-pl', 'kaoto-e2e', '-Dit.test=CatalogMatrixE2EIT', '-Dspotless.check.skip=true'],
      {
        cwd: KOMPANION,
        encoding: 'utf8',
        env: {
          ...process.env,
          MATRIX_COMMAND: command.join('\n'),
          MATRIX_WORKDIR: workDir,
          MATRIX_LAUNCH: launch,
          MATRIX_TRANSPORT: transport,
          MATRIX_ENTRY: id,
          MATRIX_CAMEL_VERSION: entry.camelCatalogVersion,
          MATRIX_START_SECONDS: String(minutes * 60),
          MATRIX_RESULTS: results,
          MATRIX_LOG_DIR: cellDir,
        },
      },
    );
    appendFileSync(join(cellDir, 'maven.log'), it.stdout + it.stderr);
    const rows = readResults(results).filter((r) => r.launch === launch && r.transport === transport);
    if (rows.length === 0) {
      appendFileSync(results, `${launch}\t${transport}\t${id}\tready\tFAIL\tthe test did not run (maven.log)\n`);
    }
    console.log(rows.map((r) => `${r.step}=${r.result}`).join(' '));
    console.log('::endgroup::');
  }
  return report([results]);
}

// ---- results ----

function readResults(file) {
  if (!existsSync(file)) {
    return [];
  }
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [launch, transport, entry, step, result, detail = ''] = line.split('\t');
      return { launch, transport, entry, step, result, detail };
    });
}

/** known-failures.tsv: launch, transport, entry, step (globs with *), reason */
function knownFailures() {
  return readFileSync(join(HERE, 'known-failures.tsv'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() && !line.startsWith('#'))
    .map((line) => {
      const [launch, transport, entry, step, reason] = line.split('\t');
      return { patterns: [launch, transport, entry, step].map(glob), reason };
    });
}

function glob(pattern) {
  const regex = pattern.replace(/[.+?^${}()|[\]\\]/g, String.raw`\$&`).replaceAll('*', '.*');
  return new RegExp(`^${regex}$`);
}

function knownFailure(row, known) {
  const values = [row.launch, row.transport, row.entry, row.step];
  return known.find((k) => k.patterns.every((p, i) => p.test(values[i])));
}

/** Compares the rows with the known failures: OK, FAIL (unexpected), KNOWN (expected FAIL), FIXED (known but passes) */
function verdict(row, known) {
  const expected = knownFailure(row, known);
  if (row.result === 'SKIP') {
    return 'SKIP';
  }
  if (row.result === 'FAIL') {
    return expected ? 'KNOWN' : 'FAIL';
  }
  return expected ? 'FIXED' : 'OK';
}

const byName = (a, b) => a.localeCompare(b);
const ESCAPED_PIPE = String.raw`\|`;

const ICONS = { OK: '✅', FAIL: '❌', KNOWN: '⚠️', FIXED: '🆕', SKIP: '➖' };

/** Writes one table per launch and transport, to the job summary on GitHub; returns the exit code */
function report(files) {
  const known = knownFailures();
  const rows = files.flatMap(readResults);
  const lines = [];
  const groups = [...new Set(rows.map((r) => `${r.launch}/${r.transport}`))].sort(byName);
  for (const group of groups) {
    const inGroup = rows.filter((r) => `${r.launch}/${r.transport}` === group);
    lines.push(
      `### ${group}`,
      '',
      `| Catalog entry | ${STEPS.join(' | ')} |`,
      `|---|${STEPS.map(() => ':-:').join('|')}|`,
    );
    for (const entry of [...new Set(inGroup.map((r) => r.entry))].sort(byName)) {
      const cellsOfEntry = STEPS.map((step) => {
        const row = inGroup.find((r) => r.entry === entry && r.step === step);
        return row ? ICONS[verdict(row, known)] : ' ';
      });
      lines.push(`| ${entry} | ${cellsOfEntry.join(' | ')} |`);
    }
    lines.push('');
  }
  const changed = rows.filter((r) => ['FAIL', 'FIXED'].includes(verdict(r, known)));
  lines.push(
    `${ICONS.OK} passes, ${ICONS.KNOWN} known failure (known-failures.tsv), ${ICONS.FAIL} new failure, ` +
      `${ICONS.FIXED} known failure that passes now, ${ICONS.SKIP} skipped`,
    '',
  );
  if (changed.length > 0) {
    lines.push('#### Changed results', '', '| Launch | Entry | Step | Result | Detail |', '|---|---|---|---|---|');
    for (const r of changed) {
      const detail = verdict(r, known) === 'FIXED' ? `passes; known as: ${knownFailure(r, known).reason}` : r.detail;
      // a | would end the table cell
      const cell = detail.replaceAll('|', ESCAPED_PIPE);
      lines.push(`| ${r.launch}/${r.transport} | ${r.entry} | ${r.step} | ${r.result} | ${cell} |`);
    }
    lines.push('');
  }
  const markdown = lines.join('\n');
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  }
  return changed.length > 0 ? 1 : 0;
}

/** The results.tsv files under the given directories */
function resultFiles(dirs) {
  return dirs.flatMap((dir) =>
    readdirSync(dir, { recursive: true })
      .filter((f) => String(f).endsWith('results.tsv'))
      .map((f) => join(dir, String(f))),
  );
}

// ---- main ----

const [command, ...args] = process.argv.slice(2);
switch (command) {
  case 'entries':
    console.log(JSON.stringify(catalogEntries().map((e) => e.id)));
    break;
  case 'run':
    process.exitCode = runEntry(args[0], args[1]);
    break;
  case 'summary':
    process.exitCode = report(resultFiles(args));
    break;
  default:
    console.error('Usage: catalog-matrix.mjs entries | run <entry> [<launch>/<transport>] | summary <dir>...');
    process.exitCode = 2;
}
