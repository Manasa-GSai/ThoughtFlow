import { useReducer, useEffect, useCallback } from 'react';
import { estimateLocalStorageUsage, STORAGE_WARN_THRESHOLD_BYTES } from '../lib/storage-utils';

export interface AuditEntry {
  actionType: string;
  timestamp: string;
  previousStateHash: string;
}

const AUDIT_CAP = 100;

/** Cheap hash of a state snapshot for audit trail entry integrity. */
function hashState(state: unknown): string {
  const json = JSON.stringify(state);
  let h = 0;
  for (let i = 0; i < json.length; i++) {
    h = (Math.imul(31, h) + json.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function readFromStorage<S>(key: string, fallback: S): S {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as S;
  } catch {
    console.warn(`[usePersistedReducer] Corrupted localStorage at key "${key}" — using initial state`);
    return fallback;
  }
}

function writeToStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    console.warn(`[usePersistedReducer] Failed to persist key "${key}" — localStorage may be full`);
  }
}

function appendAudit(auditKey: string, entry: AuditEntry): AuditEntry[] {
  const existing = readFromStorage<AuditEntry[]>(auditKey, []);
  const next = [...existing, entry];
  const capped = next.length > AUDIT_CAP ? next.slice(next.length - AUDIT_CAP) : next;
  writeToStorage(auditKey, capped);
  return capped;
}

export interface PersistedReducerResult<S, A> {
  state: S;
  dispatch: (action: A) => void;
  auditLog: AuditEntry[];
  storageUsage: number;
}

/**
 * Generic hook wrapping useReducer with:
 *  - localStorage hydration on mount (lazy init, single read)
 *  - Automatic state persistence on every dispatch
 *  - Immutable audit trail capped at 100 entries
 *  - Storage usage monitoring with a warning at 80% of 5 MB
 *
 * @param reducer   Pure reducer function (must return new objects, never mutate)
 * @param initialState  Fallback used when localStorage is empty or corrupted
 * @param storageKey    Namespaced localStorage key for this reducer's state
 */
export function usePersistedReducer<S, A extends { type: string }>(
  reducer: (state: S, action: A) => S,
  initialState: S,
  storageKey: string,
): PersistedReducerResult<S, A> {
  const auditKey = `${storageKey}_audit`;

  // Lazy initializer — reads localStorage exactly once on mount
  const [state, baseDispatch] = useReducer(reducer, undefined, () =>
    readFromStorage<S>(storageKey, initialState),
  );

  // Persist state whenever it changes
  useEffect(() => {
    writeToStorage(storageKey, state);

    const usageBytes = estimateLocalStorageUsage();
    if (usageBytes > STORAGE_WARN_THRESHOLD_BYTES) {
      console.warn(
        `[usePersistedReducer] localStorage at ${((usageBytes / (5 * 1024 * 1024)) * 100).toFixed(1)}% capacity`,
      );
    }
  }, [storageKey, state]);

  const dispatch = useCallback(
    (action: A) => {
      const previousStateHash = hashState(state);
      appendAudit(auditKey, {
        actionType: action.type,
        timestamp: new Date().toISOString(),
        previousStateHash,
      });
      baseDispatch(action);
    },
    [auditKey, state, baseDispatch],
  );

  const auditLog = readFromStorage<AuditEntry[]>(auditKey, []);
  const storageUsage = estimateLocalStorageUsage() / (5 * 1024 * 1024);

  return { state, dispatch, auditLog, storageUsage };
}
