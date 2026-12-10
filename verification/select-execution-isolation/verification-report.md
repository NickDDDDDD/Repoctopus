# Workspace isolation verification

Tested implementation commit: `e48f0e3c5c48f327a204976d859483f5e3c0c2d9`

Package content SHA-256: `9d44e17d51f3bd462bbc168bf69753c89a2fb39bd8c6a9ead212728cb4b3ce32`

Package files: `503`

Package content bytes: `7145007`

The Windows CLI acceptance uses an actual Git checkout, OpenSpec Store and managed Host. It verifies the clean default, explicit worktree selection for parallel work, a separate branch on the delivery target, and explicit choice for dirty or active work. The published branch isolation is fixed before Open; the review still requires a separate approval and rejects a conflicting isolation. The same Run and decision were recovered by a new process.

Focused verification: 3 Vitest files, 32 tests passed.
