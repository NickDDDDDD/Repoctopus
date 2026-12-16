---
name: repoctopus-archive-change
description: Close the Specification side of an approved Change using the Provider-owned archive protocol.
disable-model-invocation: false
user-invocable: false
metadata:
  repoctopus:
    role: action
    phase: archive
---

# Archive a managed Change

Follow only the current Work and return its Outcome. The Runtime performs the protected operations.

- For `specification.close`, check the accepted specification against the Provider closure candidate. Do not move files or run a separate archive command.
- For `delivery.publish`, check the authorized Git repositories and branches. Do not push manually or call a hosting API. Use the Runtime's archive-publish continuation. If a legacy plan requires a handoff decision, show the original scope and obtain an explicit user choice before using --confirm-git-handoff.
- On completion present branchHandoff by role, repositoryId, sourceBranch, targetBranch and publishedOid. The specification branch may differ from the Change branch. Ask the team to check or open any missing MRs manually. Do not wait for review or claim that a merge occurred.
