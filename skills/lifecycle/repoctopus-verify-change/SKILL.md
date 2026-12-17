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

For a legacy Run without a candidate, perform the single final integration review. Reuse valid checks and inspect changed inputs and cross-repository boundaries. On success submit result `{"schemaVersion":1,"kind":"verification-review","inputDigest":"<current change-inputs.inputDigest>","entries":[{"acceptanceId":"<id>","status":"passed","evidenceRef":"<actual report, test or observation reference>"}]}`. Include each tasks[].acceptanceCriteria[].acceptanceId exactly once. Cite the relevant evidence (1–512 characters), never invent results. For unknown or failed criteria report the blocker instead of declaring success. Required machine checks still run independently.

When change-inputs contains a candidate, use the claim's result.hostStep.resultTemplate. Check each entry against the original criterion and set status to passed only after review. Explain the actual basis in reason. Inspect code, reproduce behavior or run relevant tests as needed. Checks are optional observations. Investigate failed, missing and unknown checks before passing. Respect requireIndependentReview. A failed review needs concrete findings with affected taskIds. Omit the success result file on failure. Use run next --task-result <file> --runner <id> --auto and follow the next hostStep without reclaiming accepted work.

Review the implementation against the approved specification, tasks, repository state, and the code-review augmentation in the packet. Report concrete findings and whether the Change is ready for automated evidence.

Do not treat command success as review completion, fabricate evidence, or advance Archive. The default host-review uses the validated review. Configured team checks must still pass.
