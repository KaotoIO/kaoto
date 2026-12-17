# Kaoto 2.15 released

We are happy to announce that a new version of the extension has been released!

<img src="./featured.png" alt="Kaoto 2.15" width="75%">

## Key highlights of this release

Kaoto now runs Camel commands with the **Camel Launcher** by default, instead of Camel JBang. We would appreciate your feedback. This release also brings the **Camel Language Server** to the source editor: completion, validation and documentation while you edit Camel routes, Kamelets and application properties as text. The editor gets a **new look** that follows your VS Code theme as you switch it, and the **canvas** gets a clearer selection indicator and context menus you can open from the keyboard. New routes, Kamelets and Pipes are created from **starter templates** without Camel JBang, **Citrus tests** show their results on the canvas, the **DataMapper** can validate its output against the target schema, and the **Infrastructure view** is now available by default. Please also read the **Heads-up** section below: a few things work differently now.

---

### Camel Launcher is now the default executor

Kaoto now runs Camel commands with the [Camel Launcher](https://camel.apache.org/manual/camel-jbang-launcher.html) by default, instead of Camel JBang. To run, export and deploy your integrations, you only need Java 17 or newer, from `JAVA_HOME` or the `PATH`: Kaoto downloads the launcher for you.

**Known limitation:** deploying does not work yet with the Red Hat catalogs of Camel Main, which include the default catalog, because the Maven build needs two plugins that are not available in a Red Hat version. A fix is in progress and will come soon in a future version of Kaoto. Until then, select a community catalog, such as Camel Main 4.22.2, to deploy your integration. Running and exporting work with the Red Hat catalogs.

You still need JBang for Citrus tests that run a Camel route, because Citrus starts the route with JBang, and for catalogs without a Camel Launcher, such as Camel 4.10.

We would appreciate your feedback. If you run into problems, please tell us in the [GitHub discussions](https://github.com/orgs/KaotoIO/discussions) or [create an issue](https://github.com/KaotoIO/kaoto/issues/new/choose). To go back to Camel JBang, set `kaoto.executor.type` to `jbang`.

---

### Camel Language Server in the source editor

Kaoto now starts the [Camel Language Server](https://github.com/camel-tooling/camel-language-server) for your Camel files. Open the source of a route next to the canvas, or open the file as text, and you get:

- **Completion** of EIPs and their properties, components, endpoint options and Kamelet properties, with their documentation
- **Validation** that flags unknown endpoint options and invalid values as you type
- **Hover** documentation for EIPs, endpoint options and Kamelet properties
- **Code folding** in Camel YAML, Kamelets and Camel XML

It works for Camel routes in YAML (`*.camel.yaml`) and XML (`*.camel.xml`), for Kamelets (`*.kamelet.yaml`), and for the `application*.properties` files of Camel Main, Quarkus and Spring Boot.

<p align="center">
    <img src="./camel-ls-completion.gif" alt="In the source next to the Kaoto canvas: completion of the timer options under parameters, a misspelled option flagged as unknown, and the documentation of an option on hover" width="75%">
</p>

The server follows the **runtime catalog** you picked in Kaoto, so it offers the components and options of that Camel version. It also knows your **local Kamelets** from the `kaoto.localKameletDirectories` setting (variables such as `${workspaceFolder}` included), so they show up in completion next to the catalog Kamelets, and it completes and documents Kamelet names in `templateId` and in the Kamelet EIP.

<p align="center">
    <img src="./camel-ls-kamelets.png" alt="Completion of Kamelet names for templateId, with the local greeting-source Kamelet and its description" width="60%">
</p>

The server starts when you open one of these files and stops about a minute after you close the last one. The **Camel LS** item in the status bar shows whether it is starting, running, or failed to start. It needs **Java 17 or newer**. When `JAVA_HOME` points to an older Java, Kaoto falls back to the `java` on your PATH. Kaoto downloads the server from Maven Central the first time and checks its SHA-256.

A new **Language Server** section in the settings has:

- `kaoto.lsp.enabled`: turns the server on (the default) or off
- `kaoto.lsp.serverJarPath`: runs your own server JAR instead of the downloaded one
- `kaoto.lsp.extraComponents`: adds your own Camel components to the server's catalog

---

### A new look that follows your VS Code theme

- More of the editor now uses IBM's **Carbon design system**: the properties forms, the icons, the loading indicators, the REST DSL import wizard, and the Beans and REST editors, along with new empty-state illustrations
- With the `kaoto.colorTheme` setting on `auto` (the default), open Kaoto editors **follow a VS Code theme change right away**. You no longer have to reopen them
- The editor now talks to VS Code through a new, lighter **host bridge** that replaces the KIE tools. If the connection to VS Code is lost, the editor stops editing and shows the error with a **Retry** button, so your canvas changes are not silently lost
- When the source **cannot be parsed**, the canvas says so and shows the parser's message, and canvas edits wait until the file is fixed. The content of the file is preserved

<p align="center">
    <img src="./theme-follows-vscode.gif" alt="The Kaoto canvas switching from the light to the dark theme together with VS Code" width="75%">
</p>

<p align="center">
    <img src="./broken-file.png" alt="The canvas of a route that cannot be parsed, showing the parser message" width="60%">
</p>

---

### Canvas: clearer selection and keyboard menus

- A single indicator now shows **hover** (a thin grey line), **selection** (a solid line with a tint) and **keyboard focus** (a dashed line) around steps, groups and placeholders, so a selected step still shows where the focus is
- **Context menus from the keyboard**: press `Shift+F10` or the Menu key on a step, a group or the canvas, then use the arrow keys, `Enter` and `Escape`
- **Arrow keys** now reach route groups, follow the order of route configurations, and stay within each route
- **Escape** closes the properties panel from an empty search field
- The **catalog** scrolls through all its tiles instead of showing them in pages of 50
- New icons for the **OpenAI** and **AI Tool** components

<p align="center">
    <img src="./canvas-keyboard.gif" alt="Moving between canvas steps with the arrow keys, then duplicating a step from its context menu opened with Shift+F10" width="75%">
</p>

---

### New files from starter templates, without Camel JBang

The **New File...** menu of the Integrations view now creates Camel routes (YAML or XML), Kamelets (source, action or sink) and Pipes from the starter templates of the Kaoto catalog, instead of running `camel init` and `camel bind`. Creating these files no longer needs Camel JBang, and new routes come with an id, so the Integrations view no longer shows "(missing id)". New Citrus tests are still created with the Camel CLI.

<p align="center">
    <img src="./new-route-from-template.gif" alt="Creating a new Camel route from the Integrations view, which opens on the canvas" width="75%">
</p>

---

### Citrus tests: results on the canvas

- After a test run, each test action on the canvas is highlighted **green** when it passed or **red** when it failed, and a failed action shows its error in a tooltip
- The **Citrus 5.2.0** catalog is included. It names test action groups with `:` (for example `camel:cli:cmd:send`), and Kaoto supports both this and the older `-` naming
- Nested test action groups keep their properties in the right place in the YAML
- Running a route next to a Citrus test no longer fails with `named capturing group is missing trailing '}'`: the `test/` folder made Camel load its test plugin. Integrations now run with `--skip-plugins`, so no Camel plugins are loaded when you run them

<p align="center">
    <img src="./citrus-test-results.png" alt="A Citrus test on the canvas with passed actions in green and a failed action in red with its error" width="75%">
</p>

---

### DataMapper: output validation and better schema support

- **Output validation**: tick **Validate output** on a DataMapper step, and Kaoto adds a validator to the step that checks the transformed message against the target XML schema at runtime. The option is in the step's properties and in the DataMapper settings, and it turns on by itself the first time you attach a target schema. Validation against JSON schemas will follow
- **Namespace prefixes**: the prefixes declared in your XSLT now win over the ones from the metadata and the schemas, a namespace no longer gets duplicate aliases, and you get a warning when an element re-declares a prefix with another namespace
- **Improved XML schema support**: schemas that use `xs:redefine` now load, and the redefined types, groups and attribute groups show up in the document tree. Before, they were silently ignored. Types are looked up from the entry schema first across several schema files, a duplicate `targetNamespace` is reported, and JSON schema `$ref` references across files are resolved. The schema order of the generated XSLT is also more robust: `xsl:copy-of` and choice members are placed where the target schema declares them, and attributes copied with `xsl:copy-of` are written before child elements, so the output keeps validating against the schema
- **Optional-to-optional mappings stay simple**: the `xsl:if` that Kaoto adds between two optional fields is now hidden. The mapping looks like a plain 1-to-1 line and the field's **Opt** badge shows it is guarded; hover the badge to see the condition. **Remove optional guard** in the field menu writes the field always, and editing the XPath into anything else shows the `if` again
- **XPath editor**: new **Hide all variables** and **Hide all parameters** actions
- The field popover shows both the **own and the effective occurrences** of a field
- **Export**: exporting a route to a Quarkus or Spring Boot project now also copies the DataMapper's `.kaoto` metadata, XSLT and schema files

<p align="center">
    <img src="./datamapper-output-validation.png" alt="A DataMapper step with Validate output ticked in its properties, and the validator that Kaoto added to the step in the route source" width="75%">
</p>

<p align="center">
    <img src="./datamapper-optional-guard.png" alt="A DataMapper mapping between two optional fields drawn as a plain mapping, with the hover text of the Opt badge explaining the hidden guard and the field menu offering Remove optional guard" width="60%">
</p>

<p align="center">
    <img src="./datamapper-hide-all.gif" alt="The XPath editor with three variables and four parameters listed. Clicking Hide all variables and then Hide all parameters empties the list" width="75%">
</p>

<p align="center">
    <img src="./datamapper-field-details.png" alt="The field details popover of a field in a repeating choice, showing Min and Max Occurs 1 and 1, and Effective Min and Max Occurs 0 and unbounded" width="60%">
</p>

---

### Infrastructure view, now available by default

The Infrastructure view no longer needs the `kaoto.infrastructure.enabled` setting, which has been removed. Services that come with a web UI get two new actions: **Open UI in VS Code**, which opens the UI in a VS Code tab, and **Open UI in Browser**. When a service supports a UI that is not running, the view says so.

<p align="center">
    <img src="./infrastructure-open-ui.png" alt="The Infrastructure view with the context menu of a running Kafka service, and the Kafka UI open in a VS Code tab" width="75%">
</p>

---

### Heads-up

> **Run arguments:** `--skip-plugins` was added to the default of the `kaoto.executor.runArguments` and `kaoto.executor.runFolderOrWorkspaceArguments` settings. If you set these settings yourself, your values stay as they are. If your integrations need a Camel plugin, remove `--skip-plugins` from these settings. Camel 4.13 and older do not have this option, so Kaoto leaves it out for them.

> **Running Spring Boot and Quarkus on Windows:** with Camel 4.21 and newer, `--dev` needs symbolic links, which Windows does not permit by default, and the run failed ([CAMEL-28391](https://issues.apache.org/jira/browse/CAMEL-28391)). Kaoto now leaves `--dev` out of these runs and logs it in the Kaoto output. Stop the integration and run it again to apply your changes.

> **Red Hat Maven repository:** `kaoto.executor.redHatMavenRepository.global` is now `kaoto.executor.redHatMavenRepositoryGlobal`, off by default. Setting the old name, to `true` or `false`, broke the runs of Red Hat catalogs, because VS Code read it as the value of `kaoto.executor.redHatMavenRepository`. Kaoto now ignores the old line and warns about it in the Kaoto output: remove it from your settings. Turn the new setting on only if your Camel CLI configuration sets `repos`, as Camel 4.14 and newer stop with `URI is not absolute` without it.

> **Default executor:** the default of `kaoto.executor.type` changed from `jbang` to `camel-launcher`. If you set this setting yourself, your value stays as it is. The Camel Launcher runs the Camel version of the selected runtime catalog, so Kaoto leaves `--camel-version` out of your arguments and logs it in the Kaoto output. To keep the previous behavior, set `kaoto.executor.type` to `jbang`.

> **Network access of the Camel commands:** Kaoto downloads the Camel Launcher from Maven Central (`repo1.maven.org`), or from `maven.repository.redhat.com` for the Red Hat catalogs, and the Camel commands download the dependencies of your integrations from the same hosts. The Camel CLI of Camel 4.21 to 4.23 also asks the Quarkus extension registry (`registry.quarkus.io`, or `registry.quarkus.redhat.com` for the Red Hat catalogs) for a Quarkus Platform in every run, export, deploy and Maven dependency update, also for Camel Main and Spring Boot, and fails without access to it. Kaoto now passes a Quarkus Platform version to these commands, so they work without the registry.

> **`.yml` files:** Kaoto now opens Camel routes, Kamelets and Pipes only from `.yaml` files, because Camel does not load `.yml` route files. Rename `*.camel.yml`, `*.kamelet.yml` and `*.pipe.yml` files to `.yaml`.

> **Camel Language Server:** it is on by default, needs Java 17 or newer, and downloads its JAR from Maven Central the first time. On a machine without access to Maven Central, set `kaoto.lsp.serverJarPath` to a JAR you provide, or turn the server off with `kaoto.lsp.enabled`.

> **Language Support for Apache Camel:** if you also have this extension installed, two Camel language servers work on the same files, and you see their completions twice. Keep one of them: turn off the server in Kaoto with `kaoto.lsp.enabled`, or disable the other extension for the workspace.

> **YAML extension:** while the Camel Language Server is on, Kaoto switches off the Camel YAML DSL schema that Red Hat's YAML extension applies to `*.camel.yaml` files, so their problems, completions and hovers no longer show up twice. The YAML extension still checks the YAML syntax and the basic route structure, and its status bar item shows the schema `kaoto-camel-lsp://schemas/camel-route.json` instead of **Camel YAML DSL**. Turn the server off with `kaoto.lsp.enabled` to get the Camel YAML DSL schema back.

---

### Camel Catalog

This release ships `@kaoto/camel-catalog` 0.10.21, with the **Apache Camel 4.23.0**, 4.22.2, 4.18.4, 4.14.9 and 4.10.7 catalogs, the Red Hat builds of Apache Camel **4.22**, 4.18 and 4.10, **Kamelets 4.23.0** and the new **Citrus 5.2.0** catalog.

---

For a full list of changes please refer to the [change log.](https://github.com/KaotoIO/kaoto/releases/tag/2.15.0)

### Let's Build it Together

Let us know what you think by joining us in the [GitHub discussions](https://github.com/orgs/KaotoIO/discussions).
Do you have an idea how to improve Kaoto? Would you love to see a useful feature implemented or simply ask a question? Please [create an issue](https://github.com/KaotoIO/kaoto/issues/new/choose).

### A big shoutout to our amazing contributors

Thank you to everyone who made this release possible!

Whether you are contributing code, reporting bugs, or sharing feedback in our [GitHub discussions](https://github.com/KaotoIO/kaoto/discussions), your involvement is what keeps the Camel riding! 🐫🎉
