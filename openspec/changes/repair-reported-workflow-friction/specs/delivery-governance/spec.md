## ADDED Requirements

### Requirement: Archive preflight explains publication scope

Archive preflight SHALL identify the affected repository and failed publication check and give the user the Git facts required to correct the intended route.

#### Scenario: Pending merge request in an accepted publication range

- **WHEN** the source change is approved and its Git range excludes unaccepted external history
- **THEN** Archive can complete after the requested publication actions while the merge request remains pending
