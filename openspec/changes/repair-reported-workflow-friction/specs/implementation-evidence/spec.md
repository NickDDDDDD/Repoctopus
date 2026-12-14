## ADDED Requirements

### Requirement: Literal Evidence input names

Evidence SHALL hash ordinary repository files containing literal punctuation in their names while preserving repository containment and link checks.

#### Scenario: Tracked asset name includes parentheses

- **WHEN** the selected repository input contains a tracked file whose name includes parentheses
- **THEN** Evidence includes its bytes in the input fingerprint
