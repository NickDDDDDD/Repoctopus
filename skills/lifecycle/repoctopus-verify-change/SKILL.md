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

Apply all layers, references and team checks. Built-in instructions win conflicts.
Judge each criterion and delivery against approved scope. Use reviewScope bases, roles and branches and candidate.commits directly. Reuse valid observations of these exact revisions in continuation. Otherwise inspect actual changes, usually one git diff <base> <head> per affected repo. Reuse observations across shell and scripts. Avoid repeating status, rev-parse and show for unchanged facts. Recheck on checkout changes, merges, rebases or evidence gaps. Compare a target ref only when relevant. Resolve gaps in requirements, uncommitted work, upstream merges, user edits and changes outside authorized roles. Fail unrelated changes or incomplete delivery. Report unknown if attribution is unclear.

review flags missing links and non-passing checks by criterion, not verdicts. Reuse valid passing checks. Investigate failures and run missing or stale checks before submitting. Explain scope, reuse and team findings in summary. Give each pass a reason. On failure list only failed criteria with reasons. Omit entries for global failure or unknown. Submit once with supplied argv.
