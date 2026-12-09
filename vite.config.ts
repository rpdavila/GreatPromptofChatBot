import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import type { Gateway } from './src/shared/api'
import { handleApi } from './src/server/api-routes'
import { createServerGateway } from './src/server/server-gateway'

// Serves POST /api/chat and /api/audit from `npm run dev` and `vite
// preview`, so the page talks to its gateway over HTTP exactly as it will on
// App Service. createServerGateway picks the gateway's parts from the
// environment; the production process (ADR-0004) is not written yet and will
// call the same handleApi. The gateway is made when a server starts, not when
// this file loads, so vite build never touches the event log.
function middlewareFor(gateway: Gateway): Connect.NextHandleFunction {
  return (request, response, next) => {
    const path = (request.url ?? '').split('?')[0]
    if (!path.startsWith('/api/')) return next()
    handleApi(gateway, request.method ?? '', path, request.headers['content-type'], request).then((reply) => {
      if (!reply) return next()
      response.statusCode = reply.status
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify(reply.body))
    }, next)
  }
}

// The untracked .env files (.env, .env.local, .env.[mode]) and the process
// environment, which wins (Vite's loadEnv). Read here on the server only: the
// page gets just the VITE_-prefixed names, and none of these has the prefix.
function serverEnv(mode: string): Record<string, string | undefined> {
  return loadEnv(mode, process.cwd(), '')
}

function api(): Plugin {
  return {
    name: 'api',
    configureServer: (server) => {
      // Vitest starts a dev server from this file too (it sets VITEST, read in
      // vitest's cli-api). The unit tests build their own gateways, so they
      // neither create data/events.jsonl nor stop on the shell's AZURE_SETTINGS.
      if (process.env.VITEST) return
      server.middlewares.use(middlewareFor(createServerGateway(serverEnv(server.config.mode))))
    },
    configurePreviewServer: (server) => {
      server.middlewares.use(middlewareFor(createServerGateway(serverEnv(server.config.mode))))
    },
  }
}

export default defineConfig({
  plugins: [react(), api()],
  server: { host: '127.0.0.1', port: 4173 },
  preview: { host: '127.0.0.1', port: 4173 },
})
