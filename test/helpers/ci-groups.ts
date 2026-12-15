// Only the long-running suites opt out of the default CI group.
export const managedGroups = {
  execution: 'test/managed-change-single.e2e.test.ts',
  repositories: 'test/managed-change-repositories.e2e.test.ts',
  recovery: 'test/managed-change-recovery.e2e.test.ts',
};

export function testSelection(group: string | undefined) {
  const include = ['test/**/*.test.ts'];
  if (group === undefined) return { include };
  if (group === 'repository') return { include, exclude: Object.values(managedGroups) };
  if (!Object.hasOwn(managedGroups, group)) throw new Error(`Unknown CI test group: ${group}`);
  return { include: [managedGroups[group as keyof typeof managedGroups]] };
}
