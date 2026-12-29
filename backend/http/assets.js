import { readFile, stat } from 'node:fs/promises'
import { extname } from 'node:path'

// Only registered paths reach the filesystem. Never resolve a client-supplied path.
const pages = ['/', '/staff', '/ticket', '/display', '/admin', '/help', '/settings', '/setup']
const assets = new Map(pages.map(path => [path, 'index.html']))
for (const file of [
  'styles/main.css',
  'styles/identity.css',
  'styles/help.css',
  'src/pages/console.js',
  'src/components/insights.js',
  'src/pages/people.js',
  'src/pages/identity.js',
  'src/pages/help.js',
  'styles/settings.css',
  'styles/product.css',
  'src/pages/product.js',
  'src/components/accountList.js',
  'src/pages/settings.js',
  'src/pages/setup.js',
  'src/components/staffNav.js',
  'src/components/settingsList.js',
  'styles/operations.css',
  'styles/visitorAlerts.css',
  'styles/announcements.css',
  'src/components/visitorAlerts.js',
  'src/components/announcements.js',
  'src/components/offlineVoice.js',
  'assets/heart/letters.wav',
  'assets/heart/digits.wav',
  'assets/heart/counters.wav',
  'assets/heart/phrases.wav',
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
  'src/api/live.js',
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
  '.wav': 'audio/wav',
  '.otf': 'font/otf',
  '.woff2': 'font/woff2'
}

export async function serveAsset(path, request, response) {
  let file = assets.get(path)
  const library = vendor.get(path)
  if (!file && !library) {
    response.statusCode = 404
    if (!request.headers.accept?.includes('text/html')) return response.end()
    file = '404.html'
  }
  const url = library ?? new URL('../../frontend/' + file, import.meta.url)
  const extension = extname(url.pathname)
  if (extension !== '.html') {
    const { size, mtimeNs } = await stat(url, { bigint: true })
    const etag = `W/"${size}-${mtimeNs}"`
    response.setHeader('Cache-Control', 'public, no-cache')
    response.setHeader('ETag', etag)
    if (request.headers['if-none-match'] === etag) return response.writeHead(304).end()
  }
  const contents = await readFile(url)
  response.setHeader('Content-Type', mimeTypes[extension])
  response.end(contents)
}
