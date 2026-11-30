/**
 * Install JBang from the archive of its GitHub release, pinned by tag and SHA-256.
 *
 * Reads RELEASE_TAG (e.g. `v0.143.0`) and EXPECTED_SHA256 (of `jbang-<version>.tar`) from the environment. The archive
 * lives at `$RUNNER_TEMP/jbang-<tag>.tar`, where the cache steps of kaoto-vscode-setup-tools restore and save it; it is
 * downloaded only when it isn't there. Either way its SHA-256 must match before it is extracted next to it.
 *
 * Writes the `bin` folder of JBang to the step output `bin-dir`, and adds it to the PATH of the next steps except on
 * Windows, where the action puts a `jbang.exe` shim on the PATH instead.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DOWNLOAD_ATTEMPTS = 3;
const RETRY_DELAY_MS = 5_000;

const { RELEASE_TAG, EXPECTED_SHA256, RUNNER_TEMP, GITHUB_OUTPUT, GITHUB_PATH } = process.env;

const version = RELEASE_TAG.replace(/^v/, '');
const archiveName = `jbang-${RELEASE_TAG}.tar`;
const archivePath = join(RUNNER_TEMP, archiveName);
const downloadUrl = `https://github.com/jbangdev/jbang/releases/download/${RELEASE_TAG}/jbang-${version}.tar`;

/** Whether trying again may help: a network error, a server error or rate limiting, but not e.g. a missing release */
const isTransient = (status) => status === undefined || status >= 500 || status === 429;

/** The archive from the release, retried a few times so that a brief network failure doesn't fail the job */
const getReleaseArchive = async () => {
  for (let attempt = 1; ; attempt++) {
    let status;
    try {
      const response = await fetch(downloadUrl);
      status = response.status;
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (!isTransient(status) || attempt === DOWNLOAD_ATTEMPTS) {
        throw new Error(`Downloading ${downloadUrl} failed after ${attempt} attempt(s): ${error.message}`);
      }
      console.log(`Downloading ${downloadUrl} failed (${error.message}), trying again`);
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempt));
    }
  }
};

const archiveIsCached = existsSync(archivePath);
const archive = archiveIsCached ? readFileSync(archivePath) : await getReleaseArchive();

const sha256 = createHash('sha256').update(archive).digest('hex');
if (sha256 !== EXPECTED_SHA256) {
  console.error(`::error::The JBang archive of ${RELEASE_TAG} has the SHA-256 ${sha256}, not ${EXPECTED_SHA256}`);
  process.exit(1);
}

if (!archiveIsCached) {
  writeFileSync(archivePath, archive);
}

/*
 * The tar of the operating system by its fixed path rather than whichever `tar` comes first on the PATH: on Windows
 * that would be the GNU tar of Git Bash, which reads the `D:` of a Windows path as a remote host.
 */
const systemTar = process.platform === 'win32' ? join(process.env.SystemRoot, 'System32', 'tar.exe') : '/usr/bin/tar';
execFileSync(systemTar, ['-xf', archiveName], { cwd: RUNNER_TEMP, stdio: 'inherit' });

const binDir = join(RUNNER_TEMP, `jbang-${version}`, 'bin');
appendFileSync(GITHUB_OUTPUT, `bin-dir=${binDir}\n`);
if (process.platform !== 'win32') {
  appendFileSync(GITHUB_PATH, `${binDir}\n`);
}
console.log(`JBang ${version} is in ${binDir}${archiveIsCached ? ' (archive from the cache)' : ''}`);
