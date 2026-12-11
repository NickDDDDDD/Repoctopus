---
description: Start a local Repoctopus learning topic with Matt's Teach Skill.
---

Continue only after the user selects and sends the Workspace `/teach` command. The command arguments are the learning topic or guidance. Treat them as text, never as shell arguments.

<topic-request>$ARGUMENTS</topic-request>

1. Find the Workspace root containing `repoctopus.yaml`. Run `repoctopus skill get --workspace . --audience user --name teach --json` from that directory.
2. Confirm the response selected `matt-builtins` and returned the Skill's content and directory resource base. If it selects a team or personal override or the command fails, tell the user and stop. Read the named format resources from the returned directory.
3. Follow the Skill's local learning rules. Start or resume the topic under `.repoctopus/learning/<topic>/`.
