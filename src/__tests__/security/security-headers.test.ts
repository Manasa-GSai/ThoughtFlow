import supertest from 'supertest';
import express from 'express';
import { securityHeadersMiddleware } from '../../middleware/security-headers';

function buildApp() {
  const app = express();
  app.use(securityHeadersMiddleware);
  app.get('/test', (_req, res) => res.json({ ok: true }));
  return app;
}

describe('securityHeadersMiddleware', () => {
  let request: ReturnType<typeof supertest>;

  beforeAll(() => {
    request = supertest(buildApp());
  });

  it('sets X-Content-Type-Options: nosniff', async () => {
    const res = await request.get('/test');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('sets X-Frame-Options: DENY', async () => {
    const res = await request.get('/test');
    expect(res.headers['x-frame-options']).toBe('DENY');
  });

  it('sets Strict-Transport-Security', async () => {
    const res = await request.get('/test');
    expect(res.headers['strict-transport-security']).toMatch(/max-age=\d+/);
    expect(res.headers['strict-transport-security']).toContain('includeSubDomains');
  });

  it('sets Content-Security-Policy', async () => {
    const res = await request.get('/test');
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
  });

  it('sets Referrer-Policy: no-referrer', async () => {
    const res = await request.get('/test');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it('sets Permissions-Policy', async () => {
    const res = await request.get('/test');
    expect(res.headers['permissions-policy']).toBeDefined();
  });
});
