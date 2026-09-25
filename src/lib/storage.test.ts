import { describe, expect, it } from 'vitest'
import { sampleProject } from '../store/sample'

// A localStorage that refuses writes past a size, like WebKit's 5 MB limit.
function fullAfter(limit: number) {
  const data = new Map<string, string>()
  const used = () => [...data].reduce((n, [k, v]) => n + k.length + v.length, 0)
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (used() - (data.get(k)?.length ?? 0) + v.length > limit) throw new DOMException('full', 'QuotaExceededError')
      data.set(k, v)
    },
    removeItem: (k: string) => void data.delete(k),
  }
}

describe('storage when localStorage is full', () => {
  it('reads back the newest save, not the older copy localStorage kept', async () => {
    Object.assign(globalThis, { localStorage: fullAfter(30_000) })
    const { savePlan, loadPlan } = await import('./storage')
    savePlan('p1', { ...sampleProject(), name: 'First' })
    // Too big for what's left, so this write lands in memory only.
    savePlan('p1', { ...sampleProject(), name: 'Second', floors: [...sampleProject().floors, ...sampleProject().floors] })
    expect(loadPlan('p1')?.name).toBe('Second')
    delete (globalThis as { localStorage?: unknown }).localStorage
  })
})
