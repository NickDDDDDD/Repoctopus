## ADDED Requirements

### Requirement: Literal Evidence input names

Evidence SHALL hash ordinary repository files containing literal punctuation in their names while preserving repository containment and link checks.

#### Scenario: Tracked asset name includes parentheses

- **WHEN** the selected repository input contains a tracked file whose name includes parentheses
- **THEN** Evidence includes its bytes in the input fingerprint

### Requirement: Verify execution failures preserve implementation evidence

When persisted required command receipts prove that execution failed to start or timed out, the Runtime SHALL report unavailable Verify Evidence and preserve accepted Build completions while it waits for corrected Evidence inputs.

#### Scenario: The Verify command cannot complete

- **WHEN** every failed required command receipt has a confirmed start failure or timeout
- **THEN** Verify remains blocked with the original Attempt and the failed node IDs
- **AND** the host can inspect its exit codes, finding codes, and redacted output references
