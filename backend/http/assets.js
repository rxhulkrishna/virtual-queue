import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

// Only registered paths reach the filesystem. Never resolve a client-supplied path.
const pages = ['/', '/staff', '/ticket']
const assets = new Map(pages.map(path => [path, 'index.html']))
for (const file of [
  'styles/main.css',
  'assets/ticket.svg',
  'src/app.js',
  'src/api/api.js',
  'src/components/queueStats.js',
  'src/components/waitingList.js',
  'src/config/client.js',
  'src/pages/home.js',
  'src/pages/staff.js',
  'src/pages/ticket.js',
  'src/shared/ui.js',
  'src/shared/tickets.js'
]) {
  assets.set('/' + file, file)
}

const mimeTypes = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml'
}

export async function serveAsset(path, response) {
  const file = assets.get(path)
  if (!file) {
    response.writeHead(404).end()
    return
  }
  const contents = await readFile(new URL('../../frontend/' + file, import.meta.url))
  response.setHeader('Content-Type', mimeTypes[extname(file)] + '; charset=utf-8')
  response.end(contents)
}
