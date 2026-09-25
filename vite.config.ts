import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: './',
  server: { host: true, port: 5173 },
  // Other sessions' git worktrees live in .claude/worktrees; their tests aren't this checkout's.
  test: { exclude: [...configDefaults.exclude, '.claude/**', 'src-tauri/target/**'] },
})
