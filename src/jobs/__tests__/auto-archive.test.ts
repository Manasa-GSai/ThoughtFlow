import {
  archiveFreeTierThoughts,
  unarchiveThoughtsForUser,
  getNextRunAt,
  startAutoArchiveJob,
  RETENTION_DAYS,
} from "../auto-archive";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const makePool = (rowCounts: number[]) => {
  let callIdx = 0;
  return {
    query: jest.fn().mockImplementation(() => {
      const count = rowCounts[callIdx] ?? 0;
      callIdx++;
      return Promise.resolve({ rowCount: count, rows: [] });
    }),
  } as any;
};

const makeLogger = () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
  child: jest.fn(),
} as any);

// ---------------------------------------------------------------------------
// archiveFreeTierThoughts
// ---------------------------------------------------------------------------

describe("archiveFreeTierThoughts", () => {
  it("archives thoughts in a single batch when fewer rows than batch size", async () => {
    const db = makePool([10]); // one batch returns 10 rows → done
    const result = await archiveFreeTierThoughts(db, 500);

    expect(db.query).toHaveBeenCalledTimes(1);
    expect(result.archivedCount).toBe(10);
    expect(result.executionTimeMs).toBeGreaterThanOrEqual(0);
  });

  it("loops until batch returns fewer rows than batch size (multi-batch)", async () => {
    // batch size 3: first two batches full, third empty
    const db = makePool([3, 3, 2]);
    const result = await archiveFreeTierThoughts(db, 3);

    expect(db.query).toHaveBeenCalledTimes(3);
    expect(result.archivedCount).toBe(8);
  });

  it("is idempotent — second run finds nothing to archive", async () => {
    const db = makePool([5, 0]); // first run archives 5, second finds 0
    await archiveFreeTierThoughts(db, 500);
    const second = await archiveFreeTierThoughts(db, 500);

    expect(second.archivedCount).toBe(0);
  });

  it("SQL filters on free tier and 90-day threshold", async () => {
    const db = makePool([0]);
    await archiveFreeTierThoughts(db, 500);

    const sql: string = db.query.mock.calls[0][0];
    expect(sql).toContain("tier = 'free'");
    expect(sql).toContain(`INTERVAL '${RETENTION_DAYS} days'`);
    expect(sql).toContain("status != 'archived'");
    expect(sql).toContain("deleted_at IS NULL");
  });

  it("SQL does NOT match pro or enterprise users", async () => {
    const db = makePool([0]);
    await archiveFreeTierThoughts(db, 500);

    const sql: string = db.query.mock.calls[0][0];
    // Only 'free' is in the tier filter — not 'pro' or 'enterprise'
    expect(sql).not.toContain("tier = 'pro'");
    expect(sql).not.toContain("tier = 'enterprise'");
  });

  it("returns 0 archived when there are no eligible thoughts", async () => {
    const db = makePool([0]);
    const result = await archiveFreeTierThoughts(db);
    expect(result.archivedCount).toBe(0);
  });

  it("propagates database errors", async () => {
    const db = {
      query: jest.fn().mockRejectedValue(new Error("DB connection lost")),
    } as any;

    await expect(archiveFreeTierThoughts(db)).rejects.toThrow("DB connection lost");
  });
});

// ---------------------------------------------------------------------------
// unarchiveThoughtsForUser
// ---------------------------------------------------------------------------

describe("unarchiveThoughtsForUser", () => {
  it("restores archived thoughts to transcribed status for the given user", async () => {
    const db = makePool([3]);
    const count = await unarchiveThoughtsForUser(db, "user-abc");

    expect(count).toBe(3);
    const sql: string = db.query.mock.calls[0][0];
    expect(sql).toContain("status = 'transcribed'");
    expect(sql).toContain("status = 'archived'");
    const params = db.query.mock.calls[0][1];
    expect(params).toContain("user-abc");
  });

  it("returns 0 when no archived thoughts exist for the user", async () => {
    const db = makePool([0]);
    const count = await unarchiveThoughtsForUser(db, "user-xyz");
    expect(count).toBe(0);
  });

  it("only affects thoughts with status=archived (not deleted_at)", async () => {
    const db = makePool([0]);
    await unarchiveThoughtsForUser(db, "user-1");

    const sql: string = db.query.mock.calls[0][0];
    expect(sql).toContain("deleted_at IS NULL");
  });

  it("propagates database errors", async () => {
    const db = {
      query: jest.fn().mockRejectedValue(new Error("timeout")),
    } as any;

    await expect(unarchiveThoughtsForUser(db, "user-1")).rejects.toThrow("timeout");
  });
});

// ---------------------------------------------------------------------------
// getNextRunAt (scheduling math)
// ---------------------------------------------------------------------------

