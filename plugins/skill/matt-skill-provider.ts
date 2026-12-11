import path from 'node:path';

import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { SkillDefinition } from '@deepseek-ai/dsh-skill';

import {
  TEACH_DESCRIPTION,
  TEACH_SKILL_NAME,
  teachWorkspaceContent,
} from '../../domains/skill/teach.js';
import { FileSkillProvider } from './file-skill-provider.js';

interface Config {
  productRoot: string;
}

function apply(context: Context, config: Config): void {
  const skillsRoot = path.join(config.productRoot, 'third_party', 'matt-skills', 'skills');
  context.skills.registerProvider(
    (control) =>
      new FileSkillProvider(context, control, {
        name: 'matt-builtins',
        roots: [
          {
            path: path.join(skillsRoot, 'engineering'),
            source: 'bundled',
            rank: 600,
          },
          {
            path: path.join(skillsRoot, 'productivity'),
            source: 'bundled',
            rank: 600,
          },
        ],
        watch: false,
        transform: (definition: SkillDefinition) =>
          definition.name === TEACH_SKILL_NAME
            ? {
                ...definition,
                description: TEACH_DESCRIPTION,
                content: teachWorkspaceContent(definition.content),
              }
            : definition,
      }),
  );
}

export default Object.assign(apply as Plugin, { inject: ['skills'] });
