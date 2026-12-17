---
name: project-shipping
description: Use when starting any code, style, config, docs or CI change in cc-tracking — a feature, bugfix, refactor or tweak — before editing a file, including one-line fixes and changes the user calls small.
---

# Shipping a change

## Overview

Every change in this repo lives in its own Orca workspace and branch, is built test-first, and
ends with a pull request whose preview deployment URL goes back to the user. Nothing is
edited on `main`, and nothing is merged here — merging is `project-landing`, and only after
the user approves.

**Violating the letter of these steps is violating their spirit.** The user set this
workflow, so only their explicit words skip a step ("skip the test for this one"). Hurry,
size or "just" are not permission. When they do skip one, say which in the PR test plan.

## Steps

1. **Branch.** Work on the branch Orca created for this workspace from `origin/main`; its
   `orca.yaml` setup already installed the tools and `node_modules`. Never commit on `main`.
   When the user asks for a long-running branch instead, work there; the pull request's base
   may then be that branch rather than `main`.
2. **Test first.** REQUIRED SUB-SKILL: superpowers:test-driven-development. Write the
   failing test under `tests/`, mirroring the `src/` path
   (`src/components/atoms/Foo.astro` → `tests/components/atoms/Foo.test.ts`), run
   `pnpm run test <file>` and watch it fail for the right reason.
3. **Code.** Write the smallest code that passes. New UI is Astro: a component in its atomic
   tier (`project-components`), a layout (`project-layouts`), a page (`project-pages`).
   Follow the design system rules in `AGENTS.md` (tokens only through `var(--cc-*)`, the
   three button variants, no selectors on translated text). User-facing text lives in `src/lib/i18n/en.ts` and `th.ts`;
   change both.
4. **Docs.** When behaviour changes, update `PRD.md` and `PRD_TH.md` together, keeping
   their IDs in step. When an address or query key changes, update `ENDPOINTS.md`.
5. **Check, format, test.** All must pass before committing:
   ```sh
   pnpm run format      # biome check --unsafe --write
   pnpm run check       # astro check, then biome check
   pnpm run test
   pnpm run build
   ```
   A failure means fix and rerun the whole list, not commit and fix later. `format` rewrites
   files, so stage after it (`git add -A`), and check `git status` for stray files.
6. **Screenshots.** For a UI change, open each changed page from the workspace's **Dev** tab
   (`pnpm run dev`; `orca ports` shows its port) in Orca's browser (the `orca-cli` skill) and
   screenshot it at 390 and 1280 px wide, in light and dark, in English and Thai. Look at them
   before handing over.
7. **Commit.** Conventional commits, lower case, scoped to the area:
   `feat(cards): ...`, `fix(purchases): ...`, `ci: ...`. One logical change per commit.
   Do not touch `CHANGELOG.md` or `CHANGELOG_TH.md` yet — that happens when landing.
8. **Push.** `git push -u origin HEAD` (SSH push works without a token).
9. **Pull request.** GitHub API calls need the personal account, so switch `gh` to it first
   (the machine's other account is a work one that can't reach this repo). Run `gh` plain, with
   no token variable in front, so the sandbox's `gh *` exclusion matches it:
   ```sh
   gh auth switch --user kamontat
   gh pr create --base main \
     --title "<type>(<scope>): <summary>" --body "<Summary bullets + Test plan>"
   ```
   Body: `## Summary` bullets, `## Test plan` checklist (tests ticked, preview checks
   unticked), then the Claude Code attribution line. Pushing more commits to an open PR
   updates it — don't open a second one.
10. **Deployed URL.** Wait for the preview deploy, then report the URL:
   ```sh
   gh pr checks <number> --watch
   ```
   The URL is `https://pr-<number>-cc-tracking.kcinth.workers.dev`. Report it only after
   the `deploy` check passes; if it fails, say so with the failing line.

Then stop and hand the user the PR link and preview URL. Wait for their approval before
using `project-landing`.

## Red flags — stop

| Thought | Reality |
|---|---|
| "Tiny change, I'll edit on main" | Every change gets its own workspace and branch. Main only moves by merge. |
| "I'll add the test after" | Test first, and watch it fail. |
| "CSS/copy change, nothing to test" | Test the rendered text, class or attribute. Only layout and colour that happy-dom can't compute go untested; list them as preview checks in the PR. |
| "CI will run check for me" | Run the full list locally before committing. |
| "Deploy is probably fine" | Report the URL only after the check passes. |
| "User said ok earlier, I'll merge" | Approval is per change, after they see the preview. |
