import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config'

// A build with no code splitting, so scripts/single-file.mjs can inline
// everything into one self-contained HTML file.
export default mergeConfig(
  base,
  defineConfig({
    build: {
      outDir: 'dist-single/build',
      emptyOutDir: true,
      chunkSizeWarningLimit: 4000,
      rolldownOptions: { input: 'index.html', output: { codeSplitting: false } },
    },
  }),
)
