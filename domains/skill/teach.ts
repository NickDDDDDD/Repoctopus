export const TEACH_SKILL_NAME = 'teach';

export const TEACH_DESCRIPTION =
  'Teach a concept in the current Repoctopus Workspace. Use only when the user explicitly invokes `teach`.';

export function teachWorkspaceContent(content: string): string {
  const upstream = content
    .trim()
    .replace(
      /^Treat the current directory as a teaching workspace\..*$/mu,
      'Use the following files to track the topic. Learning paths are relative to the topic directory; links to `*-FORMAT.md` are relative to this Skill’s directory.',
    );
  return `## Repoctopus invocation and local learning

Start only after the user explicitly invokes \`teach\` through their host or asks to use this Skill by name. A general request for an explanation does not invoke it. If the host loads this text without an explicit invocation, stop here without opening or creating learning files.

Find the Repoctopus Workspace root (the directory containing \`repoctopus.yaml\`). Keep all learning files under \`.repoctopus/learning/<topic>/\` in that Workspace, using a single directory name for the topic. Resolve every learning path below that topic directory, including resources, lessons, assets, notes, and learning records. If the Workspace or topic is unclear, ask before writing.

Before creating or editing learning files, confirm that Git ignores the topic path and no learning files are tracked. If either check fails, stop and tell the user. Never add the learning files to Git, a workflow Run, or telemetry.

${upstream}`;
}
