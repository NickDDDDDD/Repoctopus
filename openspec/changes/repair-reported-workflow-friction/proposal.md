## Why

GitHub #146 reports a Design revision that repeatedly dispatches the same Work, avoidable Build and Verify rework, ambiguous Archive preflight, and missing guidance at host and CLI boundaries.

## What Changes

- Reproduce the reported phase recovery paths and preserve accepted Work while a correctable prerequisite remains blocked.
- Retain valid completion evidence and keep code publication independent of human merge timing, using the existing scope and approval boundaries.
- Make rejected payloads, command failures, case-specific configuration and long-running operations actionable through normal host and CLI interfaces.

## Capabilities

### Modified Capabilities

- `change-lifecycle`
- `implementation-evidence`
- `delivery-governance`

## Impact

Runtime, validation diagnostics, Workspace configuration, and the product operator guides.