describe("getNextRunAt", () => {
  it("returns 2:00 AM UTC today when current time is before 2 AM", () => {
    const now = new Date("2026-08-28T01:30:00.000Z");
    const next = getNextRunAt(now);
    expect(next.toISOString()).toBe("2026-08-28T02:00:00.000Z");
  });

  it("returns 2:00 AM UTC tomorrow when current time is exactly 2 AM", () => {
    const now = new Date("2026-08-28T02:00:00.000Z");
    const next = getNextRunAt(now);
    expect(next.toISOString()).toBe("2026-08-29T02:00:00.000Z");
  });

  it("returns 2:00 AM UTC tomorrow when current time is after 2 AM", () => {
    const now = new Date("2026-08-28T14:00:00.000Z");
    const next = getNextRunAt(now);
    expect(next.toISOString()).toBe("2026-08-29T02:00:00.000Z");
  });

  it("delay is always positive", () => {
    const now = new Date();
    const next = getNextRunAt(now);
    expect(next.getTime()).toBeGreaterThan(now.getTime());
  });
});

// ---------------------------------------------------------------------------
// startAutoArchiveJob (scheduling wiring)
// ---------------------------------------------------------------------------

describe("startAutoArchiveJob", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("returns a timeout handle that can be cleared", () => {
    const db = makePool([]);
    const logger = makeLogger();
    const handle = startAutoArchiveJob(db, logger);

    expect(handle).toBeDefined();
    clearTimeout(handle);
  });

  it("logs the scheduled next_run_utc on startup", () => {
    const db = makePool([]);
    const logger = makeLogger();
    const handle = startAutoArchiveJob(db, logger);

    expect(logger.info).toHaveBeenCalledWith(
      "auto_archive_scheduled",
      expect.objectContaining({ next_run_utc: expect.any(String) })
    );
    clearTimeout(handle);
  });

  it("runs the archive function when the timer fires", async () => {
    const db = makePool([5]);
    const logger = makeLogger();
    const handle = startAutoArchiveJob(db, logger);

    // runOnlyPendingTimers fires the first scheduled timer only, preventing
    // the recursive scheduleNext() call from creating an infinite loop.
    await jest.runOnlyPendingTimersAsync();

    expect(logger.info).toHaveBeenCalledWith(
      "auto_archive_started"
    );
    expect(logger.info).toHaveBeenCalledWith(
      "auto_archive_completed",
      expect.objectContaining({ archived_count: 5 })
    );
    clearTimeout(handle);
  });

  it("logs errors without crashing when the archive query fails", async () => {
    const db = {
      query: jest.fn().mockRejectedValue(new Error("deadlock")),
    } as any;
    const logger = makeLogger();
    const handle = startAutoArchiveJob(db, logger);

    await jest.runOnlyPendingTimersAsync();

    expect(logger.error).toHaveBeenCalledWith(
      "auto_archive_failed",
      expect.objectContaining({ error_message: "deadlock" })
    );
    clearTimeout(handle);
  });
});

// ---------------------------------------------------------------------------
// Integration-style test: full archive+unarchive lifecycle
// ---------------------------------------------------------------------------

describe("archive lifecycle integration", () => {
  it("archives free-tier old thoughts and unarchives on upgrade", async () => {
    // Simulate: archive run archives 4 thoughts for a free-tier user,
    // then user upgrades and all 4 are unarchived.
    const archivePool = makePool([4]); // archive batch: 4 thoughts
    const unarchivePool = makePool([4]); // unarchive: 4 thoughts

    const archiveResult = await archiveFreeTierThoughts(archivePool, 500);
    expect(archiveResult.archivedCount).toBe(4);

    const unarchiveCount = await unarchiveThoughtsForUser(unarchivePool, "user-free-1");
    expect(unarchiveCount).toBe(4);
  });

  it("does not archive thoughts for pro-tier users (SQL tier filter)", async () => {
    // The actual filtering is done in SQL; we verify the query contains the right tier check
    const db = makePool([0]);
    await archiveFreeTierThoughts(db, 500);

    const sql: string = db.query.mock.calls[0][0];
    // The tier condition must be an equality check against 'free', not 'pro' or 'enterprise'
    expect(sql).toContain("u.tier = 'free'");
    expect(sql).not.toMatch(/u\.tier\s*=\s*'pro'/);
    expect(sql).not.toMatch(/u\.tier\s*=\s*'enterprise'/);
  });

  it("running archive twice is idempotent", async () => {
    const firstPool = makePool([3]);
    const secondPool = makePool([0]); // already archived — nothing to do

    const first = await archiveFreeTierThoughts(firstPool, 500);
    const second = await archiveFreeTierThoughts(secondPool, 500);

    expect(first.archivedCount).toBe(3);
    expect(second.archivedCount).toBe(0);
  });
});
