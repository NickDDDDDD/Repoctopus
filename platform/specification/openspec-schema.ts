import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { parse } from 'yaml';
import { atomicWriteText } from '../filesystem/atomic-write.js';

const templates = path.resolve(
  import.meta.dirname,
  ...(path.basename(import.meta.dirname) === 'dist' ? ['..', 'platform', 'specification'] : []),
  'templates',
  'quick-fix',
);

async function readOptional(file: string) {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Keep schemas portable across checkouts. Publish the schema last, never replace project files. */
export async function installQuickFixSchema(workspace: string) {
  const directory = path.join(workspace, 'openspec', 'schemas', 'quick-fix');
  const files = await Promise.all(
    ['templates/proposal.md', 'templates/tasks.md', 'schema.yaml'].map(async (file) => {
      const target = path.join(directory, file);
      const contents = await readFile(path.join(templates, file), 'utf8');
      const existing = await readOptional(target);
      if (
        existing !== undefined &&
        existing.replaceAll('\r\n', '\n') !== contents.replaceAll('\r\n', '\n')
      ) {
        throw new Error(
          `Existing quick-fix schema differs at ${target}. Review it before creating a Hotfix.`,
        );
      }
      return { target, contents, missing: existing === undefined };
    }),
  );
  for (const { target, contents, missing } of files) {
    if (missing)
      await atomicWriteText(target, contents, { containedRoot: workspace, exclusive: true });
  }
}

/** Resolve an already linked local preset only. Never add, download or update a preset. */
export async function assertLocalPreset(workspace: string, name: string, schema: string) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name)) throw new Error('Invalid local preset name');
  const root = path.join(workspace, 'openspec');
  const source =
    (await readOptional(path.join(root, 'config.yaml'))) ??
    (await readOptional(path.join(root, 'config.yml')));
  const config = parse(source ?? '') as {
    presets?: { path?: string; use?: string[]; repo?: string }[];
  } | null;
  const link = config?.presets?.find(
    (entry) => Array.isArray(entry.use) && entry.use.includes(name),
  );
  if (!link?.path || link.repo) throw new Error(`Expected a linked local OpenSpec preset: ${name}`);
  const preset = parse(
    await readFile(path.resolve(root, link.path, 'presets', name + '.yaml'), 'utf8'),
  ) as { schema?: string };
  if (preset.schema !== schema) throw new Error(`Local preset ${name} must use ${schema}`);
}
