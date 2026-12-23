import { managedOwner, specData } from '../../platform/runtime/worktree-record.js';
import { bootApp, type RunningApp } from './boot.js';
import { compileComposition } from './composition.js';
import { createRepoctopusBuiltinCatalog } from '../../plugins/builtin-catalog.js';
import { loadProjectConfig } from '../../platform/project-configuration/file-config.js';
import { mergePluginCatalogs } from './descriptor.js';
import { admitTeamPlugins, importTeamPlugins } from './team-plugins.js';
import {
  compileProjectComposition,
  compileSkillPreviewComposition,
} from './project-composition.js';

export async function bootSkillPreviewComposition(productRoot: string, workspaceRoot: string) {
  const config = await loadProjectConfig(workspaceRoot);
  const catalog = await createRepoctopusBuiltinCatalog(productRoot);
  const composition = compileSkillPreviewComposition(productRoot, workspaceRoot, config, catalog);
  return Object.assign(await bootApp({ composition, catalog }), { config });
}

export async function bootBootstrapComposition(productRoot: string): Promise<RunningApp> {
  const catalog = await createRepoctopusBuiltinCatalog(productRoot);
  const composition = compileComposition(
    {
      id: 'repoctopus-bootstrap',
      kind: 'bootstrap',
      plugins: [
        { id: 'command-router' },
        { id: 'project-git' },
        { id: 'project-probe-command' },
        { id: 'project-onboarding' },
        { id: 'project-onboarding-command' },
        { id: 'browser-maintenance' },
        { id: 'maintenance-command', config: { productRoot } },
      ],
      requiredServices: ['browserMaintenance', 'commandRouter', 'project', 'projectOnboarding'],
    },
    catalog,
  );
  return bootApp({ composition, catalog });
}

export async function bootProjectComposition(
  productRoot: string,
  workspaceRoot: string,
  mode: 'project' | 'task' = 'project',
) {
  const [config, builtinCatalog, owner] = await Promise.all([
    loadProjectConfig(workspaceRoot),
    createRepoctopusBuiltinCatalog(productRoot),
    managedOwner(workspaceRoot),
  ]);
  const admitted = await admitTeamPlugins(workspaceRoot, config.shared.composition?.plugins ?? []);
  const catalog = mergePluginCatalogs(builtinCatalog, await importTeamPlugins(admitted));

  const composition = compileProjectComposition(
    productRoot,
    workspaceRoot,
    config,
    catalog,
    owner ? specData(owner) : undefined,
  );
  const taskOnly = mode === 'task' && !config.shared.composition?.plugins.length;
  const app = await bootApp({ composition, catalog, taskOnly });
  return Object.assign(app, { config });
}
