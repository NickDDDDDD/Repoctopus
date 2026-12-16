import { parse } from 'yaml';
import { deliveryPolicyDigest } from '../../domains/delivery/snapshot.js';
import { parseSharedProjectConfig } from '../../domains/project-configuration/config.js';
import { canonicalJson } from '../../domains/workflow-contract/canonical.js';
import { executeArchiveGit } from '../git/archive-git.js';
import { loadProjectConfig, projectExecutionConfigDigests } from './file-config.js';

import type { ArchiveConfigEvidence } from '../../domains/specification/types.js';

// The immutable Verify input, not an arbitrary checkout, identifies the profile
// actually used to validate the work. The restored checkout must match startup.
export async function verifyArchiveConfig(
  workspace: string,
  base: string,
  archive: string,
  checkout: string,
  expected: ArchiveConfigEvidence,
) {
  const git = async (...args: string[]) => (await executeArchiveGit(workspace, args)).stdout;
  const config = await loadProjectConfig(workspace);
  const at = async (oid: string) => {
    const entry = await git('ls-tree', oid, '--', 'repoctopus.yaml');
    if (!entry.startsWith('100644 blob '))
      throw new Error('Expected a tracked regular repoctopus.yaml');
    const shared = parseSharedProjectConfig(parse(await git('show', oid + ':repoctopus.yaml')));
    const digest = 'sha256:' + projectExecutionConfigDigests(shared, config.local).effectiveDigest;
    return { shared, digest };
  };
  const verified = await at(archive);
  const restored = checkout === archive ? verified : await at(checkout);
  const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);
  const withoutProfileAndDelivery = (shared: typeof verified.shared) => ({
    ...shared,
    profiles: [],
    delivery: null,
  });
  if (
    verified.digest !== expected.verificationDigest ||
    restored.digest !==
      (checkout === archive ? expected.verificationDigest : expected.startupDigest) ||
    !same(config.shared, restored.shared) ||
    !same(withoutProfileAndDelivery(restored.shared), withoutProfileAndDelivery(verified.shared))
  )
    throw new Error(
      'Committed Workspace configuration does not match the accepted Verify input or Run startup',
    );
  const checkPolicy = (value: typeof verified.shared.delivery) => {
    if (
      value &&
      deliveryPolicyDigest({
        apiVersion: 'repoctopus/v1alpha1',
        kind: 'DeliveryPolicy',
        ...value,
      }) !== expected.policyDigest
    )
      throw new Error('Configuration changed the approved delivery policy');
  };
  if (!same(verified.shared.delivery ?? null, restored.shared.delivery ?? null)) {
    checkPolicy(verified.shared.delivery);
    checkPolicy(restored.shared.delivery);
  }
  if ((await git('diff', '--name-only', base, archive, '--', 'repoctopus.yaml')).trim()) {
    const before = await at(base);
    if (
      ![expected.startupDigest, expected.verificationDigest].includes(before.digest) ||
      !same(withoutProfileAndDelivery(before.shared), withoutProfileAndDelivery(verified.shared))
    )
      throw new Error('Archive includes unrelated configuration edits');
    if (!same(before.shared.delivery ?? null, verified.shared.delivery ?? null)) {
      checkPolicy(before.shared.delivery);
      checkPolicy(verified.shared.delivery);
    }
  }
}
