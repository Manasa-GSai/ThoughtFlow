import { EventEmitter } from 'node:events';
import { Request, Response, NextFunction } from 'express';
import {
  createAuditMiddleware,
  deriveEntityType,
  deriveAction,
  filterSensitiveData,
} from '../audit';
import { Logger } from '../../logger/logger';
import { runWithCorrelation } from '../../logger/correlation';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mockPool(queryImpl?: jest.Mock) {
  const query = queryImpl ?? jest.fn().mockResolvedValue({ rows: [] });
  return { query } as unknown as import('pg').Pool;
}

function mockLogger(): Logger & {
  errors: Array<[string, Record<string, unknown> | undefined]>;
} {
  const errors: Array<[string, Record<string, unknown> | undefined]> = [];
  return {
    fatal: jest.fn(),
    error: (msg: string, meta?: Record<string, unknown>) => errors.push([msg, meta]),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    trace: jest.fn(),
    errors,
  };
}

/** Build a minimal Express-like Request. */
function makeReq(overrides: Partial<Request> = {}): Request {
  return {
    method: 'GET',
    originalUrl: '/api/thoughts',
    url: '/api/thoughts',
    ip: '1.2.3.4',
    params: {},
    get: (name: string) => {
      if (name === 'user-agent') return 'test-agent/1.0';
      return undefined;
    },
    ...overrides,
  } as unknown as Request;
}

/** Build a minimal EventEmitter-backed Response. */
function makeRes(statusCode = 200): Response & EventEmitter {
  const emitter = new EventEmitter() as EventEmitter & Partial<Response>;
  emitter.statusCode = statusCode;
  return emitter as Response & EventEmitter;
}

/** Run the middleware and fire the 'finish' event, then flush setImmediate tasks. */
async function runMiddleware(
  req: Request,
  res: Response & EventEmitter,
  mw: ReturnType<typeof createAuditMiddleware>,
): Promise<void> {
  const next: NextFunction = jest.fn();
  mw(req, res, next);
  res.emit('finish');
  // Allow setImmediate callbacks to execute
  await new Promise<void>((resolve) => setImmediate(resolve));
}

// ---------------------------------------------------------------------------
// deriveEntityType
// ---------------------------------------------------------------------------

describe('deriveEntityType', () => {
  it.each([
    ['/api/auth/login', 'auth'],
    ['/api/auth/register', 'auth'],
    ['/api/auth/logout', 'auth'],
    ['/api/auth/refresh', 'auth'],
    ['/api/thoughts', 'thought'],
    ['/api/thoughts/abc-123', 'thought'],
    ['/api/categories', 'category'],
    ['/api/action-items', 'action_item'],
    ['/api/user/profile', 'user'],
    ['/api/admin/audit-logs', 'admin'],
  ])('%s → %s', (path, expected) => {
    expect(deriveEntityType(path)).toBe(expected);
  });

  it.each(['/health', '/health/ready', '/metrics', '/unknown-path'])(
    '%s → undefined',
    (path) => {
      expect(deriveEntityType(path)).toBeUndefined();
    },
  );

  it('strips query string before matching', () => {
    expect(deriveEntityType('/api/thoughts?limit=10')).toBe('thought');
  });
});

// ---------------------------------------------------------------------------
// deriveAction
// ---------------------------------------------------------------------------

describe('deriveAction', () => {
  it('maps login success', () => expect(deriveAction('POST', '/api/auth/login', 200)).toBe('login'));
  it('maps login failure', () => expect(deriveAction('POST', '/api/auth/login', 401)).toBe('login_failed'));
  it('maps register success', () => expect(deriveAction('POST', '/api/auth/register', 201)).toBe('register'));
  it('maps register failure', () => expect(deriveAction('POST', '/api/auth/register', 409)).toBe('register_failed'));
  it('maps logout', () => expect(deriveAction('POST', '/api/auth/logout', 204)).toBe('logout'));
  it('maps token refresh success', () => expect(deriveAction('POST', '/api/auth/refresh', 200)).toBe('token_refresh'));
  it('maps token refresh failure', () => expect(deriveAction('POST', '/api/auth/refresh', 401)).toBe('token_refresh_failed'));
  it('maps POST → create', () => expect(deriveAction('POST', '/api/thoughts', 201)).toBe('create'));
  it('maps PUT → update', () => expect(deriveAction('PUT', '/api/thoughts/1', 200)).toBe('update'));
  it('maps PATCH → update', () => expect(deriveAction('PATCH', '/api/thoughts/1', 200)).toBe('update'));
  it('maps DELETE → delete', () => expect(deriveAction('DELETE', '/api/thoughts/1', 204)).toBe('delete'));
  it('maps GET → read', () => expect(deriveAction('GET', '/api/thoughts', 200)).toBe('read'));
});

