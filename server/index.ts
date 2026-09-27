// The website: the home page, the web app, the Mac app download page, and the update feed
// the Mac app checks. Node runs this TypeScript directly (type stripping).
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { bucketConfigFromEnv, s3Bucket } from './bucket.ts'

const config = bucketConfigFromEnv()
if (!config) console.warn('RELEASES_* variables are not set, so Mac app downloads and updates are off')

const app = createApp({ bucket: config ? s3Bucket(config) : null, staticDir: 'dist' })

// "::" accepts IPv4 and IPv6, which Railway's private network needs.
const server = serve({ fetch: app.fetch, port: Number(process.env.PORT) || 8080, hostname: '::' }, (info) => {
  console.log(`Roomy site is listening on port ${info.port}`)
})

// Railway sends SIGTERM before replacing a deploy: finish open requests first.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 10_000).unref()
  })
}
