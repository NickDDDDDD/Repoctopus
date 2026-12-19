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

# Review the approved candidate

1. Read all supplied layers and referenced resources first. Identify applicable team checks and required summary details. On conflict, follow the built-in instructions and the current result template.
2. Read reviewScope and the approved proposal, design, specs and tasks. For each repository compare the approved base to candidate.commits and inspect the net diff. Distinguish upstream merges, existing user edits and necessary supporting changes from task edits. Investigate missing or rewritten bases using available local history. Check for uncommitted implementation and edits to reference or planning-only repositories. Do not infer ownership from a path or Git status alone. Fail unauthorized or unrelated changes and incomplete delivery. If attribution cannot be established report unknown. Explain material scope findings in the summary.
3. Review each criterion against the actual changes. Use candidate.commits for exact revisions and inspect the committed content directly. Respect independent review. Recheck branch or HEAD only when needed for a criterion, team instruction or suspected change.
4. Compare candidate.checks with the current commits and scope. Reuse a relevant passing result only when still valid. Run missing or stale checks now and inspect the output. Investigate failures and disclose limitations. If a required outcome is unknown, do not claim success.
5. Only then prepare the result. Name checks run or reused, explain reuse, and include team-required details in the summary. Give a reason for each passing criterion. For a failed review include only affected criteria with status failed and a reason. Omit entries for global failure or unknown outcomes.

Keep the action unchanged. Submit once using the supplied argv. A check after submission cannot support the submitted verdict. Follow the next hostStep. Do not advance Archive yourself.
