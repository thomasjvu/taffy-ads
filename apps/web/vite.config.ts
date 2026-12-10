import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

export default defineConfig(({ mode }) => {
  // The repository's `.env` is shared with the API.
  const env = loadEnv(mode, root, '')
  const api = env.VITE_DEV_API_PROXY || 'http://127.0.0.1:3040'
  // Public documents the API fills in with the operator's name.
  const proxied = ['/api', '/docs', '/llms.txt', '/llms-full.txt', '/openapi.json', '/og.svg']
  return {
    plugins: [react()],
    server: {
      port: Number(env.VITE_DEV_PORT || 5174),
      proxy: Object.fromEntries(
        proxied.map((route) => [route, { target: api, changeOrigin: true }]),
      ),
    },
  }
})
