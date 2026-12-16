---
name: repoctopus-verify-change
description: Review the completed Change before Repoctopus runs its evidence gates.
disable-model-invocation: false
user-invocable: false
metadata:
  repoctopus:
    role: action
    phase: verify
---

# Verify a managed Change

Perform the single final integration review. Reuse valid checks and inspect changed inputs and cross-repository boundaries. On success submit result `{"schemaVersion":1,"kind":"verification-review","inputDigest":"<current change-inputs.inputDigest>","entries":[{"acceptanceId":"<id>","status":"passed","evidenceRef":"<actual report, test or observation reference>"}]}`. Include each tasks[].acceptanceCriteria[].acceptanceId exactly once. Cite the relevant evidence (1–512 characters), never invent results. For unknown or failed criteria report the blocker instead of declaring success. Required machine checks still run independently.

When change-inputs contains a candidate, use the claim's result.hostStep.resultTemplate. Check each entry against the original criterion and set status to passed only after review. evidenceRef must be the exact name of a candidate check covering that acceptanceId. Respect requireIndependentReview. A failed review needs concrete findings with affected taskIds. Omit the success result file on failure. Use run work-outcome --auto and follow the next hostStep without reclaiming accepted work.

Review the implementation against the approved specification, tasks, repository state, and the code-review augmentation in the packet. Report concrete findings and whether the Change is ready for automated evidence.

Do not treat command success as review completion, fabricate evidence, or advance Archive. A succeeded Host Outcome is only the prerequisite for Repoctopus Evidence and Validator gates.
