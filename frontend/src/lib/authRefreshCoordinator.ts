import axios from 'axios';

type AuthChannelMessage =
  | { type: 'REFRESH_SUCCESS'; accessToken: string; completedAt: number }
  | { type: 'REFRESH_FAILED'; completedAt: number }
  | { type: 'LOGOUT' };

type AuthChannelListener = (message: AuthChannelMessage) => void;
type TokenChangeListener = (token: string | null) => void;

export type RefreshResult =
  | { status: 'success'; accessToken: string }
  | { status: 'terminal_failure' }
  | { status: 'transient_failure' };

const CHANNEL_NAME = 'pulseops_auth_refresh';
const LOCK_NAME = 'pulseops_auth_refresh_lock';

let inMemoryAccessToken: string | null = null;
let inFlightRefresh: Promise<RefreshResult> | null = null;
let lastRefresh: { token: string; completedAt: number } | null = null;
const listeners = new Set<AuthChannelListener>();
const tokenListeners = new Set<TokenChangeListener>();

function updateInMemoryAccessToken(nextToken: string | null): void {
  if (inMemoryAccessToken === nextToken) {
    return;
  }
  inMemoryAccessToken = nextToken;
  for (const listener of tokenListeners) {
    listener(nextToken);
  }
}

function isValidAuthChannelMessage(data: unknown): data is AuthChannelMessage {
  if (typeof data !== 'object' || data === null) return false;
  const record = data as Record<string, unknown>;

  if (record.type === 'LOGOUT') return true;
  if (record.type === 'REFRESH_FAILED') return typeof record.completedAt === 'number';
  if (record.type === 'REFRESH_SUCCESS') {
    return typeof record.accessToken === 'string' && typeof record.completedAt === 'number';
  }
  return false;
}

function isTerminalAuthError(err: unknown): boolean {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    return status === 401 || status === 403;
  }
  return false;
}

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;

if (channel) {
  channel.onmessage = (event: MessageEvent<unknown>) => {
    if (!isValidAuthChannelMessage(event.data)) {
      return;
    }

    const msg = event.data;
    if (msg.type === 'REFRESH_SUCCESS') {
      lastRefresh = { token: msg.accessToken, completedAt: msg.completedAt };
      updateInMemoryAccessToken(msg.accessToken);
    } else if (msg.type === 'REFRESH_FAILED' || msg.type === 'LOGOUT') {
      lastRefresh = null;
      updateInMemoryAccessToken(null);
    }

    for (const listener of listeners) {
      listener(msg);
    }
  };
}

export function subscribeAuthChannel(listener: AuthChannelListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function subscribeAccessTokenChange(listener: TokenChangeListener): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setAccessToken(token: string | null, broadcastLogout = true): void {
  if (token === null) {
    lastRefresh = null;
    updateInMemoryAccessToken(null);
    if (broadcastLogout) {
      channel?.postMessage({ type: 'LOGOUT' } satisfies AuthChannelMessage);
    }
    return;
  }

  updateInMemoryAccessToken(token);
}

async function runWithCrossTabLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request(LOCK_NAME, fn);
  }
  return fn();
}

/**
 * Coordinates access-token refresh across concurrent requests within a tab
 * (single in-flight Promise) and across browser tabs (Web Locks + BroadcastChannel).
 * Distinguishes terminal auth failures (401/403) from transient network/5xx errors
 * so temporary connectivity issues do not wipe valid sessions across tabs.
 */
export async function coordinateTokenRefresh(
  refreshFn: () => Promise<string>,
): Promise<RefreshResult> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  const requestStartedAt = Date.now();

  inFlightRefresh = runWithCrossTabLock(async (): Promise<RefreshResult> => {
    if (lastRefresh && lastRefresh.completedAt >= requestStartedAt) {
      updateInMemoryAccessToken(lastRefresh.token);
      return { status: 'success', accessToken: lastRefresh.token };
    }

    try {
      const nextToken = await refreshFn();
      const completedAt = Date.now();
      lastRefresh = { token: nextToken, completedAt };
      updateInMemoryAccessToken(nextToken);
      channel?.postMessage({
        type: 'REFRESH_SUCCESS',
        accessToken: nextToken,
        completedAt,
      } satisfies AuthChannelMessage);
      // Allow BroadcastChannel message delivery to waiting tabs before releasing the lock.
      await new Promise((resolve) => setTimeout(resolve, 25));
      return { status: 'success', accessToken: nextToken };
    } catch (err) {
      if (isTerminalAuthError(err)) {
        lastRefresh = null;
        updateInMemoryAccessToken(null);
        channel?.postMessage({
          type: 'REFRESH_FAILED',
          completedAt: Date.now(),
        } satisfies AuthChannelMessage);
        return { status: 'terminal_failure' };
      }

      // Transient network/5xx error: preserve session state so user is not logged out.
      return { status: 'transient_failure' };
    }
  }).finally(() => {
    inFlightRefresh = null;
  });

  return inFlightRefresh;
}
