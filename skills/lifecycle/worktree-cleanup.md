# After Archive in a managed worktree

When Archive confirms delivery, inspect the CLI result at `result.value.worktreeCleanup`. Each repository has its own outcome. Leave local work, missing proof, active leases and locks in place. Report retained paths and their reasons. If the result is unknown, follow publication recovery first.

Leave the linked Workspace and run `repoctopus worktree cleanup --run <id> --json` in its primary checkout. Review the preview. Retry only authorized repositories with `--repository-id <id> --apply`. Never use forced removal or replay Archive to retry cleanup.

Use `repoctopus run locate --change <id> --json` and `repoctopus run status --run <id> --json` from the primary Workspace to read the retained terminal Run. Its archive contains the original trajectory and evidence.
