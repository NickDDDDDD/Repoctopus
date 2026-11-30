import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import type { SpecificationDiagnostic } from '../../domains/specification/types.js';
import { installedOpenSpecEntry } from './openspec-process.js';

interface SpecUpdate {
  id: string;
  source: string;
  target: string;
  exists: boolean;
}

interface OpenSpecMerge {
  findSpecUpdates(changeDir: string, specsDir: string): Promise<SpecUpdate[]>;
  buildUpdatedSpec(
    update: SpecUpdate,
    changeId: string,
    options: { silent: true },
  ): Promise<{
    rebuilt: string;
    noRequirementBlocks: boolean;
    unaccountedContent: string[];
    counts: { removed: number };
  }>;
}

interface ValidationReport {
  valid: boolean;
  issues: { level: string; path: string; message: string }[];
}

interface OpenSpecValidation {
  Validator: new (strict: boolean) => {
    validateSpecContent(id: string, content: string): Promise<ValidationReport>;
  };
}

async function openSpecModule<T>(relative: string): Promise<T> {
  // The pinned CLI exposes no public read-only merge API. Resolve its own installed
  // implementation beside the executable so packaged and source runs use the same rules.
  const url = pathToFileURL(
    path.resolve(path.dirname(installedOpenSpecEntry()), '../dist', relative),
  );
  return (await import(url.href)) as T;
}

export async function discoverCapabilitySpecs(
  root: string,
): Promise<{ id: string; specFile: string }[]> {
  const { discoverSpecFiles } = await openSpecModule<{
    discoverSpecFiles: (root: string) => Promise<{ id: string; specFile: string }[]>;
  }>('utils/spec-discovery.js');
  return discoverSpecFiles(root);
}

export function completeCapabilityPurpose(
  source: string,
  changeId: string,
  purpose: string,
): string {
  const placeholder = `TBD - created by archiving change ${changeId}. Update Purpose after archive.`;
  return source.replace(placeholder, () => purpose);
}

export async function previewCanonicalSpecs(
  workspace: string,
  changeId: string,
  purposes: Readonly<Record<string, string>>,
  retirementCandidates: readonly string[],
): Promise<SpecificationDiagnostic[]> {
  const change = path.join(workspace, 'openspec', 'changes', changeId);
  const specs = path.join(workspace, 'openspec', 'specs');
  const merge = await openSpecModule<OpenSpecMerge>('core/specs-apply.js');
  const { Validator } = await openSpecModule<OpenSpecValidation>('core/validation/validator.js');
  const validator = new Validator(true);
  const updates = await merge.findSpecUpdates(change, specs);
  const findings: SpecificationDiagnostic[] = [];
  for (const update of updates) {
    const location = path.relative(workspace, update.source).split(path.sep).join('/');
    const add = (message: string) =>
      findings.push({
        code: 'openspec.prospective-spec-invalid',
        severity: 'error',
        artifactId: 'specs',
        message: `${location}: ${message}`,
      });
    try {
      const built = await merge.buildUpdatedSpec(update, changeId, { silent: true });
      if (retirementCandidates.includes(update.id)) {
        const { readRetireCapabilitiesMarker } = await openSpecModule<{
          readRetireCapabilitiesMarker: (change: string) => { declared: boolean };
        }>('utils/change-metadata.js');
        if (readRetireCapabilitiesMarker(change).declared) {
          const { isRetirableSpec } = await openSpecModule<{
            isRetirableSpec: (id: string, rebuilt: string) => Promise<boolean>;
          }>('core/archive.js');
          if (
            built.noRequirementBlocks &&
            !built.unaccountedContent.length &&
            built.counts.removed > 0 &&
            (await isRetirableSpec(update.id, built.rebuilt))
          )
            continue;
          add(
            `Declared retirement would leave the canonical capability ${update.id} in place. Check remaining requirements and retirement metadata.`,
          );
          continue;
        }
      }
      const purpose = purposes[update.id];
      const content = purpose
        ? completeCapabilityPurpose(built.rebuilt, changeId, purpose)
        : built.rebuilt;
      const report = await validator.validateSpecContent(update.id, content);
      if (!report.valid) {
        for (const issue of report.issues.filter(({ level }) => level !== 'INFO')) {
          const advice =
            !update.exists && issue.path === 'overview'
              ? ` Edit the authored ## Purpose here. If it is omitted, edit the capability description in openspec/changes/${changeId}/proposal.md.`
              : '';
          add(`${issue.path}: ${issue.message}${advice}`);
        }
      }
    } catch (error) {
      if (!(error instanceof Error) || (error as NodeJS.ErrnoException).code) throw error;
      add(error.message);
    }
  }
  // Archive also validates the canonical specs that this change leaves in place.
  const affected = new Set(updates.map(({ id }) => id));
  for (const { id, specFile } of await discoverCapabilitySpecs(specs)) {
    if (affected.has(id)) continue;
    const source = await readFile(specFile, 'utf8');
    const report = await validator.validateSpecContent(id, source);
    if (report.valid) continue;
    const location = path.relative(workspace, specFile).split(path.sep).join('/');
    for (const issue of report.issues.filter(({ level }) => level !== 'INFO')) {
      findings.push({
        code: 'openspec.canonical-spec-invalid',
        severity: 'error',
        artifactId: 'specs',
        message: `${location}: ${issue.path}: ${issue.message}. Resolve the baseline issue with the specification owner before approval.`,
      });
    }
  }
  return findings;
}
