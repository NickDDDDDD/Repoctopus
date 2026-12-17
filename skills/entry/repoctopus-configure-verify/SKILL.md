---
name: repoctopus-configure-verify
description: Set up a project Skill for team review during Verify or migrate a legacy verification profile.
---

# Configure team review

Work at the Workspace root. Keep unrelated settings intact. Check for active Runs before editing shared configuration.

1. Read the actual project commands, repositories and acceptance criteria. Write the team's review method in `.agents/skills/team-verify/SKILL.md` with YAML front matter containing `name: team-verify` and a description. Include working directories, command order, expected observations and how to report failures and unrun checks.
2. Merge the following binding into `repoctopus.yaml`. Keep existing bindings. Use guidance to supplement code review. Only use role `augmentation-replacement` and slot `verify-review` when intentionally replacing its method.

```yaml
lifecycle:
  skillBindings:
    schemaVersion: 1
    bindings:
      - id: team-verify
        target: evidence.verify
        role: guidance
        skill: team-verify
        order: 20
```

3. Finish old Runs with their original configuration before removing `profiles`. Move mandatory merge checks to CI. Preview with `repoctopus skill preview --workspace .` and review the method and binding together. For a new Run the Verifier inspects results and reports per criterion. Runtime never executes a team command graph.

Only when a **legacy Run** explicitly requests a missing profile, use the original Run ID with `repoctopus project configure-verify --candidate <profile-file> --run <run-id> --json`. Review the proposed repair with the owner and use `repoctopus project review` with their actual decision. Resume that same Run.
