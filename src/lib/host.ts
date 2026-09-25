/**
 * Optional integration with the shell the app runs in: the Roomy Mac app
 * (Tauri), or a host that exposes `window.claude.use` (e.g. when the app is
 * published as a claude.ai artifact). Everything here degrades to plain
 * browser behaviour when neither is present.
 */
import { isTauri } from '@tauri-apps/api/core'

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
  if (isTauri()) return saveInApp(filename, data)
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

/** The Mac app has no downloads, so it asks where to save with the native dialog. */
async function saveInApp(filename: string, data: Blob): Promise<'saved' | 'declined' | 'failed'> {
  try {
    const [{ save }, { writeFile }] = await Promise.all([import('@tauri-apps/plugin-dialog'), import('@tauri-apps/plugin-fs')])
    const ext = filename.split('.').pop() ?? ''
    // The dialog grants write access to just the file picked here.
    const path = await save({ defaultPath: filename, filters: [{ name: ext === 'png' ? 'PNG image' : 'Roomy plan', extensions: [ext] }] })
    if (!path) return 'declined'
    await writeFile(path, new Uint8Array(await data.arrayBuffer()))
    return 'saved'
  } catch (e) {
    console.error(e)
    return 'failed'
  }
}
