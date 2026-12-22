import { defineConfig } from 'vite'

// One port per film, so several can be previewed at once.
export default defineConfig({ server: { port: 5186 } })
