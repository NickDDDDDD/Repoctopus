---
name: repoctopus-team-verify
description: Check Repoctopus integration, packaging and dependency safety during Verify.
---

# Repoctopus review

Review each acceptance criterion against the current commits. Inspect the real output of the following checks in the workspace, running them when the current candidate lacks a relevant result.

- Run `npm run verify` for type checks, lint, build, tests and repository contracts.
- Run `npm run test:package-e2e` for installed package changes.
- Run `npm run test:tracer-e2e` for changes to workflow execution.
- Run `npm audit --omit=dev` for production dependency changes.

Report the affected commit, outcome and limitations against each criterion. Identify failures and skipped or unavailable checks explicitly. Return unresolved criteria for rework. Leave mandatory merge checks to CI.
