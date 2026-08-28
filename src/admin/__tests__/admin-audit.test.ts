import express from 'express';
import request from 'supertest';
import { createAdminRouter } from '../admin.router';

// ---------------------------------------------------------------------------
// Mock DB helpers
// ---------------------------------------------------------------------------

const mockQuery = jest.fn();
const mockPool = { query: mockQuery } as unknown as import('pg').Pool;

/**
 * Build a minimal Express app with the admin router.
 * `userOverride` is injected as req.user to simulate auth middleware.
 */
function createApp(userOverride?: { id: string; email: string; tier: string }) {
  const app = express();
  app.use(express.json());
  if (userOverride) {
    app.use((req: any, _res, next) => {
      req.user = userOverride;
      next();
    });
  }
  app.use(createAdminRouter(mockPool));
  return app;
}

const adminUser = { id: 'admin-1', email: 'admin@example.com', tier: 'enterprise' };
const regularUser = { id: 'user-1', email: 'user@example.com', tier: 'pro' };

const sampleLogs = [
  {
    id: 1,
    user_id: 'user-1',
    entity_type: 'auth',
    entity_id: null,
    action: 'login',
    ip_address: '1.2.3.4',
    user_agent: 'curl/7',
    correlation_id: 'corr-1',
    timestamp: '2026-01-01T00:00:00Z',
  },
];

// ---------------------------------------------------------------------------
// Role enforcement
// ---------------------------------------------------------------------------

describe('GET /api/admin/audit-logs — access control', () => {
  beforeEach(() => mockQuery.mockReset());

  it('returns 401 when not authenticated', async () => {
    const app = createApp(); // no user injected
    await request(app).get('/api/admin/audit-logs').expect(401);
  });

  it('returns 403 when user is not admin', async () => {
    // Role check query returns 'user' role
    mockQuery.mockResolvedValueOnce({ rows: [{ role: 'user' }] });
    const app = createApp(regularUser);
    await request(app).get('/api/admin/audit-logs').expect(403);
  });

  it('returns 403 when user record not found in DB', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const app = createApp(regularUser);
    await request(app).get('/api/admin/audit-logs').expect(403);
  });

  it('allows access when role is admin', async () => {
    // Role check → admin; count query; data query
    mockQuery
      .mockResolvedValueOnce({ rows: [{ role: 'admin' }] })
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [] });
    const app = createApp(adminUser);
    await request(app).get('/api/admin/audit-logs').expect(200);
  });
});

// ---------------------------------------------------------------------------
// Pagination and filtering
// ---------------------------------------------------------------------------

describe('GET /api/admin/audit-logs — pagination', () => {
  beforeEach(() => mockQuery.mockReset());

  function stubAdmin() {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ role: 'admin' }] })  // role check
      .mockResolvedValueOnce({ rows: [{ count: '1' }] })     // count
      .mockResolvedValueOnce({ rows: sampleLogs });           // data
  }

  it('returns paginated logs with metadata', async () => {
    stubAdmin();
    const app = createApp(adminUser);
    const res = await request(app).get('/api/admin/audit-logs').expect(200);

    expect(res.body.logs).toHaveLength(1);
    expect(res.body.total).toBe(1);
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(50);
    expect(res.body.totalPages).toBe(1);
  });

  it('respects page and limit query params', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ role: 'admin' }] })
      .mockResolvedValueOnce({ rows: [{ count: '100' }] })
      .mockResolvedValueOnce({ rows: sampleLogs });
    const app = createApp(adminUser);
    const res = await request(app)
      .get('/api/admin/audit-logs?page=2&limit=10')
      .expect(200);

    expect(res.body.page).toBe(2);
    expect(res.body.limit).toBe(10);
    expect(res.body.totalPages).toBe(10);
  });

  it('passes user_id filter to DB query', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ role: 'admin' }] })
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [] });
    const app = createApp(adminUser);
    await request(app)
      .get('/api/admin/audit-logs?user_id=00000000-0000-0000-0000-000000000001')
      .expect(200);

    // Count query should contain user_id condition
    const countCall = mockQuery.mock.calls[1];
    expect(countCall[0]).toContain('user_id');
    expect(countCall[1]).toContain('00000000-0000-0000-0000-000000000001');
  });

  it('passes action filter to DB query', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ role: 'admin' }] })
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [] });
    const app = createApp(adminUser);
    await request(app)
      .get('/api/admin/audit-logs?action=login_failed')
      .expect(200);

    const countCall = mockQuery.mock.calls[1];
    expect(countCall[0]).toContain('action');
    expect(countCall[1]).toContain('login_failed');
  });

  it('passes date_from and date_to filters', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ role: 'admin' }] })
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [] });
    const app = createApp(adminUser);
    await request(app)
      .get('/api/admin/audit-logs?date_from=2026-01-01T00:00:00Z&date_to=2026-12-31T23:59:59Z')
      .expect(200);

    const countCall = mockQuery.mock.calls[1];
    expect(countCall[0]).toContain('timestamp >=');
    expect(countCall[0]).toContain('timestamp <=');
  });
});

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

describe('GET /api/admin/audit-logs — input validation', () => {
  beforeEach(() => mockQuery.mockReset());

  function stubAdminRole() {
    mockQuery.mockResolvedValueOnce({ rows: [{ role: 'admin' }] });
  }

  it('returns 400 for invalid user_id (not a UUID)', async () => {
    stubAdminRole();
    const app = createApp(adminUser);
    await request(app)
      .get('/api/admin/audit-logs?user_id=not-a-uuid')
      .expect(400);
  });

  it('returns 400 for invalid date_from', async () => {
    stubAdminRole();
    const app = createApp(adminUser);
    await request(app)
      .get('/api/admin/audit-logs?date_from=not-a-date')
      .expect(400);
  });

  it('caps limit at 200', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ role: 'admin' }] })
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [] });
    const app = createApp(adminUser);
    const res = await request(app)
      .get('/api/admin/audit-logs?limit=999')
      .expect(400); // 999 > 200 → validation error
    expect(res.body.error).toBe('validation_failed');
  });
});

// ---------------------------------------------------------------------------
// Integration: response shape
// ---------------------------------------------------------------------------

describe('GET /api/admin/audit-logs — response shape', () => {
  beforeEach(() => mockQuery.mockReset());

  it('returns expected fields in log entries', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ role: 'admin' }] })
      .mockResolvedValueOnce({ rows: [{ count: '1' }] })
      .mockResolvedValueOnce({ rows: sampleLogs });
    const app = createApp(adminUser);
    const res = await request(app).get('/api/admin/audit-logs').expect(200);

    const log = res.body.logs[0];
    expect(log).toHaveProperty('id');
    expect(log).toHaveProperty('user_id');
    expect(log).toHaveProperty('entity_type');
    expect(log).toHaveProperty('action');
    expect(log).toHaveProperty('ip_address');
    expect(log).toHaveProperty('user_agent');
    expect(log).toHaveProperty('correlation_id');
    expect(log).toHaveProperty('timestamp');
  });
});
