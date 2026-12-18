import { desktopProjectionSchema } from './projection-schema.js';
import type { ChangeProjectionSnapshot } from '../../../domains/trajectory/projection.js';
export function isDesktopProjectionSnapshot(value: unknown): value is ChangeProjectionSnapshot {
  return desktopProjectionSchema.safeParse(value).success;
}
