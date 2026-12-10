---
name: repoctopus-open-change
description: Establish the complete four-artifact OpenSpec baseline for a Runtime-selected Open Work.
disable-model-invocation: false
user-invocable: false
metadata:
  repoctopus:
    role: action
    phase: open
---

# Open a managed Change

You are executing one immutable `change.intake` packet selected by Repoctopus Runtime.

1. Read every packet layer before any protected operation.
2. Confirm the Specification Store and repository identities from the packet; never infer absolute paths.
3. Consume the delivered `grilling` augmentation. Verify every answer available from repositories, existing specs, configuration, and Provider facts before asking a person. Ask only about a material unresolved frontier; when none remains, finish with zero questions. Return the actual accepted business answers or specific checked facts that resolve the ambiguity in a structured result via `run work-outcome --result-file <file>`. Use `{ "schemaVersion": 1, "kind": "open-clarification", "mode": "confirmed-answers", "answers": [{ "question": "…", "answer": "…" }] }` or `{ "schemaVersion": 1, "kind": "open-clarification", "mode": "no-questions", "facts": [{ "reference": "project-relative source, config or spec reference", "finding": "what this source established and why no question remains" }] }`. Each list takes 1–32 entries, each field 1–1024 characters. Each no-question fact must cite an independent source that actually resolves the observable business behavior: the user's explicit original instruction (identify or quote it), an external PRD, existing implementation/configuration, or a prior authoritative spec. The current proposal, deltas, design and tasks record your conclusions and cannot serve as that evidence. Observing how the old code behaves does not settle an unspecified new rule. If neither the request nor existing authority determines a material field, boundary or result, ask the user before specifying it. On correction, resolve the outstanding question before resubmitting; deleting a circular citation does not answer the question. Never manufacture a question, answer or source to fill these fields. Submit the distinct `layer.digest` of the Open action and every actually loaded augmentation, excluding the other context layers. Follow the entry Skill's receipt and correction instructions through to the Open Human Decision.
4. Create or repair exactly the Provider-owned proposal, delta specs, `design.md`, and `tasks.md`. Treat them as one reviewable Open baseline; do not create an ADR, implementation notes, Build Plan, ticket authority, or fifth planning artifact.
   For a Hotfix Run, keep the four artifacts focused on the existing behavior, reproducible defect, suspected cause, repair scope and planned regression. Use the source and Run mode returned by Runtime; ask for a Full Change if the repair would change a public contract or architecture.
5. Record explicit task Acceptance and requirement traceability, and report which repository/spec facts were checked. Copy this three-line pattern for each task, replacing the text and requirement identity with the actual ones. Indent the labels two spaces below the checkbox, without a sub-list bullet.

   ```markdown
   - [ ] 1.1 List supported formats.
     **Acceptance:** The list includes each supported format.
     **Requirements:** formats#list-supported-formats
   ```

For a repair Work, read `currentWork.openRepair` and its findings from the current Run. Edit the cited planning files and execute its `validateArgv` when provided. On older Work use `repoctopus spec validate --workspace . --change <change-id> --run <run-id> --json` using the actual IDs. Inspect the strict result and its findings. Keep correcting them in this Work or report what blocks the repair. A passing `openspec validate` alone does not resolve Repoctopus findings.

6. Report a Host Outcome. Strict Provider validation and the Runtime-owned Human Decision follow. Wait for the Runtime response to identify the next phase.

When the subsequent Runtime continuation is `ask`, read its Human Decision argv. First send the current decision’s ready-to-forward `presentation.messageMarkdown` in ordinary chat, preserving its links before the native options. Follow the entry Skill’s CodeArts file-opening action when links cannot be shown. Include EVERY linked document or its full contents and every concrete summary from `presentation.review` in the user-facing approval message, even in concise mode. Present the confirmed Q&A or referenced no-question findings in this same approval card. Present the exact materials and allowed choices using the Host native question tool, or conversation options if no native tool exists. If Runtime shows a prepared isolation, show it with the approval and use the matching argv without asking again. Ask for isolation only if `requiredInputs.approve` lists it. Execute the matching `presentation.choiceArgv` in this Workspace with the short non-sensitive native reply reference or exact brief option text. Pass separate arguments. For typed replies use `--channel conversation`. Existing explicit delegation uses the response-file interface. No answer or preselected option is not approval. Missing real interaction context requires terminal fallback. Query the original request after an unknown result; follow returned pull argv after acceptance.

Stop with a failed Outcome when the Provider protocol, write scope, or repository identity is missing or drifted.
