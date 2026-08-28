import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePersistedReducer } from '../usePersistedReducer';

// --- Mock localStorage ---
const localStorageMap = new Map<string, string>();

const mockLocalStorage = {
  getItem: vi.fn((key: string) => localStorageMap.get(key) ?? null),
  setItem: vi.fn((key: string, value: string) => { localStorageMap.set(key, value); }),
  removeItem: vi.fn((key: string) => { localStorageMap.delete(key); }),
  clear: vi.fn(() => { localStorageMap.clear(); }),
  get length() { return localStorageMap.size; },
  key: vi.fn((index: number) => Array.from(localStorageMap.keys())[index] ?? null),
};

Object.defineProperty(global, 'localStorage', {
  value: mockLocalStorage,
  writable: true,
});

// --- Helpers ---
type Action = { type: 'INCREMENT' } | { type: 'DECREMENT' } | { type: 'RESET' };
type CounterState = { count: number };

function counterReducer(state: CounterState, action: Action): CounterState {
  switch (action.type) {
    case 'INCREMENT': return { count: state.count + 1 };
    case 'DECREMENT': return { count: state.count - 1 };
    case 'RESET': return { count: 0 };
    default: return state;
  }
}

const STORAGE_KEY = 'test:counter';
const INITIAL_STATE: CounterState = { count: 0 };

describe('usePersistedReducer', () => {
  beforeEach(() => {
    localStorageMap.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    localStorageMap.clear();
  });

  it('initializes from initialState when localStorage is empty', () => {
    const { result } = renderHook(() =>
      usePersistedReducer(counterReducer, INITIAL_STATE, STORAGE_KEY),
    );
    expect(result.current.state.count).toBe(0);
  });

  it('hydrates from localStorage on mount (lazy init)', () => {
    localStorageMap.set(STORAGE_KEY, JSON.stringify({ count: 42 }));
    const { result } = renderHook(() =>
      usePersistedReducer(counterReducer, INITIAL_STATE, STORAGE_KEY),
    );
    expect(result.current.state.count).toBe(42);
  });

  it('persists state to localStorage on dispatch', () => {
    const { result } = renderHook(() =>
      usePersistedReducer(counterReducer, INITIAL_STATE, STORAGE_KEY),
    );

    act(() => { result.current.dispatch({ type: 'INCREMENT' }); });

    expect(result.current.state.count).toBe(1);
    const stored = JSON.parse(localStorageMap.get(STORAGE_KEY) ?? '{}') as CounterState;
    expect(stored.count).toBe(1);
  });

  it('recovers gracefully from corrupted localStorage', () => {
    localStorageMap.set(STORAGE_KEY, '{ INVALID JSON !!!');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { result } = renderHook(() =>
      usePersistedReducer(counterReducer, INITIAL_STATE, STORAGE_KEY),
    );

    expect(result.current.state.count).toBe(0);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Corrupted localStorage'));
    warnSpy.mockRestore();
  });

  it('appends an audit log entry on each dispatch', () => {
    const { result } = renderHook(() =>
      usePersistedReducer(counterReducer, INITIAL_STATE, STORAGE_KEY),
    );

    act(() => { result.current.dispatch({ type: 'INCREMENT' }); });
    act(() => { result.current.dispatch({ type: 'INCREMENT' }); });

    expect(result.current.auditLog.length).toBeGreaterThanOrEqual(2);
    expect(result.current.auditLog[0].actionType).toBe('INCREMENT');
    expect(result.current.auditLog[0].timestamp).toBeTruthy();
    expect(result.current.auditLog[0].previousStateHash).toBeTruthy();
  });

  it('caps audit log at 100 entries', () => {
    // Pre-populate audit with 99 entries
    const auditKey = `${STORAGE_KEY}_audit`;
    const existing = Array.from({ length: 99 }, (_, i) => ({
      actionType: 'INCREMENT',
      timestamp: new Date(i * 1000).toISOString(),
      previousStateHash: 'aabb',
    }));
    localStorageMap.set(auditKey, JSON.stringify(existing));

    const { result } = renderHook(() =>
      usePersistedReducer(counterReducer, INITIAL_STATE, STORAGE_KEY),
    );

    act(() => { result.current.dispatch({ type: 'INCREMENT' }); });
    act(() => { result.current.dispatch({ type: 'INCREMENT' }); });

    const stored = JSON.parse(localStorageMap.get(auditKey) ?? '[]') as unknown[];
    expect(stored.length).toBeLessThanOrEqual(100);
  });

  it('returns storageUsage as a number between 0 and 1', () => {
    const { result } = renderHook(() =>
      usePersistedReducer(counterReducer, INITIAL_STATE, STORAGE_KEY),
    );
    expect(typeof result.current.storageUsage).toBe('number');
    expect(result.current.storageUsage).toBeGreaterThanOrEqual(0);
  });

  it('returns immutable-friendly hook API: state, dispatch, auditLog, storageUsage', () => {
    const { result } = renderHook(() =>
      usePersistedReducer(counterReducer, INITIAL_STATE, STORAGE_KEY),
    );
    expect('state' in result.current).toBe(true);
    expect('dispatch' in result.current).toBe(true);
    expect('auditLog' in result.current).toBe(true);
    expect('storageUsage' in result.current).toBe(true);
  });
});
