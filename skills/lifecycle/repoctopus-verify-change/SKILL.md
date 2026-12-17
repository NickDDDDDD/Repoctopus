---
name: repoctopus-verify-change
description: Review each approved criterion against the current candidate and project guidance.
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

Read the attached review methods, including team guidance. Run relevant project checks or inspect current, attributable results. Explain limitations and skipped checks. Return unresolved criteria for rework. A project Skill supplies instructions. Runtime will not execute its commands or infer success from an exit code. Never fabricate evidence or advance Archive yourself.
