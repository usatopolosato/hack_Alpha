# Issue tracker: GitHub

Issues and specs for this repo live in GitHub Issues at `usatopolosato/hack_Alpha`. Use the `gh` CLI for issue operations.

## Authentication

- Confirm the target with `gh repo view --json nameWithOwner` before publishing issues.
- The local Git Credential Manager token can be supplied to `gh` through the process-scoped `GH_TOKEN` environment variable. Never print it, commit it, or write it to a project file.
- The current token can read and list issues but lacks the `read:org` scope required by `gh auth login --with-token`. Do not request broader scopes automatically. If existing Git credentials are unavailable or an operation needs additional access, ask the user to authorize GitHub CLI sign-in.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body-file <path>`.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate label and state filters.
- **Comment on an issue**: `gh issue comment <number> --body "..."`.
- **Apply or remove labels**: `gh issue edit <number> --add-label "..."` / `gh issue edit <number> --remove-label "..."`.
- **Close**: comment with the resolution, then run `gh issue close <number>`.
- **Blocking**: use GitHub's native issue dependencies with `gh issue create --blocked-by <n>,<n>` or `gh issue edit <child> --add-blocked-by <blocker>`. If unavailable, put `Blocked by: #<n>, #<n>` in the issue body. A ticket is unblocked when every blocker is closed.
- **Parent and child issues**: use GitHub sub-issues where available; otherwise add `Part of #<parent>` to the child body and list children in the parent.

## Pull requests as a triage surface

**PRs as a request surface: no.**

## Wayfinding operations

- **Map**: one issue labelled `wayfinder:map`, containing Destination, Notes, Decisions so far, Not yet specified, and Out of scope.
- **Child ticket**: a sub-issue of the map labelled `wayfinder:<type>` (`research`, `prototype`, `grilling`, or `task`). If sub-issues are unavailable, list it in the map and add `Part of #<map>` to its body.
- **Blocking**: use GitHub's native issue dependencies; fall back to a `Blocked by: #<n>` body line when unavailable.
- **Claim**: assign the ticket to yourself before work with `gh issue edit <n> --add-assignee @me`.
- **Resolve**: comment with the answer, close the issue, then append a context pointer to the map's Decisions so far.
