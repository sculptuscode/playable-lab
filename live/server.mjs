import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { validConcept, validSpec } from '../site/engine.mjs'
import { art, draft, ideas, repair, vertexEnabled } from './vertex.mjs'

const port = Number(process.env.PORT || 4173)
const formats = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' }
const assetName = /^\/[a-z0-9][a-z0-9.-]*\.(?:html|css|mjs|json|png|webp)$/
const clean = (value, max) => typeof value === 'string' && value.trim() && value.length <= max

function send(response, status, type, body) {
  response.writeHead(status, {
    'content-type': type, 'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    'cache-control': 'no-store',
  })
  response.end(body)
}

const json = (response, status, body) => send(response, status, 'application/json', JSON.stringify(body))

async function readBody(request) {
  const chunks = []
  let bytes = 0
  for await (const chunk of request) {
    bytes += chunk.length
    if (bytes > 1_700_000) {
      request.resume()
      throw new Error('Request exceeds the local size limit')
    }
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

let running = false
const server = createServer(async (request, response) => {
  const { pathname: path, searchParams } = new URL(request.url, 'http://localhost')
  if (request.method === 'GET') {
    if (path === '/api/config') return json(response, 200, { vertex: vertexEnabled() })
    const workspace = searchParams.has('studio') || searchParams.has('replay')
    const asset = path === '/' ? (workspace ? '/lab.html' : '/index.html') : path
    if (!assetName.test(asset)) return json(response, 404, { error: 'Page not found' })
    try {
      const body = await readFile(new URL(`../site${asset}`, import.meta.url))
      return send(response, 200, formats[extname(asset)], body)
    } catch {
      return json(response, 404, { error: 'Page not found' })
    }
  }
  const operations = {
    '/api/ideas': body => ideas(body),
    '/api/draft': body => draft(body),
    '/api/repair': body => repair(body.spec, body.concept, body.report),
    '/api/art': body => art(body.spec, body.concept, body.reference, body.criteria),
  }
  if (request.method !== 'POST' || !Object.hasOwn(operations, path)) {
    return json(response, 404, { error: 'Page not found' })
  }
  if (!vertexEnabled()) return json(response, 403, { error: 'Vertex mode is disabled' })
  if (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) {
    return json(response, 403, { error: 'Open the lab locally to make Vertex requests' })
  }
  if (request.headers['content-type'] !== 'application/json') return json(response, 415, { error: 'JSON required' })
  if (running) return json(response, 409, { error: 'One Vertex request is already running' })

  running = true
  try {
    const body = await readBody(request)
    if (!body || !clean(body.brief, 1200) || !clean(body.criteria, 800)
      || !Array.isArray(body.records) || body.records.length > 12
      || (path !== '/api/ideas' && !validConcept(body.concept))
      || (['/api/repair', '/api/art'].includes(path) && !validSpec(body.spec))
      || (path === '/api/repair' && !clean(body.report, 800))) {
      return json(response, 400, { error: 'Check the brief, criteria and prototype data' })
    }
    return json(response, 200, await operations[path](body))
  } catch (error) {
    return json(response, 422, { error: error.message })
  } finally {
    running = false
  }
})

server.listen(port, '127.0.0.1', () => console.log(`Playable Lab · http://127.0.0.1:${server.address().port}`))
