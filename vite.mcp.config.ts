import { copyFileSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }

// Bundles the MCP server (mcp/) and everything it uses into one Node file,
// dist-mcp/roomy-mcp.mjs, with resvg's WebAssembly beside it. The Mac app
// ships both in its Resources (see src-tauri/tauri.conf.json).
export default defineConfig({
  define: { __ROOMY_VERSION__: JSON.stringify(version), 'process.env.NODE_ENV': '"production"' },
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: 'mcp/main.ts',
    target: 'node20',
    outDir: 'dist-mcp',
    emptyOutDir: true,
    copyPublicDir: false,
    rolldownOptions: { output: { entryFileNames: 'roomy-mcp.mjs', codeSplitting: false } },
  },
  plugins: [
    {
      name: 'copy-resvg-wasm',
      closeBundle: () => copyFileSync('node_modules/@resvg/resvg-wasm/index_bg.wasm', 'dist-mcp/resvg.wasm'),
    },
  ],
})
