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
Judge each criterion against reviewScope bases, roles, branches and constraints. The candidate is the working tree. A commit is optional. Inspect the net tracked changes with git diff <base> -- and account for staged, unstaged and untracked files (git status --short --untracked-files=all, git diff --cached and targeted reads as needed). Include committed work and check partial staging. Distinguish pre-existing user edits and upstream merges from this change. Do not require a clean checkout. Fail unauthorized implementation or incomplete delivery. Report unknown when attribution is unclear. Reuse valid observations across scripts and sessions only while relevant work is unchanged. Recheck affected criteria after edits, merges, rebases or evidence gaps. Compare a target ref only when relevant.

review flags missing links and non-passing checks by criterion, not verdicts. Reuse valid passing checks. Investigate failures and run missing or stale checks before submitting. Explain scope, reuse and team findings in summary. Give each pass a reason. On failure list only failed criteria with reasons. Omit entries for global failure or unknown. Submit once with supplied argv.
