type Digest = `sha256:${string}`;
export interface VerifyRepairRetention {
  completionId: string;
  packageId: string;
  packageDigest: Digest;
  receiptIds: readonly string[];
}
export interface VerifyRepair {
  schemaVersion: 1;
  source: {
    attemptId: string;
    bundleId: string;
    verificationInputDigest: Digest;
    checkEpoch: number;
    planDigest: Digest;
  };
  scope: {
    failedNodeIds: readonly string[];
    failedAcceptanceIds: readonly string[];
    affectedPackageIds: readonly string[];
    invalidationDigest: Digest;
  };
  retained: readonly VerifyRepairRetention[];
  digest: Digest;
}

export class VerifyRepairUnavailableError extends Error {
  readonly code = 'verify-repair-scope-unavailable';
  constructor(reason: string) {
    super(`Verify repair scope unavailable: ${reason}`);
  }
}
