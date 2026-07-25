import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

export function createHttpServer(webRoot: string): Server {
  const root = resolve(webRoot)

  return createServer((req, res) => {
    void serve(req.url ?? '/', root, res)
  })
}

async function serve(url: string, root: string, res: import('node:http').ServerResponse): Promise<void> {
  const pathname = new URL(url, 'http://localhost').pathname

  if (pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain' }).end('ok')
    return
  }

  // resolve inside the root, then fall back to index.html
  const rel = normalize(pathname).replace(/^(\.\.[/\\])+/, '')
  let file = join(root, rel === '/' ? 'index.html' : rel)
  if (!file.startsWith(root)) file = join(root, 'index.html')

  try {
    const info = await stat(file)
    if (info.isDirectory()) file = join(file, 'index.html')
  } catch {
    file = join(root, 'index.html')
  }

  try {
    const info = await stat(file)
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'content-length': info.size,
      'cache-control': extname(file) === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    })
    createReadStream(file).pipe(res)
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('not found')
  }
}
