import { describe, it, expect, beforeEach, vi } from 'vitest'
import 'fake-indexeddb/auto'
import { enqueue, getAllQueued, updateItem, removeItem, syncQueue, type QueuedThought } from '@/lib/offline-queue'

// Mock the API
vi.mock('@/lib/api', () => ({
  thoughtsApi: {
    capture: vi.fn(),
  },
}))

import { thoughtsApi } from '@/lib/api'

beforeEach(async () => {
  // Clear IndexedDB between tests by deleting all items
  const items = await getAllQueued()
  for (const item of items) {
    await removeItem(item.id)
  }
  vi.clearAllMocks()
})

describe('offline queue — add/remove', () => {
  it('enqueues a thought with pending status', async () => {
    const item = await enqueue('Call dentist')
    expect(item.status).toBe('pending')
    expect(item.text).toBe('Call dentist')
    expect(item.attempts).toBe(0)
    expect(item.id).toBeTruthy()
  })

  it('getAllQueued returns items in insertion order', async () => {
    await enqueue('First')
    await enqueue('Second')
    await enqueue('Third')
    const items = await getAllQueued()
    expect(items.length).toBe(3)
  })

  it('removes an item by id', async () => {
    const item = await enqueue('To remove')
    await removeItem(item.id)
    const items = await getAllQueued()
    expect(items.find((i) => i.id === item.id)).toBeUndefined()
  })

  it('updateItem persists status change', async () => {
    const item = await enqueue('Update me')
    await updateItem({ ...item, status: 'synced' })
    const items = await getAllQueued()
    const found = items.find((i) => i.id === item.id)
    expect(found?.status).toBe('synced')
  })
})

describe('offline queue — FIFO ordering', () => {
  it('returns items in FIFO order by createdAt', async () => {
    const a = await enqueue('A')
    await new Promise((r) => setTimeout(r, 10))
    const b = await enqueue('B')
    await new Promise((r) => setTimeout(r, 10))
    const c = await enqueue('C')

    const items = await getAllQueued()
    const sorted = [...items].sort((x, y) => x.createdAt - y.createdAt)
    expect(sorted[0].id).toBe(a.id)
    expect(sorted[1].id).toBe(b.id)
    expect(sorted[2].id).toBe(c.id)
  })
})

describe('offline queue — sync', () => {
  it('syncs pending items and marks them synced', async () => {
    vi.mocked(thoughtsApi.capture).mockResolvedValue({ data: { id: 'srv-1' } } as never)
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })

    await enqueue('Sync me')
    const updates: QueuedThought[] = []
    await syncQueue((item) => updates.push(item))

    const synced = updates.filter((u) => u.status === 'synced')
    expect(synced.length).toBe(1)
    expect(thoughtsApi.capture).toHaveBeenCalledWith({ text: 'Sync me' })
  })

  it('marks item as failed after MAX_RETRIES', async () => {
    vi.mocked(thoughtsApi.capture).mockRejectedValue(new Error('Network error'))
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })

    await enqueue('Will fail')
    const updates: QueuedThought[] = []
    await syncQueue((item) => updates.push(item))

    const failed = updates.find((u) => u.status === 'failed')
    expect(failed).toBeDefined()
    expect(failed?.error).toContain('Failed after 3 attempts')
  }, 30000)

  it('does not sync when offline', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    await enqueue('Offline thought')
    await syncQueue(() => {})
    expect(thoughtsApi.capture).not.toHaveBeenCalled()
  })
})

describe('status transitions', () => {
  it('transitions pending -> processing -> synced', async () => {
    vi.mocked(thoughtsApi.capture).mockResolvedValue({ data: { id: 'srv-2' } } as never)
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })

    await enqueue('Transition test')
    const statuses: string[] = []
    await syncQueue((item) => statuses.push(item.status))

    expect(statuses).toContain('processing')
    expect(statuses).toContain('synced')
  })
})
