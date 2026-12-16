import type { DesktopApplicationSnapshot } from '../../../services/desktop-application.js';
import { parseDesktopLaunchContext, type DesktopLaunchContext } from './launch-context.js';
import {
  isDesktopApplicationSnapshot,
  isDesktopProjectionSnapshot,
  isDesktopProjectionUpdate,
} from './renderer-contract.js';
import type {
  ChangeProjectionDelta,
  ChangeProjectionSnapshot,
} from '../../../domains/trajectory/projection.js';
import type { DesktopReceiverConnection } from '../../../services/desktop-receiver.js';

export const DESKTOP_HOST_PROTOCOL_VERSION = 1 as const;
const MAX_HOST_MESSAGE_CHARS = 64 * 1024;
// History grows across restarts. Only the display projection gets the larger budget.
export const MAX_DESKTOP_PROJECTION_CHARS = 16 * 1024 * 1024;

export type DesktopHostEvent =
  | {
      protocolVersion: 1;
      type: 'ready';
      snapshot: DesktopApplicationSnapshot;
      receiver: DesktopReceiverConnection;
      projection: ChangeProjectionSnapshot;
    }
  | { protocolVersion: 1; type: 'snapshot-updated'; snapshot: DesktopApplicationSnapshot }
  | {
      protocolVersion: 1;
      type: 'projection-updated';
      snapshot: ChangeProjectionSnapshot;
      delta: ChangeProjectionDelta;
    }
  | { protocolVersion: 1; type: 'fatal'; message: string }
  | { protocolVersion: 1; type: 'shutdown-complete' };

export type DesktopShellCommand =
  | { protocolVersion: 1; type: 'shutdown' }
  | { protocolVersion: 1; type: 'activate-context'; context: DesktopLaunchContext }
  | { protocolVersion: 1; type: 'select-change'; selection: DesktopLaunchContext };

function boundedMessage(
  value: unknown,
  limit = MAX_HOST_MESSAGE_CHARS,
): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  try {
    return JSON.stringify(value).length <= limit;
  } catch {
    return false;
  }
}

export function isDesktopHostEvent(value: unknown): value is DesktopHostEvent {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.protocolVersion !== DESKTOP_HOST_PROTOCOL_VERSION) return false;
  if (candidate.type === 'ready' || candidate.type === 'projection-updated') {
    const field = candidate.type === 'ready' ? 'projection' : 'snapshot';
    const { [field]: projection, ...control } = candidate;
    if (!boundedMessage(control) || !boundedMessage(projection, MAX_DESKTOP_PROJECTION_CHARS))
      return false;
    if (candidate.type === 'projection-updated') return isDesktopProjectionUpdate(candidate);
    if (!isDesktopProjectionSnapshot(projection)) return false;
  } else if (!boundedMessage(candidate)) return false;
  if (candidate.type === 'shutdown-complete') return true;
  if (candidate.type === 'fatal') {
    return (
      typeof candidate.message === 'string' && candidate.message.length <= MAX_HOST_MESSAGE_CHARS
    );
  }
  if (candidate.type !== 'ready' && candidate.type !== 'snapshot-updated') return false;
  if (!isDesktopApplicationSnapshot(candidate.snapshot)) return false;
  if (candidate.type === 'snapshot-updated') return true;
  if (typeof candidate.receiver !== 'object' || candidate.receiver === null) return false;
  const receiver = candidate.receiver as Record<string, unknown>;
  return (
    receiver.schemaVersion === 1 &&
    typeof receiver.endpoint === 'string' &&
    /^http:\/\/127\.0\.0\.1:\d+$/u.test(receiver.endpoint) &&
    typeof receiver.sessionToken === 'string' &&
    receiver.sessionToken.length >= 24
  );
}

export function isDesktopShellCommand(value: unknown): value is DesktopShellCommand {
  if (!boundedMessage(value) || value.protocolVersion !== DESKTOP_HOST_PROTOCOL_VERSION)
    return false;
  if (value.type === 'shutdown') return true;
  if (value.type !== 'activate-context' && value.type !== 'select-change') return false;
  try {
    parseDesktopLaunchContext(value.type === 'activate-context' ? value.context : value.selection);
    return true;
  } catch {
    return false;
  }
}
