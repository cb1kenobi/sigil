import nextConfig from '../next.config.ts';
import assert from 'node:assert/strict';
import { it } from 'node:test';

it('should send the security headers with every path', async () => {
  const rules = await nextConfig.headers?.();
  const every = rules?.find(({ source }) => source === '/:path*');
  assert.deepEqual(Object.fromEntries((every?.headers ?? []).map((h) => [h.key, h.value])), {
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Strict-Transport-Security': 'max-age=63072000',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
});
