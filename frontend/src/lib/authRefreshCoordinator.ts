type AuthChannelMessage =
  | { type: 'REFRESH_SUCCESS'; accessToken: string; completedAt: number }
  | { type: 'REFRESH_FAILED'; completedAt: number }
  | { type: 'LOGOUT' };

const CHANNEL_NAME = 'pulseops_auth_refresh';
const LOCK_NAME = 'pulseops_auth_refresh_lock';

let inMemoryAccessToken: string | null = null;
let inFlightRefresh: Promise<string | null> | null = null;
let lastRefresh: { token: string; completedAt: number } | null = null;

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;

if (channel) {
  channel.onmessage = (event: MessageEvent<AuthChannelMessage>) => {
    const msg = event.data;
    if (msg.type === 'REFRESH_SUCCESS') {
      inMemoryAccessToken = msg.accessToken;
      lastRefresh = { token: msg.accessToken, completedAt: msg.completedAt };
    } else if (msg.type === 'REFRESH_FAILED' || msg.type === 'LOGOUT') {
      inMemoryAccessToken = null;
      lastRefresh = null;
    }
  };
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
  if (token === null) {
    lastRefresh = null;
    channel?.postMessage({ type: 'LOGOUT' } satisfies AuthChannelMessage);
  }
}

async function runWithCrossTabLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request(LOCK_NAME, fn);
  }
  return fn();
}

/**
 * Coordinates access-token refresh across concurrent requests within a tab
 * (single in-flight Promise) and across browser tabs (Web Locks + BroadcastChannel)
 * so legitimate concurrent 401s do not trigger backend refresh-token reuse detection.
 */
export async function coordinateTokenRefresh(
  refreshFn: () => Promise<string>,
): Promise<string | null> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  const requestStartedAt = Date.now();

  inFlightRefresh = runWithCrossTabLock(async () => {
    // If another tab completed a refresh while we waited for the lock, reuse its token.
    if (lastRefresh && lastRefresh.completedAt >= requestStartedAt) {
      inMemoryAccessToken = lastRefresh.token;
      return lastRefresh.token;
    }

    try {
      const nextToken = await refreshFn();
      const completedAt = Date.now();
      inMemoryAccessToken = nextToken;
      lastRefresh = { token: nextToken, completedAt };
      channel?.postMessage({
        type: 'REFRESH_SUCCESS',
        accessToken: nextToken,
        completedAt,
      } satisfies AuthChannelMessage);
      return nextToken;
    } catch {
      inMemoryAccessToken = null;
      lastRefresh = null;
      channel?.postMessage({
        type: 'REFRESH_FAILED',
        completedAt: Date.now(),
      } satisfies AuthChannelMessage);
      return null;
    }
  }).finally(() => {
    inFlightRefresh = null;
  });

  return inFlightRefresh;
}
