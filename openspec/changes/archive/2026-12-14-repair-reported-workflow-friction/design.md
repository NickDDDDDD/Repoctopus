## Decisions

- Keep one current Design Work and candidate while the host can correct a preflight prerequisite. Surface the cause in the Runtime response, and reassess current facts on the next pull.
- Preserve completed packages when reliable machine facts show the command could not run to completion. Before a Verify failure can invalidate every completion in a multiple-package Run, require one decision that cites the failing Attempt and affected packages.
- Capture protected branch settings in the Run trigger and validate the selected Archive source against the approved publication policy. Keep delivery settings outside plugin composition identity and freeze the policy separately before publication.
- Use the checked-out feature branch and accepted Git checkpoint as the publication authority. Keep external commits outside the publication range, and distinguish this restriction from pending merge requests.
- For remotes whose merge request UI is managed by the team, use Git publication to verify both business and archived specification branch OIDs. Freeze the mode with the Delivery policy and record the handoff with null merge request identities. Resume publication by observing the recorded OIDs. Accept a team-defined specification archive branch prefix.
- Match parentheses literally in Evidence path declarations. Continue hashing tracked files with parentheses in their names under the same containment and link checks.
- Use stable package keys, registered repositories, and acceptance references in feedback. Document the JSON contract and the point at which each Git checkpoint accepts a commit.
- Evaluate the older Verify reports against current regressions and preserve the distinction between a verified failure mode and a report with incomplete primary evidence.

## Issue coverage

| Report item | Resolution |
| --- | --- |
| 1 | Preserve the Design outcome when the Verify or planning preflight is blocked. Published revisions use the original Design authority and get a fresh review. |
| 2 | Document accepted package commits and their remote checkpoint timing in the Execute skill and Host reference. |
| 3 | Treat known failed starts and timeouts as unavailable Evidence. Whole-build repairs require a scoped decision, with corrections to the Verify input allowed before any repair is accepted. |
| 4 | Accept open GitHub review requests or a verified Git-only handoff. Retrieve an advanced target object as needed while preserving checkout and branch refs. |
| 5–8 | Report concrete rejected Plan IDs, policy and publication route mismatches, failed Evidence nodes, and the commands to inspect them. Publish the candidate schema and links to the delivery schemas. |
| 9 | Freeze Delivery policy in Archive. Keep Build's existing frozen protection and validate the Archive source against the publication policy. |
| 10–11 | Document team-provided branch names, allow a prefix for the generated archive branch, and support reading the CLI argv from UTF-8 JSON. |
| 12 | Parallelize read-only business publication checks. Provide elapsed-time feedback on stderr. Use the existing Evidence DAG scheduling and input-based reuse. |
| 13 | Include tracked and declared file names containing parentheses in Evidence fingerprints. |
