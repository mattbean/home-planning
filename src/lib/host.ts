/**
 * Optional integration with a hosting shell that exposes `window.claude.use`
 * (e.g. when the app is published as a claude.ai artifact). Everything here
 * degrades to plain browser behaviour when no host is present.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Host = { use(name: string): Promise<any> }

export function host(): Host | null {
  const c = typeof window !== 'undefined' ? (window as any).claude : null
  return c && typeof c.use === 'function' ? (c as Host) : null
}

async function use(name: string): Promise<any> {
  const h = host()
  if (!h) return null
  try {
    return await h.use(name)
  } catch {
    return null
  }
}

/** Offers a file to the viewer. Resolves false only when saving failed outright. */
export async function saveFile(filename: string, data: Blob): Promise<'saved' | 'declined' | 'failed'> {
  const downloads = await use('downloads')
  if (downloads) {
    try {
      await downloads.save({ filename, data })
      return 'saved'
    } catch (e: any) {
      return e?.code === 'declined' ? 'declined' : 'failed'
    }
  }
  try {
    const url = URL.createObjectURL(data)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    return 'saved'
  } catch {
    return 'failed'
  }
}
