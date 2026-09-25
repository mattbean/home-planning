// Checks how well Claude designs homes through the Roomy MCP server: each
// brief runs in a headless Claude Code with only Roomy's tools, in its own
// throwaway plans folder, then the plan is checked and rendered.
//
//   npm run build:mcp && npx tsx mcp/eval.ts [brief numbers…]
//   EVAL_OUT=/some/dir to choose where results go (default: eval-results/)
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { validate } from '../src/lib/storage'
import { checkPlan } from './check'
import { renderFloor } from './render'

export const BRIEFS = [
  'A 2-bedroom, 1-bath apartment, about 850 sq ft, with an open living room and kitchen.',
  'A 3-bed, 2-bath ranch with an open kitchen and a big deck.',
  'A cozy A-frame cabin with a loft bedroom upstairs and a wood stove.',
  'A 4-bedroom two-story family home with a 2-car garage and a home office.',
  'A tiny house, 8 by 24 feet, with a sleeping loft.',
  'A modern 3-bedroom bungalow, in metric, about 140 square meters, built around a central courtyard.',
  'A studio for an artist: one big open room with a kitchenette, a bathroom and lots of windows.',
  'A beach house with 3 bedrooms, each with its own bathroom, and a porch along the front.',
  'A small single-level home for a retired couple: wide halls, 2 bedrooms, easy to get around, no stairs.',
  'A duplex: two mirror-image 2-bedroom units side by side.',
]

const server = resolve('dist-mcp/roomy-mcp.mjs')
const out = resolve(process.env.EVAL_OUT ?? 'eval-results')
mkdirSync(out, { recursive: true })

function run(n: number): Promise<string> {
  const brief = BRIEFS[n - 1]
  const plans = mkdtempSync(join(tmpdir(), `roomy-eval-${n}-`))
  const config = join(plans, '..', `roomy-eval-${n}-mcp.json`)
  writeFileSync(config, JSON.stringify({ mcpServers: { roomy: { command: 'node', args: [server], env: { ROOMY_PLANS_DIR: plans, ROOMY_NO_LAUNCH: '1' } } } }))
  // Only Roomy's tools, none of the person's settings, and an empty working
  // folder, so nothing but the brief and the MCP server shapes the design.
  const args = ['-p', brief, '--restricted', '--tools', '', '--mcp-config', config, '--strict-mcp-config', '--allowedTools', 'mcp__roomy__*', '--output-format', 'json', '--no-session-persistence', '--max-turns', '80']
  const started = Date.now()
  return new Promise((done) => {
    execFile('claude', args, { cwd: mkdtempSync(join(tmpdir(), 'roomy-eval-cwd-')), maxBuffer: 64 * 1024 * 1024, timeout: 20 * 60 * 1000 }, async (err, stdout) => {
      let result: { result?: string; num_turns?: number; total_cost_usd?: number } = {}
      try {
        result = JSON.parse(stdout)
      } catch {
        result = { result: `(no JSON output) ${err?.message ?? ''}\n${stdout.slice(-2000)}` }
      }
      const dir = join(out, String(n).padStart(2, '0'))
      mkdirSync(dir, { recursive: true })
      const lines = [`# ${n}. ${brief}`, `${Math.round((Date.now() - started) / 1000)} s · ${result.num_turns ?? '?'} turns · $${result.total_cost_usd?.toFixed(2) ?? '?'}`]
      const files = readdirSync(plans).filter((f) => f.endsWith('.json'))
      if (!files.length) lines.push('\n**No plan was made.**')
      for (const f of files) {
        const p = validate(JSON.parse(readFileSync(join(plans, f), 'utf8')))
        if (!p) continue
        const { issues, summary } = checkPlan(p)
        lines.push(`\n## ${p.name}\n${summary}\n${issues.map((i) => `- ${i.severity} (${i.floor}): ${i.message}`).join('\n')}`)
        for (const [i, floor] of p.floors.entries()) if (floor.rooms.length) writeFileSync(join(dir, `${f.slice(0, -5)}-${i + 1}.png`), await renderFloor(p, floor))
        writeFileSync(join(dir, f), JSON.stringify(p))
      }
      lines.push(`\n## Claude's summary\n${result.result ?? ''}`)
      writeFileSync(join(dir, 'report.md'), lines.join('\n'))
      done(lines.slice(0, 2).join('\n') + '\n' + lines.filter((l) => l.startsWith('\n## ') && !l.includes("Claude's")).map((l) => l.split('\n').slice(1, 2).join('')).join('\n'))
    })
  })
}

const picks = process.argv.slice(2).map(Number).filter(Boolean)
const list = picks.length ? picks : BRIEFS.map((_, i) => i + 1)
// A few at a time, so a run finishes in reasonable time without piling up.
const results: string[] = []
for (let i = 0; i < list.length; i += 4) results.push(...(await Promise.all(list.slice(i, i + 4).map(run))))
console.log(results.join('\n\n'))
