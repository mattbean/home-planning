import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'

// The website is the web app plus its home page. Tauri builds the Mac app
// from dist/ too (it sets TAURI_ENV_*), and the app has no use for the home page.
const pages: Record<string, string> = process.env.TAURI_ENV_PLATFORM ? { app: 'index.html' } : { app: 'index.html', home: 'home.html' }

export default defineConfig({
  plugins: [react()],
  base: './',
  server: { host: true, port: 5173 },
  build: { rolldownOptions: { input: pages } },
  // Other sessions' git worktrees live in .claude/worktrees; their tests aren't this checkout's.
  test: { exclude: [...configDefaults.exclude, '.claude/**', 'src-tauri/target/**'] },
})
