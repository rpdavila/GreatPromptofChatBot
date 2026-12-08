import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createStandInGateway } from '../gateway/stand-in'
import { handleApi } from './api-routes'
import { fileFor } from './site-files'

// The single process ADR-0004 describes: it serves the built front end and
// both endpoints, so there is one resource, one URL and one deploy. The dev
// server (vite.config.ts) serves the same routes through the same handleApi,
// which is why the page behaves the same here as it does locally.
//
// The gateway is the stand-in until part B exists. Nothing else here changes
// when it is replaced: the Gateway type is the seam.

// This file is bundled to dist-server/main.js, and `npm run build` puts the
// front end next to it in dist/. One deploy carries both.
const here = fileURLToPath(new URL('.', import.meta.url))
const siteRoot = resolve(here, '..', 'dist')

// Only what `npm run build` actually writes into dist/: an index.html and two
// files under assets/. Anything else is served as a byte stream, which a
// browser handles for a download but not for a script or a stylesheet, so a
// new kind of asset needs a line here.
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

function readRequestBody(request: IncomingMessage): Promise<string> {
  return new Promise((done, fail) => {
    let body = ''
    request.setEncoding('utf8')
    request.on('data', (chunk: string) => {
      body += chunk
    })
    request.on('end', () => done(body))
    request.on('error', fail)
  })
}

async function serveFile(path: string, response: ServerResponse): Promise<boolean> {
  try {
    const body = await readFile(path)
    response.statusCode = 200
    response.setHeader('Content-Type', TYPES[extname(path)] ?? 'application/octet-stream')
    response.end(body)
    return true
  } catch {
    return false
  }
}

const gateway = createStandInGateway()

const server = createServer((request, response) => {
  void (async () => {
    const path = (request.url ?? '/').split('?')[0]

    // The body is read only once the path is known to be an API route, which
    // is what the dev server does (vite.config.ts): a POST to a page or to an
    // asset is not accumulated into a string and then thrown away.
    if (path.startsWith('/api/')) {
      const body = await readRequestBody(request)
      const reply = await handleApi(gateway, request.method ?? '', path, body)
      if (reply) {
        response.statusCode = reply.status
        response.setHeader('Content-Type', 'application/json')
        response.end(JSON.stringify(reply.body))
        return
      }
    }

    const file = fileFor(siteRoot, path)
    if (file && (await serveFile(file, response))) return

    // Anything else is the page: the front end is one document with tabs, so a
    // path that is not a file is not an error.
    if (await serveFile(join(siteRoot, 'index.html'), response)) return

    response.statusCode = 404
    response.end('Not found')
  })().catch(() => {
    // Nothing thrown here is repeated to the caller: it can carry a path or a
    // token endpoint (docs/contract.md section 3).
    response.statusCode = 500
    response.end('Something went wrong in the app.')
  })
})

// App Service sets PORT and expects the process to listen on every interface.
const port = Number(process.env.PORT ?? 3000)
server.listen(port, '0.0.0.0', () => {
  console.log(`listening on ${port}`)
})
