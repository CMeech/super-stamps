import type { WorkerSmoke } from './worker-smoke.ts';

import { expect, it } from 'vitest';

import { createClient } from './worker-smoke.ts';

export function registerAssets(smoke: WorkerSmoke) {
  it('serves a known asset through the Worker ASSETS binding', async () => {
    const { ASSETS } = await smoke.harness.getWorker<{ ASSETS: { fetch: typeof fetch } }>().getEnv();
    const response = await ASSETS.fetch(new URL('/robots.txt', smoke.base).href);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('User-agent: *');
  });

  it('keeps document CSP off static fonts and applies it to rendered error pages', async () => {
    const { request } = createClient(smoke);
    const font = await request('/fonts/Sora-VariableFont.ttf');
    expect(font.status).toBe(200);
    expect(font.headers.get('content-type')).toContain('font/ttf');
    expect(font.headers.has('content-security-policy')).toBe(false);
    expect(font.headers.has('content-security-policy-report-only')).toBe(false);
    await font.arrayBuffer();

    const missing = await request('/missing-csp-smoke-page', { headers: { Accept: 'text/html' } });
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-type')).toContain('text/html');
    expect(missing.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(missing.headers.get('content-security-policy-report-only')).toContain("frame-ancestors 'none'");
    await missing.text();
  });
}
