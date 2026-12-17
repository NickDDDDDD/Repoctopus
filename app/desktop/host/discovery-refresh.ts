import type {
  DesktopReceiverDiscovery,
  DesktopReceiverDiscoveryHandle,
} from './receiver-discovery.js';

export function startDiscoveryRefresh(
  discovery: Pick<DesktopReceiverDiscovery, 'refresh' | 'remove'>,
  handle: DesktopReceiverDiscoveryHandle,
  onFailure: (error: unknown) => void,
): () => Promise<void> {
  let pending: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (pending) return;
    pending = discovery
      .refresh(handle)
      .catch(onFailure)
      .finally(() => {
        pending = undefined;
      });
  }, 15_000);
  timer.unref();

  return async () => {
    clearInterval(timer);
    // A refresh already checking ownership can still replace the registration file.
    // Wait before remove rechecks the instance id and unlinks our registration.
    await pending;
    await discovery.remove(handle);
  };
}
