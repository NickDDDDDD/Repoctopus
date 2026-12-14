## ADDED Requirements

### Requirement: Design revision exposes recoverable preflight failures

The Runtime SHALL provide the current preflight diagnostic and preserve accepted Design Work while a recoverable prerequisite prevents a Design approval.

#### Scenario: Revised planning is already committed before work is claimed

- **WHEN** an approved Run returns to Design and the host accepts the already committed planning through its current Design Work
- **THEN** a successful preflight presents a human approval for the current planning
- **AND** a correctable preflight failure preserves the current outcome and reports its reason for a subsequent pull

### Requirement: Whole-build Verify repair requires an explicit decision

Runtime SHALL preserve the current Verify checkpoint and package completions while a proposed repair covers every completed package in a multiple-package Run.

#### Scenario: First Verify failure affects all completed packages

- **WHEN** the current failed Evidence proves a repair scope that includes every completed package in a multiple-package Run
- **THEN** Runtime presents the affected package and failed check facts before accepting a Build repair
- **AND** changed Verify inputs invalidate the pending decision without discarding package completions
