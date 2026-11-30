# Contributing to Kaoto

Thank you for considering contributing to Kaoto! Community contributions are essential for the project's success, and we welcome bug fixes, documentation improvements, feature additions, and more.

## Getting Started

### Prerequisites

Before you start contributing, ensure that you have the following installed:

- NodeJS (>v22.x)
- yarn (4.x — exact version pinned in `package.json` under `"packageManager"`)
- Java 17+

### Setting Up the Project

1. **Fork the Repository**:
   - Fork the project to your GitHub account by clicking the 'Fork' button on the project's GitHub page.

2. **Clone Your Fork**:
   - Clone your fork using `git clone https://github.com/YOUR_USERNAME/kaoto.git`.

3. **Install Dependencies**:
   - Navigate to the cloned folder and run `yarn install` to install all necessary dependencies.

4. **Build the Project**:
   - For detailed instructions on building and running different parts of the project, refer to the [README.md](README.md).

5. **VS Code Settings** (optional):
   - `.vscode/settings.json` is not tracked, so it holds your own workspace settings, such as the SonarQube for IDE connection or `"editor.codeActionsOnSave": { "source.fixAll.eslint": "explicit" }` to fix ESLint problems on save. The shared ExTester Runner settings are in `extester.config.json`; see [From VS Code with ExTester Runner](packages/ui-tests-vscode/README.md#from-vs-code-with-extester-runner).
   - In a clone made while the file was still tracked, the update that stops tracking it deletes your copy, or stops if you changed it. Copy it aside first, then put it back:

     ```bash
     cp .vscode/settings.json ../kaoto-vscode-settings.json
     git checkout -- .vscode/settings.json
     git pull   # or however you update your branch
     cp ../kaoto-vscode-settings.json .vscode/settings.json
     ```

     Then delete the `extesterRunner.*` entries from it: a workspace setting overrides `extester.config.json`, so the old entries would replace the shared Runner settings.

## How to Contribute

### Find or Create an Issue

- Look for existing issues on the [GitHub Issues page](https://github.com/KaotoIO/kaoto/issues).
- If you want to work on something new, feel free to create a new issue and discuss it with the team.
- If the research tag is found, the contribution should be research in an issue, not a new PR.

### Create a Feature Branch

- Create a new branch for your work, naming it descriptively, such as `feature/new-feature-name` or `bugfix/issue-description`.

### Make Your Changes

- Work on the issue in your local environment.
- Make sure to follow the project's coding standards and guidelines.
- Make sure to not introduce regressions or add any new sonarqube issues.

### Commit and Push Your Changes

- Follow [Conventional Commits](https://www.conventionalcommits.org/) (e.g. `feat(vscode): ...`, `fix(ui): ...`, `chore: ...`). Commit messages are validated locally via Husky and commitlint, and feed into automated release changelogs.
- Write a clear and concise commit message describing what you've done.
- Push your changes to your GitHub fork.

### Submit a Pull Request (PR)

- Create a pull request from your fork to the main Kaoto repository.
- Provide a detailed description of your changes, referencing any related issues.
- PRs without linked issues, introducing regressions, with new sonarqube issues or not follow the code quality guidelines won't be accepted.
- Await feedback or approval from the maintainers.

## Code Style and Guidelines

- Follow the existing code style in the project.
- If applicable, adhere to linter rules provided in the project, such as ESLint and Prettier.

## Testing

- Ensure that your changes don't break existing functionality.
- Include new tests for added features or bug fixes, and ensure all tests pass.

## Compliance with License

- By contributing, you agree that your contributions will be licensed under the Apache License 2.0.
- Make sure to review the full [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) to understand the terms.
- If the project includes a `LICENSE` file containing the Apache License 2.0 text, you can also link to that file in this section.

## AI-Assisted Contributions

We welcome contributions created with AI assistance! AI tools can help accelerate development, but all contributions require human oversight and responsibility.

### Guidelines for AI-Assisted Contributions

- **AI Use is Permitted**: You may use AI tools (like GitHub Copilot, Claude Code, ChatGPT, etc.) to help write code, documentation, or tests.

- **Disclosure is Optional but Encouraged**: While not required, mentioning your AI tool helps us improve our AI-specific documentation (AGENTS.md, CLAUDE.md). If you discover gaps in our agent documentation, please suggest improvements.

- **Human Responsibility Required**:
  - AI agents cannot submit PRs independently
  - A human must review, approve, and sign all AI-generated code
  - The human contributor is responsible for:
    - Code quality and correctness
    - Responding to maintainer feedback
    - Following up on PR comments and requested changes

- **Active Participation Expected**:
  - PRs require active follow-up from the human contributor
  - PRs without response after **1 week** will be closed
  - We know sometimes things happen. If you need more time, please communicate with maintainers to make the necessary adjustments

- **Quality Standards Apply**:
  - All AI-generated code must pass linting and tests
  - Follow the same code style and guidelines as manual contributions
  - Do not introduce regressions nor sonarqube issues.
  - See the Testing and Code Style sections above

For technical details on using AI tools with Kaoto, see [AGENTS.md](AGENTS.md).

## Questions or Need Help?

If you have any questions or need assistance, feel free to create an issue on GitHub or contact the project maintainers directly.

---

Your contributions make Kaoto better, and we sincerely appreciate your support and collaboration. Happy coding!
