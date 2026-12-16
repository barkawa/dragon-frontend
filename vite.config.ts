import adapter from '@sveltejs/adapter-static'
import { sveltekit } from '@sveltejs/kit/vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const repoName = process.env.PAGES_REPO_NAME
const base = repoName ? (`/${repoName}` as const) : ''

export default defineConfig({
  plugins: [tailwindcss(), sveltekit({ adapter: adapter(), paths: { base } })],
  define: { 'import.meta.env.APP_BASE': JSON.stringify(base) },
  // Include lazy worker dependencies up front so the first file load never reloads the page.
  optimizeDeps: { include: ['d3-force', 'hyparquet', 'hyparquet-compressors'] },
  worker: { format: 'es' },
})
