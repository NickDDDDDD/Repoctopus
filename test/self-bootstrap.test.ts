import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { previewWorkSkills } from '../app/cli/skill-preview.js';
import { bootProjectComposition } from '../app/boot/bootstrap.js';

const productRoot = path.resolve(import.meta.dirname, '..');

describe('Repoctopus self bootstrap', () => {
  it('boots the checked-in project composition and reloads an Evidence Contributor', async () => {
    const app = await bootProjectComposition(productRoot, productRoot);
    try {
      const before = app.context.loader.resolve('evidence-command-local').fiber?.uid;
      const lifecycleCount = app.lifecycleEvents.length;
      await app.context.loader.root.update(
        app.composition.entries.map((entry) => ({
          id: entry.id,
          name: entry.name,
          ...(entry.id === 'evidence-command-local'
            ? { config: { reloadProbe: 'self-bootstrap' } }
            : entry.config === undefined
              ? {}
              : { config: entry.config }),
        })),
      );
      await app.context.loader.await();
      const after = app.context.loader.resolve('evidence-command-local').fiber?.uid;
      await expect(
        app.context.commandRouter.execute('evidence.plan', { profileId: 'verify' }),
      ).rejects.toThrow(/Unknown evidence profile/);
      const preview = await previewWorkSkills(app.context, productRoot);

      expect(before).toBeDefined();
      expect(after).toBeDefined();
      expect(after).toBe(before);
      expect(app.lifecycleEvents.slice(lifecycleCount)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'plugin.lifecycle',
            pluginId: 'evidence-command-local',
            phase: 'unloading',
          }),
          expect.objectContaining({
            type: 'plugin.lifecycle',
            pluginId: 'evidence-command-local',
            phase: 'active',
          }),
        ]),
      );
      const verify = preview.works.find(({ kind }) => kind === 'evidence.verify');
      expect(verify?.variants[0]?.layers).toContainEqual(
        expect.objectContaining({
          name: 'repoctopus-team-verify',
          source: 'project-agents',
          role: 'team-guidance',
        }),
      );
      expect(app.context.get('consistencyReconciler')).toBeDefined();
    } finally {
      await app.close();
    }
  });
});
