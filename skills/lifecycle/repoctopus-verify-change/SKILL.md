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

Use the supplied commits and criteria. Inspect code, reproduce behavior or run relevant tests. Team Skills add guidance. On conflict, follow the built-in instructions and the current result template. Do not ask for a separate review baseline or invent evidence. Respect independent review. Investigate failed, unknown or missing checks and explain limitations.

Report each passing criterion with its reason. For a failed review include only affected criteria with status failed and a reason. Omit entries for a global failure or an unknown outcome. Keep the action unchanged and submit the supplied argv. Follow the next hostStep. Do not advance Archive yourself.
