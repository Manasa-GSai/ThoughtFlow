import { archiveOldAuditLogs } from '../archive-audit-logs';
import { Logger } from '../../logger/logger';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mockLogger(): Logger & {
  infos: Array<[string, Record<string, unknown> | undefined]>;
  errors: Array<[string, Record<string, unknown> | undefined]>;
} {
  const infos: Array<[string, Record<string, unknown> | undefined]> = [];
  const errors: Array<[string, Record<string, unknown> | undefined]> = [];
  return {
    fatal: jest.fn(),
    error: (msg: string, meta?: Record<string, unknown>) => errors.push([msg, meta]),
    warn: jest.fn(),
    info: (msg: string, meta?: Record<string, unknown>) => infos.push([msg, meta]),
    debug: jest.fn(),
    trace: jest.fn(),
    infos,
    errors,
  };
}

function mockPool(queryImpl: jest.Mock) {
  return { query: queryImpl } as unknown as import('pg').Pool;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('archiveOldAuditLogs', () => {
  it('calls archive_old_audit_logs stored procedure with default retention', async () => {
    const query = jest.fn().mockResolvedValue({
      rows: [{ archive_old_audit_logs: 42 }],
    });
    const logger = mockLogger();
    const db = mockPool(query);

    const result = await archiveOldAuditLogs(db, logger);

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('archive_old_audit_logs');
    expect(params[0]).toBe('730 days'); // default 2-year retention
    expect(result.archivedCount).toBe(42);
  });

  it('respects a custom retentionDays parameter', async () => {
    const query = jest.fn().mockResolvedValue({
      rows: [{ archive_old_audit_logs: 5 }],
    });
    const db = mockPool(query);
    const logger = mockLogger();

    const result = await archiveOldAuditLogs(db, logger, 365);

    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params[0]).toBe('365 days');
    expect(result.archivedCount).toBe(5);
  });

  it('logs start and completion with archived count', async () => {
    const query = jest.fn().mockResolvedValue({
      rows: [{ archive_old_audit_logs: 10 }],
    });
    const logger = mockLogger();
    await archiveOldAuditLogs(mockPool(query), logger);

    expect(logger.infos[0][0]).toBe('audit_log_archive_started');
    expect(logger.infos[1][0]).toBe('audit_log_archive_completed');
    expect(logger.infos[1][1]?.archived_count).toBe(10);
  });

  it('returns durationMs as a non-negative number', async () => {
    const query = jest.fn().mockResolvedValue({
      rows: [{ archive_old_audit_logs: 0 }],
    });
    const result = await archiveOldAuditLogs(mockPool(query), mockLogger());
    expect(typeof result.durationMs).toBe('number');
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('returns archivedCount 0 when no rows are old enough', async () => {
    const query = jest.fn().mockResolvedValue({
      rows: [{ archive_old_audit_logs: 0 }],
    });
    const result = await archiveOldAuditLogs(mockPool(query), mockLogger());
    expect(result.archivedCount).toBe(0);
  });

  it('propagates DB errors so the caller can handle them', async () => {
    const query = jest.fn().mockRejectedValue(new Error('connection timeout'));
    await expect(archiveOldAuditLogs(mockPool(query), mockLogger())).rejects.toThrow(
      'connection timeout',
    );
  });
});
