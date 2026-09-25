// Builds, signs and publishes a Mac app release: npm run release -- "What's new"
//
// Needs: the updater signing key at ~/.tauri/roomy-updater.key, its password
// in the login Keychain ("Roomy updater key password"), and the Railway CLI
// logged in and linked to this project. Bump "version" in package.json first.
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { s3Bucket } from '../server/bucket.ts'
import type { Manifest } from '../server/app.ts'

const SITE = 'https://roomy-production-fdc4.up.railway.app'
const root = join(import.meta.dirname, '..')
const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8' }).trim()
const fail = (msg: string): never => {
  console.error(`\n✗ ${msg}\n`)
  process.exit(1)
}

const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }
const notes = process.argv.slice(2).join(' ').trim() || `Roomy ${version}`

// ── Checks ───────────────────────────────────────────────────────────────
if (run('git', ['status', '--porcelain'])) fail('Commit your changes first, so the release matches a commit.')

const keyFile = join(homedir(), '.tauri', 'roomy-updater.key')
const conf = JSON.parse(readFileSync(join(root, 'src-tauri', 'tauri.conf.json'), 'utf8'))
if (readFileSync(`${keyFile}.pub`, 'utf8').trim() !== conf.plugins.updater.pubkey)
  fail("~/.tauri/roomy-updater.key isn't the key the app trusts (plugins.updater.pubkey). Installed apps would refuse this update.")
const password = run('security', ['find-generic-password', '-s', 'Roomy updater key password', '-w'])

const creds = JSON.parse(run('railway', ['bucket', 'credentials', '--bucket', 'releases', '--json']))
const bucket = s3Bucket({
  name: creds.bucketName,
  endpoint: creds.endpoint,
  region: creds.region || 'auto',
  accessKeyId: creds.accessKeyId,
  secretAccessKey: creds.secretAccessKey,
})

const published = await bucket.read('latest.json')
const current = published ? (JSON.parse(published) as Manifest).version : null
const newer = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}
if (current && !newer(version, current)) fail(`Version ${version} isn't newer than the published ${current}. Bump "version" in package.json first.`)

// ── Build and sign ───────────────────────────────────────────────────────
console.log(`Building Roomy ${version}${current ? ` (published: ${current})` : ''}…`)
const started = Date.now()
execFileSync('npx', ['tauri', 'build'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    // Tauri needs Rust 1.90+; rustup's toolchain comes before any older one on PATH.
    PATH: `${homedir()}/.cargo/bin:${process.env.PATH}`,
    TAURI_SIGNING_PRIVATE_KEY: readFileSync(keyFile, 'utf8'),
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password,
  },
})

const bundle = join(root, 'src-tauri', 'target', 'release', 'bundle')
const built = (path: string) => {
  if (statSync(path).mtimeMs < started) fail(`${path} is left over from an earlier build.`)
  return readFileSync(path)
}
const dmgName = `Roomy_${version}_aarch64.dmg`
const archiveName = `Roomy_${version}_aarch64.app.tar.gz`
const dmg = built(join(bundle, 'dmg', dmgName))
const archive = built(join(bundle, 'macos', 'Roomy.app.tar.gz'))
const signature = built(join(bundle, 'macos', 'Roomy.app.tar.gz.sig')).toString('utf8')

// ── Publish ──────────────────────────────────────────────────────────────
const dir = `releases/${version}`
console.log(`Uploading to ${dir}/…`)
await bucket.write(`${dir}/${dmgName}`, dmg, 'application/x-apple-diskimage')
await bucket.write(`${dir}/${archiveName}`, archive, 'application/gzip')
const manifest: Manifest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: { 'darwin-aarch64': { url: `${SITE}/updates/${dir}/${archiveName}`, signature } },
  downloads: { mac: `${dir}/${dmgName}` },
}
const json = JSON.stringify(manifest, null, 2)
await bucket.write(`${dir}/latest.json`, json, 'application/json')
// Last: once latest.json changes, apps and the download page see the release.
await bucket.write('latest.json', json, 'application/json')

run('git', ['tag', '-a', `v${version}`, '-m', `Roomy ${version}`])
run('git', ['push', 'origin', `v${version}`])
console.log(`\n✓ Published Roomy ${version}\n  Download: ${SITE}/download\n  Installed apps will offer it in their top bar.\n`)
