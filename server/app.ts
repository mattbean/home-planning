import { Hono, type MiddlewareHandler } from 'hono'
import { compress } from 'hono/compress'
import { secureHeaders } from 'hono/secure-headers'
import { serveStatic } from '@hono/node-server/serve-static'
import type { Bucket } from './bucket.ts'

/**
 * latest.json in the bucket, written by scripts/release.ts. The Mac app's
 * updater reads version, notes, pub_date and platforms; the website reads
 * downloads.
 */
export interface Manifest {
  version: string
  notes?: string
  pub_date: string
  platforms: Record<string, { url: string; signature: string }>
  downloads: { mac: string }
}

// Version folders and file names, with no ".." that could reach other keys.
const SAFE_NAME = /^(?!.*\.\.)[A-Za-z0-9._-]{1,128}$/

interface Options {
  /** Null when the RELEASES_* variables aren't set (e.g. local development). */
  bucket: Bucket | null
  /** The built site (dist/). */
  staticDir: string
}

export function createApp({ bucket, staticDir }: Options) {
  const app = new Hono()
  app.use('*', secureHeaders())
  app.use('*', compress())

  app.get('/health', (c) => c.text('ok'))

  // ── Mac app downloads and updates ────────────────────────────────────────
  // Files stay private in the bucket; these routes hand out short-lived links.
  app.get('/updates/latest.json', async (c) => {
    if (!bucket) return c.json({ error: 'downloads_not_set_up' }, 503)
    const manifest = await bucket.read('latest.json')
    if (!manifest) return c.json({ error: 'no_release_yet' }, 404)
    // Revalidated every time, so a new release reaches apps at once.
    return c.body(manifest, 200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' })
  })

  app.get('/updates/releases/:version/:file', async (c) => {
    const { version, file } = c.req.param()
    if (!SAFE_NAME.test(version) || !SAFE_NAME.test(file)) return c.json({ error: 'bad_name' }, 400)
    if (!bucket) return c.json({ error: 'downloads_not_set_up' }, 503)
    return redirect(c, await bucket.signedUrl(`releases/${version}/${file}`))
  })

  app.get('/download/mac', async (c) => {
    const text = bucket && (await bucket.read('latest.json'))
    if (!text) return c.text('Roomy for Mac isn’t available to download yet.', 404)
    const key = (JSON.parse(text) as Manifest).downloads.mac
    return redirect(c, await bucket.signedUrl(key, { filename: key.split('/').pop() }))
  })

  app.get('/download', cacheFor('no-cache'), serveStatic({ root: staticDir, path: 'download.html' }))

  // ── The home page and the web app ────────────────────────────────────────
  // Pages are revalidated so a new deploy shows on reload.
  app.get('/', cacheFor('no-cache'), serveStatic({ root: staticDir, path: 'home.html' }))
  app.get('/app', cacheFor('no-cache'), serveStatic({ root: staticDir, path: 'index.html' }))
  // The app links its files relative to itself, so under /app/ they'd miss.
  app.get('/app/', (c) => c.redirect(`/app${new URL(c.req.url).search}`, 301))
  // Vite puts a content hash in every file name under /assets, so those
  // files can be cached forever. A missing asset is a 404, never a page.
  app.use('/assets/*', cacheFor('public, max-age=31536000, immutable'), serveStatic({ root: staticDir }))
  app.get('/assets/*', (c) => c.text('Not found', 404))
  app.use('*', cacheFor('no-cache'), serveStatic({ root: staticDir }))
  app.get('*', (c) => c.html(NOT_FOUND, 404))

  app.onError((err, c) => {
    console.error(err)
    return c.text('Something went wrong. Try again in a minute.', 500)
  })
  return app
}

const NOT_FOUND = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not found · Roomy</title>
<body style="font: 16px/1.5 -apple-system, system-ui, sans-serif; max-width: 30em; margin: 20vh auto; padding: 0 16px; color: #1e1f22; background: #f3f2ef">
<p>There's no page here. <a href="/" style="color: #cf4430">Go to the Roomy home page</a> or <a href="/app" style="color: #cf4430">open Roomy</a>.</p>`

/** Signed links expire, so the redirect itself must never be cached. */
function redirect(c: Parameters<MiddlewareHandler>[0], url: string) {
  c.header('Cache-Control', 'no-store')
  return c.redirect(url, 302)
}

/** Sets Cache-Control on successful responses from the handlers after it. */
function cacheFor(value: string): MiddlewareHandler {
  return async (c, next) => {
    await next()
    if (c.res.ok) c.res.headers.set('Cache-Control', value)
  }
}
