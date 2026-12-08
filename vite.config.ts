import type { IncomingMessage } from 'node:http'
import { defineConfig, type Connect, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { createStandInGateway } from './src/gateway/stand-in'
import { handleApi } from './src/server/api-routes'

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = ''
    request.setEncoding('utf8')
    request.on('data', (chunk: string) => {
      body += chunk
    })
    request.on('end', () => resolve(body))
    request.on('error', reject)
  })
}

// Serves POST /api/chat and /api/audit from `npm run dev` and `npm run
// preview`, so the page talks to its gateway over HTTP exactly as it will on
// App Service. The stand-in answers until part B exists; the production
// process (ADR-0004) is not written yet and will call the same handleApi.
function api(): Plugin {
  const gateway = createStandInGateway()
  const middleware: Connect.NextHandleFunction = (request, response, next) => {
    const path = (request.url ?? '').split('?')[0]
    if (!path.startsWith('/api/')) return next()
    readBody(request)
      .then((body) => handleApi(gateway, request.method ?? '', path, body))
      .then((reply) => {
        if (!reply) return next()
        response.statusCode = reply.status
        response.setHeader('Content-Type', 'application/json')
        response.end(JSON.stringify(reply.body))
      }, next)
  }
  return {
    name: 'api',
    configureServer: (server) => {
      server.middlewares.use(middleware)
    },
    configurePreviewServer: (server) => {
      server.middlewares.use(middleware)
    },
  }
}

export default defineConfig({
  plugins: [react(), api()],
  server: { host: '127.0.0.1', port: 4173 },
  preview: { host: '127.0.0.1', port: 4173 },
})
