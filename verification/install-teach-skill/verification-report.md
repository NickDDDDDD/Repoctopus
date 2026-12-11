# Workspace Teach 验证

Tested implementation commit: `26bc64e8ce339c9927facc3231c5992371015144`

Package content SHA-256: `1db3ced3a0673bb2659997f9b62c6e9374cbcc7cd118d75d9042b083d5e49a90`

Package files: `505`

Package content bytes: `7171347`

- Windows packaged CLI covered setup and upgrade approvals and confirmed preview and rejection install no Teach files. Native Skill metadata preserves explicit user invocation. CodeArts uses a Workspace slash command and keeps other commands intact.
- The installed CodeArts command resolves the bundled Matt Skill and its format assets through the packaged CLI. Repeating setup retains owned entries, and Git ignores the learning directory.
- Repoctopus Skill provider tests reject model invocation and allow explicit user lookup. Strict specification, architecture, provenance, and documentation checks passed.
- Isolated npx checked the exact candidate package. IDE metadata and CodeArts routing were verified at the installed file and CLI boundary.
- The local Codex app server found the installed Teach Skill as an enabled Workspace entry without invoking it.
