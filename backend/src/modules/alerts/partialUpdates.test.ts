import { expect, it } from 'vitest';
import { patchConfig } from './alerts.validation';
import { patch } from '../health-checks/checks.validation';

it.each([
  ['alerts', patchConfig],
  ['uptime checks', patch],
] as const)('preserves omitted settings when toggling %s', (_, schema) => {
  const toggle = { version: 2, enabled: false };
  expect(schema.parse(toggle)).toStrictEqual(toggle);
  expect(schema.safeParse({ version: 2 }).success).toBe(false);
});
