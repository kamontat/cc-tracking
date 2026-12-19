---
name: project-landing
description: Use when the user approves a cc-tracking change that has an open pull request and preview URL — "ok", "looks good", "ship it", "merge it", "LGTM" — or asks to merge or finish a change.
---

# Landing a change

## Overview

Landing turns an approved pull request (opened by `project-shipping`) into a `main`
commit: changelog entry first, then merge, then a report. Only start after the user has
approved this specific change.

## Steps

Run `gh auth switch --user kamontat` before the first `gh` call: the machine's other account
is a work one that can't reach this repo. Then run `gh` plain, with no token variable in front.

1. **Catch up with main, on the PR branch.** `git fetch origin` then
   `git merge origin/main`, so the changelog edit sees entries other PRs landed. Resolve
   conflicts, rerun `pnpm run check` and `pnpm run test`. Check that `PRD.md` and
   `PRD_TH.md` were updated together for any behaviour the change ships.
2. **Changelog entry, on the PR branch.** Edit `CHANGELOG.md` and its Thai twin
   `CHANGELOG_TH.md` following the `project-changelog` skill, which owns the entry format
   (`## YYYY-MM-DD: <title>` with BREAKING CHANGES, Features, Improvements, Bug fixes,
   Decisions and Technical). The date is today's.
3. **Commit and push.** `docs(changelog): <title>`, then `git push`. Wait for checks:
   `gh pr checks <number> --watch`. A failing
   check stops the landing — fix it on the branch first.
4. **Merge.** Merge commit, matching the history:
   ```sh
   gh pr merge <number> --merge
   ```
   The remote branch is deleted automatically (`delete_branch_on_merge`), so don't pass
   `--delete-branch` and don't delete it by hand. If the merge is refused (conflict,
   review required), stop and tell the user.
5. **Report.** Merge commit and the production URL `https://cc-tracking.kc.in.th`. It
   deploys from `main` via the Deploy Production workflow; check it with
   `gh run list --workflow "Deploy Production" --limit 1`
   and say whether it passed or is still running. Then tell the user the workspace is done
   and can be archived in Orca, which removes it; don't remove it from here.

## Common mistakes

- Writing the changelog on `main` after merging — it belongs in the PR so it ships with the
  change.
- Using a version number or `Unreleased` instead of the date.