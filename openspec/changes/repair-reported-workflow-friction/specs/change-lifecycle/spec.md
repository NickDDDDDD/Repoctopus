## ADDED Requirements

### Requirement: Design revision exposes recoverable preflight failures

The Runtime SHALL provide the current preflight diagnostic and preserve accepted Design Work while a recoverable prerequisite prevents a Design approval.

#### Scenario: Revised planning is already committed before work is claimed

- **WHEN** an approved Run returns to Design and the host accepts the already committed planning through its current Design Work
- **THEN** a successful preflight presents a human approval for the current planning
- **AND** a correctable preflight failure preserves the current outcome and reports its reason for a subsequent pull
