/**
 * DeletionService manages the GDPR right-to-erasure lifecycle (WO-036).
 *
 * State machine:
 *   ACTIVE  --(requestDeletion)-->  PENDING_DELETION  --(cancelDeletion)-->  ACTIVE
 *   PENDING_DELETION  --(nightly job, after 30 days)-->  DELETED (hard delete)
 *
 * Business rules:
 * - Grace period is exactly 30 days (AC-6, constraint: not configurable per user).
 * - During the grace period the account is deactivated (is_active = false) so
 *   the user cannot log in, but all data is preserved (AC-6).
 * - Audit log rows for the deletion request are retained for 2 years even after
 *   user data is wiped, to satisfy compliance documentation requirements (constraint).
 * - The audit_log table has INSERT-only rules (no UPDATE/DELETE), so deletion
 *   log rows naturally survive the CASCADE DELETE on user data.
 */
import { Pool } from "pg";

export const GRACE_PERIOD_DAYS = 30;

// --------------------------------------------------------------------------
// Error types
// --------------------------------------------------------------------------

export class DeletionAlreadyRequestedError extends Error {
  constructor() {
    super("A deletion request is already pending for this account");
    this.name = "DeletionAlreadyRequestedError";
  }
}

export class NoDeletionPendingError extends Error {
  constructor() {
    super("No deletion request is pending for this account");
    this.name = "NoDeletionPendingError";
  }
}

export class UserNotFoundError extends Error {
  constructor() {
    super("User not found");
    this.name = "UserNotFoundError";
  }
}

// --------------------------------------------------------------------------
// Types
// --------------------------------------------------------------------------

export interface DeletionStatus {
  deletionRequested: boolean;
  deletionRequestedAt: Date | null;
  deletionScheduledAt: Date | null;
  isActive: boolean;
}

export interface DeletionService {
  requestDeletion(userId: string, ipAddress?: string): Promise<DeletionStatus>;
  cancelDeletion(userId: string, ipAddress?: string): Promise<void>;
  getDeletionStatus(userId: string): Promise<DeletionStatus>;
}

export interface DeletionServiceDeps {
  db: Pool;
}

// --------------------------------------------------------------------------
// Factory
// --------------------------------------------------------------------------

export const createDeletionService = ({ db }: DeletionServiceDeps): DeletionService => {
  return {
    async requestDeletion(userId: string, ipAddress?: string): Promise<DeletionStatus> {
      // Check current state
      const userResult = await db.query(
        `SELECT id, deletion_requested_at, is_active
         FROM users
         WHERE id = $1 AND deleted_at IS NULL`,
        [userId]
      );

      if (!userResult.rows[0]) {
        throw new UserNotFoundError();
      }

      if (userResult.rows[0].deletion_requested_at !== null) {
        throw new DeletionAlreadyRequestedError();
      }

      // Transition to PENDING_DELETION:
      // - Deactivate account so the user cannot log in during grace period
      // - Set deletion timestamps
      const result = await db.query(
        `UPDATE users
         SET deletion_requested_at = NOW(),
             deletion_scheduled_at = NOW() + INTERVAL '${GRACE_PERIOD_DAYS} days',
             is_active = false,
             updated_at = NOW()
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING deletion_requested_at, deletion_scheduled_at, is_active`,
        [userId]
      );

      const row = result.rows[0];

      // Audit the deletion request (AC-8)
      await db.query(
        `INSERT INTO audit_log
           (user_id, entity_type, entity_id, action, new_value, ip_address, timestamp)
         VALUES ($1, 'user', $2::uuid, 'deletion_requested', $3, $4, NOW())`,
        [
          userId,
          userId,
          JSON.stringify({
            deletion_scheduled_at: row.deletion_scheduled_at,
            grace_period_days: GRACE_PERIOD_DAYS,
          }),
          ipAddress ?? null,
        ]
      );

      return {
        deletionRequested: true,
        deletionRequestedAt: row.deletion_requested_at,
        deletionScheduledAt: row.deletion_scheduled_at,
        isActive: row.is_active,
      };
    },

    async cancelDeletion(userId: string, ipAddress?: string): Promise<void> {
      const userResult = await db.query(
        `SELECT id, deletion_requested_at
         FROM users
         WHERE id = $1 AND deleted_at IS NULL`,
        [userId]
      );

      if (!userResult.rows[0]) {
        throw new UserNotFoundError();
      }

      if (userResult.rows[0].deletion_requested_at === null) {
        throw new NoDeletionPendingError();
      }

      // Transition back to ACTIVE: clear deletion columns, re-enable account
      await db.query(
        `UPDATE users
         SET deletion_requested_at = NULL,
             deletion_scheduled_at = NULL,
             is_active = true,
             updated_at = NOW()
         WHERE id = $1`,
        [userId]
      );

      // Audit the cancellation
      await db.query(
        `INSERT INTO audit_log
           (user_id, entity_type, entity_id, action, new_value, ip_address, timestamp)
         VALUES ($1, 'user', $2::uuid, 'deletion_cancelled', $3, $4, NOW())`,
        [
          userId,
          userId,
          JSON.stringify({ cancelled_at: new Date().toISOString() }),
          ipAddress ?? null,
        ]
      );
    },

    async getDeletionStatus(userId: string): Promise<DeletionStatus> {
      const result = await db.query(
        `SELECT deletion_requested_at, deletion_scheduled_at, is_active
         FROM users
         WHERE id = $1 AND deleted_at IS NULL`,
        [userId]
      );

      if (!result.rows[0]) {
        throw new UserNotFoundError();
      }

      const row = result.rows[0];
      return {
        deletionRequested: row.deletion_requested_at !== null,
        deletionRequestedAt: row.deletion_requested_at ?? null,
        deletionScheduledAt: row.deletion_scheduled_at ?? null,
        isActive: row.is_active,
      };
    },
  };
};
