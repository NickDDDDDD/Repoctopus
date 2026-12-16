---
name: repoctopus-publish-branches
description: Check the authorized Git branch handoff after the Provider has closed the specification.
disable-model-invocation: false
user-invocable: false
metadata:
  repoctopus:
    role: action
    phase: archive
---

# Deliver verified branches

Execute only the selected `delivery.publish` Work. Compare the approved scope, source branches, target branches, commits and specification closure with the supplied packet. Report any discrepancy. Return the Outcome and follow the Runtime's archive-publish continuation for the same Run and attempt.

Never push manually or invoke a hosting API. For a frozen legacy MR plan, present the original scope and obtain explicit confirmation before using --confirm-git-handoff. Stop for reconciliation if a previous external result is unknown.

On completion, present branchHandoff by role, repositoryId, sourceBranch, targetBranch and publishedOid. The specification branch may differ from the Change branch. Ask the team to check existing MRs or manually open any missing ones. Do not wait for review or claim that a merge occurred.