// ---------------------------------------------------------------------------
// filterSensitiveData
// ---------------------------------------------------------------------------

describe('filterSensitiveData', () => {
  it('removes password fields', () => {
    const result = filterSensitiveData({ username: 'alice', password: 'secret' });
    expect(result).toEqual({ username: 'alice' });
    expect(result).not.toHaveProperty('password');
  });

  it('removes token fields', () => {
    const result = filterSensitiveData({ user_id: 'u1', access_token: 'tok', data: 'ok' });
    expect(result).not.toHaveProperty('access_token');
    expect(result).toHaveProperty('user_id');
  });

  it('removes secret fields', () => {
    const result = filterSensitiveData({ api_secret: 'xyz', name: 'test' });
    expect(result).not.toHaveProperty('api_secret');
  });

  it('is case-insensitive on field names', () => {
    const result = filterSensitiveData({ Password: 'abc', TOKEN: 'xyz' });
    expect(result).not.toHaveProperty('Password');
    expect(result).not.toHaveProperty('TOKEN');
  });

  it('strips sensitive fields recursively', () => {
    const result = filterSensitiveData({
      user: { id: '1', password: 'x' },
      meta: { token: 't', label: 'ok' },
    });
    expect((result.user as Record<string, unknown>)).not.toHaveProperty('password');
    expect((result.meta as Record<string, unknown>)).not.toHaveProperty('token');
    expect((result.meta as Record<string, unknown>).label).toBe('ok');
  });

  it('leaves non-sensitive fields intact', () => {
    const result = filterSensitiveData({ id: '1', category: 'work', raw_text: 'hello' });
    expect(result).toEqual({ id: '1', category: 'work', raw_text: 'hello' });
  });

  it('does not mutate the original object', () => {
    const original = { password: 'secret', name: 'alice' };
    filterSensitiveData(original);
    expect(original).toHaveProperty('password', 'secret');
  });
});

// ---------------------------------------------------------------------------
// createAuditMiddleware — event capture
// ---------------------------------------------------------------------------

