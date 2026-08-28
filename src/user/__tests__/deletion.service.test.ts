import {
  createDeletionService,
  DeletionAlreadyRequestedError,
  NoDeletionPendingError,
  UserNotFoundError,
  GRACE_PERIOD_DAYS,
} from "../deletion.service";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ACTIVE_USER = {
  id: "user-1",
  deletion_requested_at: null,
  is_active: true,
};

const PENDING_USER = {
  id: "user-1",
  deletion_requested_at: new Date("2026-07-01T00:00:00Z"),
  is_active: false,
};

function makeDb(userRow: object | null, updateRow?: object) {
  let callCount = 0;
  return {
    query: jest.fn().mockImplementation(() => {
      callCount++;
      // SELECT (call 1) → userRow
      if (callCount === 1) return Promise.resolve({ rows: userRow ? [userRow] : [] });
      // UPDATE (call 2) → updateRow
      if (callCount === 2) return Promise.resolve({ rows: updateRow ? [updateRow] : [] });
      // audit INSERT (call 3+) → empty
      return Promise.resolve({ rows: [] });
    }),
  };
}

// ---------------------------------------------------------------------------
// requestDeletion
// ---------------------------------------------------------------------------
describe("requestDeletion", () => {
  it("transitions an active account to PENDING_DELETION", async () => {
    const updatedRow = {
      deletion_requested_at: new Date(),
      deletion_scheduled_at: new Date(Date.now() + 30 * 86400_000),
      is_active: false,
    };
    const db = makeDb(ACTIVE_USER, updatedRow) as any;
    const service = createDeletionService({ db });

    const status = await service.requestDeletion("user-1", "1.2.3.4");

    expect(status.deletionRequested).toBe(true);
    expect(status.isActive).toBe(false);
    expect(status.deletionScheduledAt).toBeInstanceOf(Date);
  });

  it("throws DeletionAlreadyRequestedError if deletion is already pending", async () => {
    const db = makeDb(PENDING_USER) as any;
    const service = createDeletionService({ db });

    await expect(service.requestDeletion("user-1")).rejects.toThrow(
      DeletionAlreadyRequestedError
    );
  });

  it("throws UserNotFoundError for unknown users", async () => {
    const db = makeDb(null) as any;
    const service = createDeletionService({ db });

    await expect(service.requestDeletion("no-such-user")).rejects.toThrow(
      UserNotFoundError
    );
  });

  it("writes a deletion_requested audit entry", async () => {
    const updatedRow = {
      deletion_requested_at: new Date(),
      deletion_scheduled_at: new Date(),
      is_active: false,
    };
    const db = makeDb(ACTIVE_USER, updatedRow) as any;
    const service = createDeletionService({ db });
    await service.requestDeletion("user-1", "9.9.9.9");

    const auditCall = db.query.mock.calls.find(
      (args: any[]) =>
        typeof args[0] === "string" && args[0].includes("deletion_requested")
    );
    expect(auditCall).toBeDefined();
    // ip_address should be passed
    expect(auditCall[1]).toContain("9.9.9.9");
  });

  it("uses the correct grace period constant", () => {
    expect(GRACE_PERIOD_DAYS).toBe(30);
  });
});

// ---------------------------------------------------------------------------
// cancelDeletion
// ---------------------------------------------------------------------------
describe("cancelDeletion", () => {
  it("reactivates the account and clears deletion columns", async () => {
    const db = makeDb(PENDING_USER) as any;
    const service = createDeletionService({ db });

    await service.cancelDeletion("user-1");

    const updateCall = db.query.mock.calls[1];
    expect(updateCall[0]).toMatch(/is_active\s*=\s*true/i);
    expect(updateCall[0]).toMatch(/deletion_requested_at\s*=\s*NULL/i);
    expect(updateCall[0]).toMatch(/deletion_scheduled_at\s*=\s*NULL/i);
  });

  it("throws NoDeletionPendingError when no deletion is pending", async () => {
    const db = makeDb(ACTIVE_USER) as any;
    const service = createDeletionService({ db });

    await expect(service.cancelDeletion("user-1")).rejects.toThrow(
      NoDeletionPendingError
    );
  });

  it("throws UserNotFoundError for unknown users", async () => {
    const db = makeDb(null) as any;
    const service = createDeletionService({ db });

    await expect(service.cancelDeletion("no-such-user")).rejects.toThrow(
      UserNotFoundError
    );
  });

  it("writes a deletion_cancelled audit entry", async () => {
    const db = makeDb(PENDING_USER) as any;
    const service = createDeletionService({ db });
    await service.cancelDeletion("user-1");

    const auditCall = db.query.mock.calls.find(
      (args: any[]) =>
        typeof args[0] === "string" && args[0].includes("deletion_cancelled")
    );
    expect(auditCall).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// getDeletionStatus
// ---------------------------------------------------------------------------
describe("getDeletionStatus", () => {
  it("returns deletionRequested=false for an active account", async () => {
    const db = makeDb(ACTIVE_USER) as any;
    const service = createDeletionService({ db });

    const status = await service.getDeletionStatus("user-1");

    expect(status.deletionRequested).toBe(false);
    expect(status.isActive).toBe(true);
    expect(status.deletionRequestedAt).toBeNull();
  });

  it("returns deletionRequested=true for a pending account", async () => {
    const db = makeDb(PENDING_USER) as any;
    const service = createDeletionService({ db });

    const status = await service.getDeletionStatus("user-1");

    expect(status.deletionRequested).toBe(true);
    expect(status.isActive).toBe(false);
    expect(status.deletionRequestedAt).toEqual(PENDING_USER.deletion_requested_at);
  });

  it("throws UserNotFoundError for unknown users", async () => {
    const db = makeDb(null) as any;
    const service = createDeletionService({ db });

    await expect(service.getDeletionStatus("ghost")).rejects.toThrow(
      UserNotFoundError
    );
  });
});
