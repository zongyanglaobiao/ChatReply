# Repository Guidelines

## Project Structure & Module Organization

ChatReply is a planned multi-user Web application for understanding messages and generating context-aware replies. This repository is currently at the requirements stage.

- `README.md`: brief product introduction in Chinese.
- `ChatReply_PRD_V1.0.html`: local product requirements document covering workflows, security, AI memory, and acceptance criteria; currently untracked.
- `LICENSE`: Apache 2.0 license.
- `.agents/` and `.claude/`: local assistant tooling.

P0 source: `src/app` (Next.js), `src/server` (DB/queue/AI), `src/worker`.
Scripts: `scripts`; migration SQL: `drizzle`; tests: `tests`.
First business slice lives in `src/server/business`, `src/components/workspace.tsx`,
and `src/app/api/v1/[...path]`. README records outstanding production requirements.

## Build, Test, and Development Commands

Use Node from `.nvmrc` and pnpm from package.json. Commands: `pnpm dev`,
`pnpm db:migrate`, `pnpm worker`, `pnpm test`, `pnpm typecheck`, `pnpm lint`,
`pnpm build`, `pnpm test:e2e`. Tests use Vitest and Playwright.

- `git status --short`: inspect pending changes before and after editing.
- `git diff --check`: check tracked changes for whitespace errors.
- `git diff`: review unstaged changes to tracked files; inspect new files separately.

Docker Compose and SQLite foundation are configured; Docker runtime verification requires
a host with Docker. Generated CI is not evidence that its checks have run.

## Coding Style & Naming Conventions

No programming language, formatter, or linter has been selected. Match existing file conventions and avoid unrelated reformatting. Use descriptive Markdown headings, short paragraphs, and inline code for paths and commands. Preserve Chinese product terminology. The HTML PRD uses two-space indentation in portions of its markup; follow surrounding formatting when editing it.

## Testing Guidelines

No testing framework or coverage threshold exists. For documentation changes, verify links, section anchors, and browser rendering when affected. Use PRD section 12 as the acceptance checklist for future implementation. Add automated tests with new behavior, prioritizing user isolation, authorization, AI failures, and data deletion; document the chosen test runner and naming convention when introduced.

## Commit & Pull Request Guidelines

History contains only `Initial commit` and `init`, so no established message convention exists. Use concise imperative subjects, such as `Document reply generation requirements`. Keep commits focused.

Pull requests should explain the change, reference relevant issues or PRD sections, and report verification performed. Include screenshots for visible layout changes and identify unresolved design decisions.

## Architecture & Security Constraints

Follow the PRD's multi-user ownership checks and unified AI service boundary. Never commit API keys, private conversations, uploads, or runtime databases. Record technical defaults explicitly rather than treating undecided PRD parameters as confirmed requirements.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
