import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

// Only registered paths reach the filesystem. Never resolve a client-supplied path.
const pages = ['/', '/staff', '/ticket', '/display']
const assets = new Map(pages.map(path => [path, 'index.html']))
for (const file of [
  'styles/main.css',
  'assets/ticket.svg',
  'assets/waves.svg',
  'assets/fonts/inter-regular.otf',
  'assets/fonts/inter-medium.otf',
  'assets/fonts/inter-semibold.otf',
  'assets/fonts/inter-bold.otf',
  'assets/fonts/atkinson-hyperlegible-next-latin.woff2',
  'assets/fonts/ibm-plex-mono-medium-latin.woff2',
  'src/app.js',
  'src/api/api.js',
  'src/components/queueStats.js',
  'src/components/qr.js',
  'src/components/arrivals.js',
  'src/components/icons.js',
  'src/components/choices.js',
  'src/components/shift.js',
  'src/components/waitingList.js',
  'src/config/client.js',
  'src/pages/home.js',
  'src/pages/display.js',
  'src/pages/staffTools.js',
  'src/pages/staff.js',
  'src/pages/ticket.js',
  'src/shared/ui.js',
  'src/shared/dialogs.js',
  'src/shared/queueContext.js',
  'src/shared/tickets.js'
]) {
  assets.set('/' + file, file)
}

const vendor = new Map([
  ['/vendor/jsqr.js', new URL('../../node_modules/jsqr/dist/jsQR.js', import.meta.url)]
])

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.otf': 'font/otf',
  '.woff2': 'font/woff2'
}

export async function serveAsset(path, response) {
  if (vendor.has(path)) {
    const contents = await readFile(vendor.get(path))
    response.setHeader('Content-Type', mimeTypes['.js'])
    response.end(contents)
    return
  }
  const file = assets.get(path)
  if (!file) {
    response.writeHead(404).end()
    return
  }
  const contents = await readFile(new URL('../../frontend/' + file, import.meta.url))
  response.setHeader('Content-Type', mimeTypes[extname(file)])
  response.end(contents)
}
