/**
 * Unit tests for the process-deletions scheduled job (WO-036).
 *
 * Tests cover:
 * - Happy path: accounts past grace period are hard-deleted
 * - Empty batch: no deletions when no accounts are due
 * - Error isolation: one failure does not block others
 * - Audit log entry is written before hard delete
 * - Correct SQL (DELETE vs soft delete)
 */
import { processExpiredDeletions } from "../process-deletions";

// ---------------------------------------------------------------------------
// Pool mock factory
// ---------------------------------------------------------------------------

interface MockClient {
  query: jest.Mock;
  release: jest.Mock;
}

function makeMockPool(
  pendingUsers: Array<{ id: string; email: string }>,
  clientQueryImpl?: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
) {
  const defaultClientQuery = async (sql: string) => {
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
      return { rows: [] };
    }
    return { rows: [] };
  };

  const mockClient: MockClient = {
    query: jest.fn().mockImplementation(clientQueryImpl ?? defaultClientQuery),
    release: jest.fn(),
  };

  return {
    query: jest.fn().mockResolvedValue({ rows: pendingUsers }),
    connect: jest.fn().mockResolvedValue(mockClient),
    _mockClient: mockClient,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("processExpiredDeletions", () => {
  const NOW = new Date("2026-08-01T02:00:00Z");

  it("returns zero processedCount when no accounts are due", async () => {
    const pool = makeMockPool([]) as any;
    const result = await processExpiredDeletions(pool, NOW);

    expect(result.processedCount).toBe(0);
    expect(result.errors).toHaveLength(0);
  });

  it("hard-deletes each pending account", async () => {
    const users = [
      { id: "user-a", email: "a@example.com" },
      { id: "user-b", email: "b@example.com" },
    ];
    const pool = makeMockPool(users) as any;
    const result = await processExpiredDeletions(pool, NOW);

    expect(result.processedCount).toBe(2);
    expect(result.errors).toHaveLength(0);

    // connect() should be called once per user
    expect(pool.connect).toHaveBeenCalledTimes(2);
  });

  it("uses DELETE (not soft delete) for irreversible removal", async () => {
    const users = [{ id: "user-1", email: "x@example.com" }];
    const pool = makeMockPool(users) as any;
    await processExpiredDeletions(pool, NOW);

    const client: MockClient = pool._mockClient;
    const sqls: string[] = client.query.mock.calls.map((args: any[]) => args[0] as string);
    const deleteCall = sqls.find((s) => s.trim().startsWith("DELETE FROM users"));
    expect(deleteCall).toBeDefined();

    // Must NOT use soft delete
    const noSoftDelete = sqls.every((s) => !s.includes("deleted_at = NOW()"));
    expect(noSoftDelete).toBe(true);
  });

  it("writes an audit log entry before hard-deleting", async () => {
    const users = [{ id: "user-1", email: "x@example.com" }];
    const pool = makeMockPool(users) as any;
    await processExpiredDeletions(pool, NOW);

    const client: MockClient = pool._mockClient;
    const sqls: string[] = client.query.mock.calls.map((args: any[]) => args[0] as string);

    const auditIdx = sqls.findIndex((s) => s.includes("audit_log") && s.includes("hard_deleted"));
    const deleteIdx = sqls.findIndex((s) => s.trim().startsWith("DELETE FROM users"));

    expect(auditIdx).toBeGreaterThan(-1);
    expect(deleteIdx).toBeGreaterThan(-1);
    // Audit INSERT must come before DELETE
    expect(auditIdx).toBeLessThan(deleteIdx);
  });

  it("wraps each deletion in a transaction (BEGIN/COMMIT)", async () => {
    const users = [{ id: "user-1", email: "x@example.com" }];
    const pool = makeMockPool(users) as any;
    await processExpiredDeletions(pool, NOW);

    const client: MockClient = pool._mockClient;
    const sqls: string[] = client.query.mock.calls.map((args: any[]) => args[0] as string);

    expect(sqls).toContain("BEGIN");
    expect(sqls).toContain("COMMIT");
  });

  it("rolls back and records error without stopping the batch on failure", async () => {
    const users = [
      { id: "user-fail", email: "fail@example.com" },
      { id: "user-ok", email: "ok@example.com" },
    ];

    let connectCallCount = 0;
    const failClient: MockClient = {
      query: jest.fn().mockImplementation(async (sql: string) => {
        if (sql === "BEGIN") return { rows: [] };
        // Blow up on the audit INSERT
        if (sql.includes("audit_log")) throw new Error("DB error");
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    const okClient: MockClient = {
      query: jest.fn().mockResolvedValue({ rows: [] }),
      release: jest.fn(),
    };

    const pool = {
      query: jest.fn().mockResolvedValue({ rows: users }),
      connect: jest.fn().mockImplementation(() => {
        connectCallCount++;
        return connectCallCount === 1 ? failClient : okClient;
      }),
    } as any;

    const result = await processExpiredDeletions(pool, NOW);

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].userId).toBe("user-fail");
    expect(result.processedCount).toBe(1);

    // ROLLBACK was called for the failed client
    const rollbackCall = failClient.query.mock.calls.find(
      (args: any[]) => args[0] === "ROLLBACK"
    );
    expect(rollbackCall).toBeDefined();
  });

  it("queries users WHERE deletion_scheduled_at <= NOW", async () => {
    const pool = makeMockPool([]) as any;
    await processExpiredDeletions(pool, NOW);

    const sql: string = pool.query.mock.calls[0][0];
    expect(sql).toContain("deletion_scheduled_at");
    expect(sql).toContain("<=");
  });

  it("releases the client after each user (success or failure)", async () => {
    const users = [{ id: "user-1", email: "x@example.com" }];
    const pool = makeMockPool(users) as any;
    await processExpiredDeletions(pool, NOW);

    expect(pool._mockClient.release).toHaveBeenCalledTimes(1);
  });
});
