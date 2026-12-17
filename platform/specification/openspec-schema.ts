import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { parse } from 'yaml';

async function readOptional(file: string) {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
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
