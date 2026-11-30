import { open } from 'node:fs/promises';

import {
  HUMAN_DECISION_RESPONSE_MAX_BYTES,
  REPLY_REFERENCE_PLACEHOLDER,
  parseLifecycleHumanDecisionResponse,
} from '../../domains/change-lifecycle/human-decision.js';

import { stringFlag, type ParsedArguments } from './arguments.js';

export function readInlineDecisionResponse(parsed: ParsedArguments) {
  const required = (name: string) => stringFlag(parsed, name, { required: true })!;
  const reference = required('interaction-ref');
  if (reference.trim() === REPLY_REFERENCE_PLACEHOLDER)
    throw new Error(
      'Replace the placeholder with the actual user reply or native reply reference.',
    );
  return parseLifecycleHumanDecisionResponse({
    apiVersion: 'repoctopus/v1alpha1',
    kind: 'LifecycleHumanDecisionResponse',
    runId: required('run'),
    phase: required('phase'),
    decisionKind: required('decision-kind'),
    requestId: required('request-id'),
    proposalHash: required('proposal-hash'),
    decision: required('choice'),
    ...(parsed.flags.has('isolation') ? { isolation: required('isolation') } : {}),
    ...(parsed.flags.has('comment') ? { comment: required('comment') } : {}),
    interaction: { channel: required('channel'), authorization: 'user-response', reference },
  });
}

/** Read at most limit+1 bytes even if the file grows after stat. */
export async function readHumanDecisionResponseJson(file: string): Promise<unknown> {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(HUMAN_DECISION_RESPONSE_MAX_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await handle.read(buffer, size, buffer.length - size, null);
      if (bytesRead === 0) break;
      size += bytesRead;
    }
    if (size > HUMAN_DECISION_RESPONSE_MAX_BYTES)
      throw new Error('Human Decision response exceeds 64 KiB');
    return JSON.parse(
      buffer
        .subarray(0, size)
        .toString('utf8')
        .replace(/^\uFEFF/u, ''),
    ) as unknown;
  } finally {
    await handle.close();
  }
}

export async function readLifecycleDecisionResponse(file: string) {
  return parseLifecycleHumanDecisionResponse(await readHumanDecisionResponseJson(file));
}
