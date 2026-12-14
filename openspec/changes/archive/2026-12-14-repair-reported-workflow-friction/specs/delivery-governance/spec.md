## ADDED Requirements

### Requirement: Archive preflight explains publication scope

Archive preflight SHALL identify the affected repository and failed publication check and give the user the Git facts required to correct the intended route.

#### Scenario: Pending merge request in an accepted publication range

- **WHEN** the source change is approved and its Git range excludes unaccepted external history
- **THEN** Archive can complete after the requested publication actions while the merge request remains pending

#### Scenario: Git publication with manual review

- **WHEN** the approved publication policy selects the Git provider and the deliveries request push
- **THEN** Archive completes after confirming the exact business and archived specification branch OIDs
- **AND** the receipts represent the branch handoff with no merge request identity
- **AND** recovery reobserves the recorded refs before completing and never uses a merge request API