describe('createAuditMiddleware', () => {
  it('calls next() immediately', async () => {
    const mw = createAuditMiddleware(mockPool(), mockLogger());
    const next = jest.fn();
    const req = makeReq({ originalUrl: '/api/auth/login', method: 'POST' });
    const res = makeRes(200);
    mw(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('inserts an audit row for a successful login', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const mw = createAuditMiddleware(mockPool(query), mockLogger());
    const req = makeReq({
      method: 'POST',
      originalUrl: '/api/auth/login',
      ip: '10.0.0.1',
    });
    const res = makeRes(200);

    await runWithCorrelation({ correlation_id: 'corr-1' }, () => runMiddleware(req, res, mw));

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('INSERT INTO audit_log');
    expect(params[1]).toBe('auth');    // entity_type
    expect(params[3]).toBe('login');   // action
    expect(params[6]).toBe('corr-1'); // correlation_id
  });

  it('logs login_failed when status is 401', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const mw = createAuditMiddleware(mockPool(query), mockLogger());
    const req = makeReq({ method: 'POST', originalUrl: '/api/auth/login' });
    const res = makeRes(401);

    await runMiddleware(req, res, mw);

    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params[3]).toBe('login_failed');
  });

  it('logs mutation events on thought paths', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const mw = createAuditMiddleware(mockPool(query), mockLogger());
    const req = makeReq({
      method: 'DELETE',
      originalUrl: '/api/thoughts/uuid-123',
      params: { id: 'uuid-123' },
    } as unknown as Partial<Request>);
    const res = makeRes(204);

    await runMiddleware(req, res, mw);

    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params[1]).toBe('thought'); // entity_type
    expect(params[2]).toBe('uuid-123'); // entity_id
    expect(params[3]).toBe('delete');   // action
  });

  it('does NOT log GET /api/thoughts (read) by default', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const mw = createAuditMiddleware(mockPool(query), mockLogger());
    const req = makeReq({ method: 'GET', originalUrl: '/api/thoughts' });
    const res = makeRes(200);

    await runMiddleware(req, res, mw);

    expect(query).not.toHaveBeenCalled();
  });

  it('logs GET /api/thoughts when thought is in logReads', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const mw = createAuditMiddleware(mockPool(query), mockLogger(), { logReads: ['thought'] });
    const req = makeReq({ method: 'GET', originalUrl: '/api/thoughts' });
    const res = makeRes(200);

    await runMiddleware(req, res, mw);

    expect(query).toHaveBeenCalledTimes(1);
  });

  it('does NOT log /health or /metrics paths', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const mw = createAuditMiddleware(mockPool(query), mockLogger());

    for (const path of ['/health', '/health/ready', '/metrics']) {
      const req = makeReq({ method: 'GET', originalUrl: path });
      const res = makeRes(200);
      await runMiddleware(req, res, mw);
    }

    expect(query).not.toHaveBeenCalled();
  });

  it('captures user_id from req.user', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const mw = createAuditMiddleware(mockPool(query), mockLogger());
    const req = makeReq({
      method: 'POST',
      originalUrl: '/api/thoughts',
      user: { id: 'user-abc', email: 'a@b.com', tier: 'free' },
    } as unknown as Partial<Request>);
    const res = makeRes(201);

    await runMiddleware(req, res, mw);

    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params[0]).toBe('user-abc'); // user_id
  });

  it('falls back to correlation context user_id when req.user is absent', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const mw = createAuditMiddleware(mockPool(query), mockLogger());
    const req = makeReq({ method: 'POST', originalUrl: '/api/auth/logout' });
    const res = makeRes(204);

    await runWithCorrelation({ correlation_id: 'c1', user_id: 'ctx-user' }, () =>
      runMiddleware(req, res, mw),
    );

    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params[0]).toBe('ctx-user');
  });

  it('stores null user_id for anonymous events (failed login)', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const mw = createAuditMiddleware(mockPool(query), mockLogger());
    const req = makeReq({ method: 'POST', originalUrl: '/api/auth/login' });
    const res = makeRes(401);

    await runMiddleware(req, res, mw);

    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params[0]).toBeNull(); // user_id is null for failed anonymous login
  });

  it('captures ip_address and user_agent', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const mw = createAuditMiddleware(mockPool(query), mockLogger());
    const req = makeReq({
      method: 'DELETE',
      originalUrl: '/api/thoughts/x',
      ip: '::ffff:192.168.1.1',
    });
    const res = makeRes(204);

    await runMiddleware(req, res, mw);

    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params[4]).toBe('192.168.1.1'); // IPv4-mapped prefix stripped
    expect(params[5]).toBe('test-agent/1.0'); // user_agent
  });

  it('logs error and does NOT rethrow when DB write fails (AC #7)', async () => {
    const query = jest.fn().mockRejectedValue(new Error('DB down'));
    const logger = mockLogger();
    const mw = createAuditMiddleware(mockPool(query), logger);
    const req = makeReq({ method: 'POST', originalUrl: '/api/auth/login' });
    const res = makeRes(200);

    // Should not throw
    await expect(runMiddleware(req, res, mw)).resolves.toBeUndefined();
    expect(logger.errors).toHaveLength(1);
    expect(logger.errors[0][0]).toBe('audit_log_write_failed');
    expect(logger.errors[0][1]?.error_message).toBe('DB down');
  });

  it('logs admin GET events unconditionally', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const mw = createAuditMiddleware(mockPool(query), mockLogger());
    const req = makeReq({ method: 'GET', originalUrl: '/api/admin/audit-logs' });
    const res = makeRes(200);

    await runMiddleware(req, res, mw);

    expect(query).toHaveBeenCalledTimes(1);
    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params[1]).toBe('admin');
    expect(params[3]).toBe('read');
  });

  it('logs GET /api/user/export as a compliance event (always-on)', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const mw = createAuditMiddleware(mockPool(query), mockLogger()); // logReads NOT set
    const req = makeReq({ method: 'GET', originalUrl: '/api/user/export' });
    const res = makeRes(200);

    await runMiddleware(req, res, mw);

    expect(query).toHaveBeenCalledTimes(1);
    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params[1]).toBe('user'); // entity_type
    expect(params[3]).toBe('read'); // action
  });

  it('logs DELETE /api/user/data as a mutation event', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const mw = createAuditMiddleware(mockPool(query), mockLogger());
    const req = makeReq({ method: 'DELETE', originalUrl: '/api/user/data' });
    const res = makeRes(204);

    await runMiddleware(req, res, mw);

    expect(query).toHaveBeenCalledTimes(1);
    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params[3]).toBe('delete');
  });
});
