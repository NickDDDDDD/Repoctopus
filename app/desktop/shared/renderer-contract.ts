import { desktopProjectionSchema, desktopDeltaSchema } from './projection-schema.js';
import type { DesktopApplicationSnapshot } from '../../../services/desktop-application.js';
import { parseDesktopLaunchContext, type DesktopLaunchContext } from './launch-context.js';
import type {
  ChangeProjectionDelta,
  ChangeProjectionSnapshot,
} from '../../../domains/trajectory/projection.js';

export const DESKTOP_BACKEND_STATE_CHANNEL = 'repoctopus:desktop-backend-state';
export const DESKTOP_RETRY_CHANNEL = 'repoctopus:desktop-retry';
export const DESKTOP_PROJECTION_DELTA_CHANNEL = 'repoctopus:desktop-projection-delta';
export const DESKTOP_SELECT_CHANGE_CHANNEL = 'repoctopus:desktop-select-change';
export const DESKTOP_RENDERER_PROTOCOL_VERSION = 1 as const;
export const MAX_DESKTOP_ERROR_CHARS = 4096;

export type DesktopShellState =
  | { protocolVersion: 1; phase: 'starting' }
  | {
      protocolVersion: 1;
      phase: 'ready';
      snapshot: DesktopApplicationSnapshot;
      projection: ChangeProjectionSnapshot;
    }
  | { protocolVersion: 1; phase: 'error'; message: string };

export function isDesktopProjectionSnapshot(value: unknown): value is ChangeProjectionSnapshot {
  return desktopProjectionSchema.safeParse(value).success;
}

export function isDesktopApplicationSnapshot(value: unknown): value is DesktopApplicationSnapshot {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const snapshot = value as Record<string, unknown>;
  if (
    snapshot.apiVersion !== 'repoctopus.desktop/v1alpha1' ||
    snapshot.protocolVersion !== DESKTOP_RENDERER_PROTOCOL_VERSION ||
    snapshot.phase !== 'ready' ||
    Object.keys(snapshot).length !== 5
  )
    return false;
  try {
    if (snapshot.activeContext !== null) parseDesktopLaunchContext(snapshot.activeContext);
    if (snapshot.selectedContext !== null) parseDesktopLaunchContext(snapshot.selectedContext);
    return true;
  } catch {
    return false;
  }
}

export function isDesktopShellState(value: unknown): value is DesktopShellState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const state = value as Record<string, unknown>;
  if (state.protocolVersion !== DESKTOP_RENDERER_PROTOCOL_VERSION) return false;
  if (state.phase === 'starting') return true;
  if (state.phase === 'error')
    return typeof state.message === 'string' && state.message.length <= MAX_DESKTOP_ERROR_CHARS;
  return (
    state.phase === 'ready' &&
    isDesktopApplicationSnapshot(state.snapshot) &&
    isDesktopProjectionSnapshot(state.projection)
  );
}

export interface RepoctopusDesktopBridge {
  currentState(): Promise<DesktopShellState>;
  retry(): void;
  selectChange(selection: DesktopLaunchContext): void;
  onState(listener: (state: DesktopShellState) => void): () => void;
  onProjection(listener: (update: DesktopProjectionUpdate) => void): () => void;
}

export interface DesktopProjectionUpdate {
  snapshot: ChangeProjectionSnapshot;
  delta: ChangeProjectionDelta;
}

export function isDesktopProjectionUpdate(value: unknown): value is DesktopProjectionUpdate {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const update = value as Record<string, unknown>;
  const delta = desktopDeltaSchema.safeParse(update.delta);
  return (
    delta.success &&
    isDesktopProjectionSnapshot(update.snapshot) &&
    delta.data.version === update.snapshot.version &&
    delta.data.previousVersion < update.snapshot.version
  );
}
