import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { atomicWriteJson } from '../../platform/filesystem/atomic-write.js';
import { withRecoverableFileLock } from '../../platform/runtime/recoverable-file-lock.js';

const mode = z.enum(['auto', 'on', 'off']);
export type DashboardPreference = z.infer<typeof mode>;
const delivery = z.enum(['manual', 'commit', 'push']);
export type GitPreference = z.infer<typeof delivery>;
const schema = z.looseObject({ dashboard: mode.default('auto'), git: delivery.default('manual') });

async function read(file: string) {
  try {
    return schema.parse(JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/u, '')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return schema.parse({});
    throw new Error(
      'Cannot read ~/.repoctopus/preferences.json. Check JSON, dashboard (auto, on or off) and git (manual, commit or push).',
      { cause: error },
    );
  }
}

export async function personalPreferences(dashboard?: string, git?: string) {
  const file = path.join(homedir(), '.repoctopus', 'preferences.json');
  if (dashboard === undefined && git === undefined) return read(file);
  if (dashboard !== undefined && !mode.safeParse(dashboard).success)
    throw new Error('Use --dashboard auto, on or off.');
  if (git !== undefined && !delivery.safeParse(git).success)
    throw new Error('Use --git manual, commit or push.');
  return withRecoverableFileLock(file + '.lock', async () => {
    const current = await read(file);
    const updated = schema.parse({
      ...current,
      dashboard: dashboard ?? current.dashboard,
      git: git ?? current.git,
    });
    await atomicWriteJson(file, updated);
    return updated;
  });
}
