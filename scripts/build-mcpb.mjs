// Packs dist-mcp/Roomy.mcpb, the one-click Claude Desktop extension. Its
// server is a small launcher that finds Roomy.app and starts the MCP server
// inside it, so the extension stays current as the app updates itself.
// Run after `npm run build:mcp`.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const dir = 'dist-mcp/extension'
rmSync(dir, { recursive: true, force: true })
mkdirSync(`${dir}/server`, { recursive: true })

// The tool list shown in Claude Desktop comes from the server itself.
const client = new Client({ name: 'build-mcpb', version })
await client.connect(new StdioClientTransport({ command: process.execPath, args: ['dist-mcp/roomy-mcp.mjs'] }))
const { tools } = await client.listTools()
const { prompts } = await client.listPrompts()
await client.close()

const manifest = {
  manifest_version: '0.3',
  name: 'roomy',
  display_name: 'Roomy',
  version,
  description: 'Design homes and edit floor plans in the Roomy app on your Mac.',
  long_description:
    'Describe a home and Claude designs it in Roomy: rooms, doors, windows and furniture, checked and drawn so Claude can see its work. Every change shows up live in the Roomy app and can be undone there. Needs the Roomy app, from https://roomy-production-fdc4.up.railway.app/download.',
  author: { name: 'Matt Bean' },
  homepage: 'https://roomy-production-fdc4.up.railway.app/download',
  icon: 'icon.png',
  server: { type: 'node', entry_point: 'server/index.mjs', mcp_config: { command: 'node', args: ['${__dirname}/server/index.mjs'] } },
  tools: tools.map((t) => ({ name: t.name, description: t.description.split('. ')[0].replace(/\.$/, '') + '.' })),
  prompts: prompts.map((p) => ({ name: p.name, description: p.description, arguments: (p.arguments ?? []).map((a) => a.name), text: 'Design this home in Roomy: ${arguments.brief}' })),
  keywords: ['home', 'house', 'floor plan', 'interior design', 'architecture'],
  compatibility: { platforms: ['darwin'], runtimes: { node: '>=20.0.0' } },
}
writeFileSync(`${dir}/manifest.json`, JSON.stringify(manifest, null, 2))
copyFileSync('src-tauri/icons/icon.png', `${dir}/icon.png`)
writeFileSync(
  `${dir}/server/index.mjs`,
  `// Starts the Roomy MCP server that ships inside Roomy.app.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const server = (app) => join(app, 'Contents', 'Resources', 'mcp', 'roomy-mcp.mjs')
let apps = ['/Applications/Roomy.app', join(homedir(), 'Applications', 'Roomy.app')]
try {
  // Wherever else Spotlight has seen it.
  apps = apps.concat(execFileSync('mdfind', ["kMDItemCFBundleIdentifier == 'com.mattbean.roomy'"], { encoding: 'utf8' }).split('\\n').filter(Boolean))
} catch {}
const found = apps.map(server).find(existsSync)
if (!found) {
  console.error('Roomy isn\\u2019t installed. Get it from https://roomy-production-fdc4.up.railway.app/download')
  process.exit(1)
}
await import(pathToFileURL(found).href)
`,
)

// Anthropic's bundle tool, pinned; it runs only here, so it isn't a project dependency.
const mcpb = ['--yes', '@anthropic-ai/mcpb@2.1.2']
execFileSync('npx', [...mcpb, 'validate', `${dir}/manifest.json`], { stdio: 'inherit' })
execFileSync('npx', [...mcpb, 'pack', dir, 'dist-mcp/Roomy.mcpb'], { stdio: 'inherit' })
