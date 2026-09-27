import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createApp, type Manifest } from './app.ts'
import { s3Bucket, type Bucket } from './bucket.ts'

const manifest: Manifest = {
  version: '0.2.0',
  notes: 'Faster 3D',
  pub_date: '2026-09-25T12:00:00.000Z',
  platforms: { 'darwin-aarch64': { url: 'https://site/updates/releases/0.2.0/Roomy_0.2.0_aarch64.app.tar.gz', signature: 'sig' } },
  downloads: { mac: 'releases/0.2.0/Roomy_0.2.0_aarch64.dmg' },
}

// Files in the bucket; signed links are recognisable so tests can check the key.
function fakeBucket(files: Record<string, string>): Bucket & { signed: { key: string; filename?: string }[] } {
  const signed: { key: string; filename?: string }[] = []
  return {
    signed,
    read: async (key) => files[key] ?? null,
    write: async () => {},
    signedUrl: async (key, options) => {
      signed.push({ key, filename: options?.filename })
      return `https://bucket.example/${key}?signed`
    },
  }
}

const staticDir = mkdtempSync(join(tmpdir(), 'roomy-site-'))
mkdirSync(join(staticDir, 'assets'))
writeFileSync(join(staticDir, 'index.html'), '<title>Roomy</title>')
writeFileSync(join(staticDir, 'home.html'), '<title>Roomy: plan your home in 2D and 3D</title>')
writeFileSync(join(staticDir, 'download.html'), '<title>Download Roomy for Mac</title>')
writeFileSync(join(staticDir, 'assets', 'index-abc123.js'), 'console.log(1)')

describe('site', () => {
  const bucket = fakeBucket({ 'latest.json': JSON.stringify(manifest) })
  const app = createApp({ bucket, staticDir })

  it('serves the update manifest, revalidated every time', async () => {
    const res = await app.request('/updates/latest.json')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-cache')
    expect(await res.json()).toEqual(manifest)
  })

  it('sends the Mac download to a signed link for the current .dmg', async () => {
    const res = await app.request('/download/mac')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://bucket.example/releases/0.2.0/Roomy_0.2.0_aarch64.dmg?signed')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(bucket.signed.at(-1)).toEqual({ key: 'releases/0.2.0/Roomy_0.2.0_aarch64.dmg', filename: 'Roomy_0.2.0_aarch64.dmg' })
  })

  it('sends update files to signed links', async () => {
    const res = await app.request('/updates/releases/0.2.0/Roomy_0.2.0_aarch64.app.tar.gz')
    expect(res.status).toBe(302)
    expect(bucket.signed.at(-1)?.key).toBe('releases/0.2.0/Roomy_0.2.0_aarch64.app.tar.gz')
  })

  it('refuses names that could reach other files', async () => {
    for (const path of ['/updates/releases/../latest.json', '/updates/releases/..%2F..%2Fx/a', '/updates/releases/0.2.0/..', '/updates/releases/0.2.0/a%2Fb']) {
      const res = await app.request(path)
      expect(res.status, path).not.toBe(302)
    }
  })

  it('serves the download page', async () => {
    const res = await app.request('/download')
    expect(await res.text()).toContain('Download Roomy for Mac')
    expect(res.headers.get('cache-control')).toBe('no-cache')
  })

  it('serves the home page at the root and the web app at /app', async () => {
    const home = await app.request('/')
    expect(await home.text()).toContain('plan your home')
    expect(home.headers.get('cache-control')).toBe('no-cache')
    const index = await app.request('/app')
    expect(await index.text()).toContain('<title>Roomy</title>')
    expect(index.headers.get('cache-control')).toBe('no-cache')
    // Its files are linked relative to /app, so /app/ must not serve it.
    const slash = await app.request('/app/?debug')
    expect(slash.status).toBe(301)
    expect(slash.headers.get('location')).toBe('/app?debug')
  })

  it("says so when there's no page", async () => {
    const res = await app.request('/some/route')
    expect(res.status).toBe(404)
    expect(await res.text()).toContain('href="/app"')
  })

  it('caches hashed files forever', async () => {
    const asset = await app.request('/assets/index-abc123.js')
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    const missing = await app.request('/assets/index-gone.js')
    expect(missing.status).toBe(404)
    expect(missing.headers.get('cache-control')).toBeNull()
    expect((await app.request('/health')).status).toBe(200)
  })
})

describe('site before the first release', () => {
  it('says the download is not available yet', async () => {
    const app = createApp({ bucket: fakeBucket({}), staticDir })
    expect((await app.request('/download/mac')).status).toBe(404)
    expect((await app.request('/updates/latest.json')).status).toBe(404)
  })

  it('turns downloads off when the bucket is not set up', async () => {
    const app = createApp({ bucket: null, staticDir })
    expect((await app.request('/updates/latest.json')).status).toBe(503)
    expect((await app.request('/download/mac')).status).toBe(404)
    expect((await app.request('/')).status).toBe(200)
  })
})

describe('signed bucket links', () => {
  it('are query-signed, expire, and name the download', async () => {
    const bucket = s3Bucket({ name: 'releases-abc', endpoint: 'https://t3.storageapi.dev', region: 'auto', accessKeyId: 'AKID', secretAccessKey: 'SECRET' })
    const url = new URL(await bucket.signedUrl('releases/0.2.0/Roomy 0.2.0.dmg', { seconds: 300, filename: 'Roomy.dmg' }))
    expect(url.host).toBe('releases-abc.t3.storageapi.dev')
    expect(url.pathname).toBe('/releases/0.2.0/Roomy%200.2.0.dmg')
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300')
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/)
    expect(url.searchParams.get('X-Amz-Credential')).toMatch(/^AKID\//)
    expect(url.searchParams.get('response-content-disposition')).toBe('attachment; filename="Roomy.dmg"')
  })
})
