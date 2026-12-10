# Hotfix workflow verification

Tested implementation commit: `9ad90fd0d482dac232979816d76f98e310a0c733`

Package content SHA-256: `e286773a03aa8307d58aa3d041ce466de7f61131eb0f4e68c1d2db5a26a8dab5`

Package files: `503`

Package content bytes: `7170533`

## Scope and recovery

The installed Windows candidate uses a real three-repository Git fixture and an isolated OpenSpec Store. A published change to approved Hotfix planning leaves the same Work untouched, blocks the next claim and exposes a re-observation diagnostic. The explicitly authorized upgrade retains the Run ID and Open baseline, dispatches Design and waits for a new Design decision.

The Hotfix Archive preflight and publication use the Open authority bound to the Run’s Hotfix strategy. Full and standalone delivery retain the Design authority. The workflow adapts Comet’s opt-in Hotfix and same-Run escalation, retaining the existing Repository Binding, Build Work and Archive side-effect guards.

## End-to-end results

- The exact Windows package completed Hotfix from Init to Archive. The fixture recorded a single Open decision with all four OpenSpec materials, `autonomous + direct`, real failing and passing regression checks, and no Design Work.
- A new host process resumed the same Run after one finished package. Archive recovered a lost specification PR response without duplicating publication. Repeated `resume` and `next` after completion preserved durable files and external effects.
- The separate upgrade fixture rejected a new claim after approved scope changed, preserved the original Run, and held at the Full Design approval.
- The full workflow with the same implementation also completed a Windows three-repository acceptance and presented separate Open and Design approvals. The packaged provenance manifest was refreshed between this run and the final Hotfix candidate.

The CLI start-contract regression, strict OpenSpec validation, architecture checks, provenance checks and reproducible package hash check passed.

The full Vitest run passed 1,404 tests, skipped four, and flagged one obsolete CLI assertion that expected `--mode` itself to be unknown. The test-only correction checks rejection of the obsolete value instead. That test passed on the final implementation commit. The product package was identical across the suite and the targeted rerun.
