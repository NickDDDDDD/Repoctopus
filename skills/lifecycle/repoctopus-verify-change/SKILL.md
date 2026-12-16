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

Perform the single final integration review. Reuse current package-level review evidence and inspect changed inputs and cross-repository boundaries. On success submit result `{"schemaVersion":1,"kind":"verification-review","inputDigest":"<current change-inputs.inputDigest>","entries":[{"acceptanceId":"<id>","status":"passed","evidenceRef":"<actual report, test or observation reference>"}]}`. Include each tasks[].acceptanceCriteria[].acceptanceId exactly once. Cite the relevant evidence (1–512 characters), never invent results. For unknown or failed criteria report the blocker instead of declaring success. Required machine checks still run independently.

Review the implementation against the approved specification, tasks, repository state, and the code-review augmentation in the packet. Report concrete findings and whether the Change is ready for automated evidence.

Do not treat command success as review completion, fabricate evidence, or advance Archive. After submission follow hostStep on the same Run. For awaiting-correction keep the original invocation and submit the corrected complete review with a new submission ID. After acceptance, run next settles the review and any required machine checks. Do not request a second review or start another evidence attempt.
