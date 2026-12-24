// A static server with what a CDN would do to these files: brotli for text. Nothing is cached, and the pages are
// cross-origin isolated, which is what gives them (and Firefox and WebKit most of all) a precise clock.
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { brotliCompressSync } from 'node:zlib'

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.md': 'text/markdown; charset=utf-8',
  '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.txt': 'text/plain', '.json': 'application/json',
}

export async function serve(root) {
  const files = new Map()       // compressed once, so no sample waits for brotli
  const load = async path => {
    const body = await readFile(join(root, normalize(path)))
    return { body, small: extname(path) === '.woff2' ? null : brotliCompressSync(body) }
  }
  const server = createServer(async (request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    try {
      if (!files.has(path)) files.set(path, load(path))
      const { body, small } = await files.get(path)
      const brotli = small && /\bbr\b/.test(request.headers['accept-encoding'] ?? '')
      response.writeHead(200, {
        'content-type': types[extname(path)] ?? 'application/octet-stream',
        'content-length': (brotli ? small : body).length,
        ...(brotli && { 'content-encoding': 'br' }),
        'cache-control': 'no-store',
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-embedder-policy': 'require-corp',
      })
      response.end(brotli ? small : body)
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  return { url: `http://localhost:${server.address().port}`, close: () => server.close() }
}
