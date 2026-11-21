# Repository Guidelines

## Project Structure & Module Organization

ChatReply is a planned multi-user Web application for understanding messages and generating context-aware replies. This repository is currently at the requirements stage.

- `README.md`: brief product introduction in Chinese.
- `ChatReply_PRD_V1.0.html`: local product requirements document covering workflows, security, AI memory, and acceptance criteria; currently untracked.
- `LICENSE`: Apache 2.0 license.
- `.agents/` and `.claude/`: local assistant tooling.

No application source, test suite, or dedicated asset directory exists yet. Document new module locations in this guide when implementation begins.

## Build, Test, and Development Commands

There are no configured build, application startup, lint, or test commands yet. Review the PRD directly in a browser; on macOS, use `open ChatReply_PRD_V1.0.html`.

- `git status --short`: inspect pending changes before and after editing.
- `git diff --check`: check tracked changes for whitespace errors.
- `git diff`: review unstaged changes to tracked files; inspect new files separately.

Docker Compose deployment and SQLite storage are requirements, but their configuration is not implemented. Add reproducible setup and verification commands alongside the first implementation.

## Coding Style & Naming Conventions

No programming language, formatter, or linter has been selected. Match existing file conventions and avoid unrelated reformatting. Use descriptive Markdown headings, short paragraphs, and inline code for paths and commands. Preserve Chinese product terminology. The HTML PRD uses two-space indentation in portions of its markup; follow surrounding formatting when editing it.

## Testing Guidelines

No testing framework or coverage threshold exists. For documentation changes, verify links, section anchors, and browser rendering when affected. Use PRD section 12 as the acceptance checklist for future implementation. Add automated tests with new behavior, prioritizing user isolation, authorization, AI failures, and data deletion; document the chosen test runner and naming convention when introduced.

## Commit & Pull Request Guidelines

History contains only `Initial commit` and `init`, so no established message convention exists. Use concise imperative subjects, such as `Document reply generation requirements`. Keep commits focused.

Pull requests should explain the change, reference relevant issues or PRD sections, and report verification performed. Include screenshots for visible layout changes and identify unresolved design decisions.

## Architecture & Security Constraints

Follow the PRD's multi-user ownership checks and unified AI service boundary. Never commit API keys, private conversations, uploads, or runtime databases. Record technical defaults explicitly rather than treating undecided PRD parameters as confirmed requirements.
