import type { Request } from 'express';
import type { PulseOpsEnvironment, TelemetryErrorMetadata } from './types';

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]'],
  [/po_live_[A-Za-z0-9_-]+/g, 'po_live_[REDACTED]'],
  [/(password|secret|token|api[_-]?key|authorization)\s*[:=]\s*\S+/gi, '$1=[REDACTED]'],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]'],
  [/\b(?:\d[ -]*?){13,19}\b/g, '[REDACTED_NUMBER]'],
];

export function normalizeMethod(method: string | undefined): string {
  const upper = (method || 'GET').trim().toUpperCase();
  return ALLOWED_METHODS.has(upper) ? upper : 'GET';
}

function stripQueryAndHash(rawPath: string): string {
  const qIndex = rawPath.indexOf('?');
  const hIndex = rawPath.indexOf('#');
  let end = rawPath.length;
  if (qIndex !== -1 && qIndex < end) end = qIndex;
  if (hIndex !== -1 && hIndex < end) end = hIndex;
  return rawPath.slice(0, end);
}

export function normalizeRoute(req: Request): string {
  // baseUrl contains resolved mount parameters, even with a templated leaf.
  const path = req.route?.path;
  const template = Array.isArray(path) ? path[0] : path;
  if (typeof template !== 'string') return '/:unmatched';
  const candidate = (req.baseUrl ? '/:mount' : '') + template;
  let normalized = stripQueryAndHash(candidate)
    .replace(/\/{2,}/g, '/')
    .trim();
  if (!normalized.startsWith('/')) {
    normalized = `/${normalized}`;
  }
  if (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1);
  }
  return normalized.slice(0, 256) || '/';
}

export function isRouteExcluded(route: string, excludeRoutes: Array<string | RegExp>): boolean {
  for (const pattern of excludeRoutes) {
    if (typeof pattern === 'string') {
      if (route === pattern || route.startsWith(`${pattern}/`)) {
        return true;
      }
    } else if (pattern instanceof RegExp) {
      pattern.lastIndex = 0;
      if (pattern.test(route)) {
        return true;
      }
    }
  }
  return false;
}

export function redactSensitiveText(input: string): string {
  let output = input;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    pattern.lastIndex = 0;
    output = output.replace(pattern, replacement);
  }
  return output;
}

export function sanitizeError(err: unknown): TelemetryErrorMetadata | undefined {
  if (!err || typeof err !== 'object') {
    return undefined;
  }

  const record = err as Record<string, unknown>;
  const metadata: TelemetryErrorMetadata = {};

  // Never serialize arbitrary third-party error values or message text.
  const { name, code, message } = record;
  if (typeof name === 'string') {
    metadata.name = [
      'TypeError',
      'RangeError',
      'SyntaxError',
      'ReferenceError',
      'TimeoutError',
      'PaymentGatewayTimeoutError',
    ].includes(name)
      ? name
      : 'Error';
  }
  if (
    typeof code === 'string' &&
    ['ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EPIPE', 'EAI_AGAIN'].includes(code)
  )
    metadata.code = code;
  if (typeof message === 'string' && message) {
    const markers = redactSensitiveText(message.slice(0, 1024)).match(
      /Bearer \[REDACTED\]|password=\[REDACTED\]/gi,
    );
    metadata.message = markers?.join(' ').slice(0, 300) || '[REDACTED]';
  }

  return Object.keys(metadata).length > 0 ? metadata : undefined;
}

export function normalizeEnvironment(env?: string): PulseOpsEnvironment | undefined {
  if (!env) return undefined;
  const upper = env.trim().toUpperCase();
  if (upper === 'DEVELOPMENT' || upper === 'STAGING' || upper === 'PRODUCTION') {
    return upper;
  }
  if (upper === 'DEV') return 'DEVELOPMENT';
  if (upper === 'PROD') return 'PRODUCTION';
  return undefined;
}
