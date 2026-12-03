/** Minimum interval between outgoing volume IPC commands. */
export const VOLUME_THROTTLE_MS = 60;

export type ThrottleClock = {
  now: () => number;
  setTimeout: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  clearTimeout: (handle: ReturnType<typeof setTimeout>) => void;
};

const DEFAULT_CLOCK: ThrottleClock = {
  now: () => Date.now(),
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => globalThis.clearTimeout(handle),
};

export type TrailingThrottle<T> = {
  call: (value: T) => void;
  cancel: () => void;
  flush: () => void;
};

/**
 * Sends at most once every `intervalMs`, leading immediately when idle and guaranteeing the latest
 * trailing value is dispatched once the interval elapses.
 */
export function createTrailingThrottle<T>(
  send: (value: T) => void,
  intervalMs = VOLUME_THROTTLE_MS,
  clock: ThrottleClock = DEFAULT_CLOCK,
): TrailingThrottle<T> {
  let lastSentAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let hasPending = false;
  let pendingValue!: T;

  const clearTimer = () => {
    if (timer !== null) {
      clock.clearTimeout(timer);
      timer = null;
    }
  };

  const emit = (value: T) => {
    lastSentAt = clock.now();
    send(value);
  };

  const flush = () => {
    clearTimer();
    if (!hasPending) return;
    const value = pendingValue;
    hasPending = false;
    emit(value);
  };

  const call = (value: T) => {
    const elapsed = clock.now() - lastSentAt;
    if (elapsed >= intervalMs && timer === null) {
      hasPending = false;
      emit(value);
      return;
    }

    pendingValue = value;
    hasPending = true;
    if (timer === null) {
      const remaining = Math.max(0, intervalMs - elapsed);
      timer = clock.setTimeout(() => {
        timer = null;
        if (!hasPending) return;
        const latest = pendingValue;
        hasPending = false;
        emit(latest);
      }, remaining);
    }
  };

  const cancel = () => {
    clearTimer();
    hasPending = false;
  };

  return { call, cancel, flush };
}

type VolumeSyncListener = (volume: number) => void;
const volumeSyncListeners = new Set<VolumeSyncListener>();

/** Notifies in-window media state hooks when the collapsed waveform changes system volume directly. */
export function publishVolumeSync(volume: number) {
  for (const listener of volumeSyncListeners) {
    listener(volume);
  }
}

export function subscribeVolumeSync(listener: VolumeSyncListener): () => void {
  volumeSyncListeners.add(listener);
  return () => {
    volumeSyncListeners.delete(listener);
  };
}
