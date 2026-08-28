import { getSyncChanges, pushSyncChanges } from '../sync.service';

const USER_ID = 'user-uuid-001';
const THOUGHT_ID = 'thought-uuid-001';
const OLD_TS = '2026-01-01T00:00:00.000Z';
const RECENT_TS = '2026-08-01T00:00:00.000Z';
const SINCE = new Date('2026-07-01T00:00:00.000Z');

describe('getSyncChanges', () => {
  it('returns thoughts and action_items modified after since', async () => {
    const thoughtRow = { id: THOUGHT_ID, raw_text: 'Hello', updated_at: RECENT_TS, type: 'thought' };
    const actionRow = { id: 'ai-001', task: 'Do it', updated_at: RECENT_TS, type: 'action_item' };

    const db = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [thoughtRow] })
        .mockResolvedValueOnce({ rows: [actionRow] }),
    };

    const changes = await getSyncChanges(db as never, USER_ID, SINCE);
    expect(changes).toHaveLength(2);
    expect(changes.find((c) => c.type === 'thought')).toBeDefined();
    expect(changes.find((c) => c.type === 'action_item')).toBeDefined();
  });

  it('returns empty array when nothing changed since', async () => {
    const db = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] }),
    };
    const changes = await getSyncChanges(db as never, USER_ID, SINCE);
    expect(changes).toHaveLength(0);
  });

  it('sorts results by updated_at ascending', async () => {
    const older = { id: 'a', raw_text: 'old', updated_at: '2026-07-02T00:00:00.000Z' };
    const newer = { id: 'b', raw_text: 'new', updated_at: '2026-08-01T00:00:00.000Z' };
    const db = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [newer, older] })
        .mockResolvedValueOnce({ rows: [] }),
    };
    const changes = await getSyncChanges(db as never, USER_ID, SINCE);
    expect(changes[0].id).toBe('a');
    expect(changes[1].id).toBe('b');
  });
});

describe('pushSyncChanges — last-write-wins', () => {
  const LOCAL_NEWER = '2026-09-01T00:00:00.000Z';
  const SERVER_NEWER_DATE = '2026-09-02T00:00:00.000Z';

  it('applies change when local timestamp is newer than server', async () => {
    const db = {
      query: jest.fn()
        // exists check
        .mockResolvedValueOnce({ rows: [{ id: THOUGHT_ID, updated_at: OLD_TS }] })
        // UPDATE RETURNING
        .mockResolvedValueOnce({ rows: [{ id: THOUGHT_ID, raw_text: 'Updated' }] }),
    };

    const result = await pushSyncChanges(db as never, USER_ID, [
      { id: THOUGHT_ID, type: 'thought', data: { raw_text: 'Updated' }, localTimestamp: LOCAL_NEWER },
    ]);

    expect(result.applied).toHaveLength(1);
    expect(result.conflicts).toHaveLength(0);
    expect(result.applied[0].id).toBe(THOUGHT_ID);
  });

  it('returns conflict when server version is newer than local', async () => {
    const serverRow = { id: THOUGHT_ID, raw_text: 'Server version', updated_at: SERVER_NEWER_DATE };
    const db = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [{ id: THOUGHT_ID, updated_at: SERVER_NEWER_DATE }] })
        .mockResolvedValueOnce({ rows: [serverRow] }),
    };

    const result = await pushSyncChanges(db as never, USER_ID, [
      {
        id: THOUGHT_ID,
        type: 'thought',
        data: { raw_text: 'Local version' },
        localTimestamp: OLD_TS,
      },
    ]);

    expect(result.conflicts).toHaveLength(1);
    expect(result.applied).toHaveLength(0);
    expect(result.conflicts[0].reason).toBe('server_newer');
    expect(result.conflicts[0].serverVersion).toMatchObject(serverRow);
  });

  it('handles non-existent record gracefully (no-op)', async () => {
    const db = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [] }) // not found
        .mockResolvedValueOnce({ rows: [] }), // SELECT *
    };

    const result = await pushSyncChanges(db as never, USER_ID, [
      { id: 'unknown-id', type: 'thought', data: {}, localTimestamp: LOCAL_NEWER },
    ]);

    expect(result.applied).toHaveLength(1);
    expect(result.conflicts).toHaveLength(0);
  });

  it('processes multiple changes in one call — mixed applied/conflicts', async () => {
    const changeA = { id: 'a', type: 'thought' as const, data: {}, localTimestamp: LOCAL_NEWER };
    const changeB = { id: 'b', type: 'thought' as const, data: {}, localTimestamp: OLD_TS };

    const db = {
      query: jest.fn()
        // change A: exists check → local newer → UPDATE
        .mockResolvedValueOnce({ rows: [{ id: 'a', updated_at: OLD_TS }] })
        .mockResolvedValueOnce({ rows: [{ id: 'a' }] })
        // change B: exists check → server newer → SELECT *
        .mockResolvedValueOnce({ rows: [{ id: 'b', updated_at: SERVER_NEWER_DATE }] })
        .mockResolvedValueOnce({ rows: [{ id: 'b', raw_text: 'server' }] }),
    };

    const result = await pushSyncChanges(db as never, USER_ID, [changeA, changeB]);
    expect(result.applied).toHaveLength(1);
    expect(result.conflicts).toHaveLength(1);
  });
});
