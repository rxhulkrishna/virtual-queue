const paths = {
  eye: 'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  eyeOff: 'm3 3 18 18M10 6.2a12 12 0 0 1 2-.2c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.4M6.2 7.9A18 18 0 0 0 2 12s3.6 6 10 6a11 11 0 0 0 4.1-.8M9.9 9.9a3 3 0 0 0 4.2 4.2',
  edit: 'M14 5l5 5M4 20l5-1L21 7l-5-5L4 14z',
  building: 'M2 21h20M5 21V3h11v18M16 9h4v12M9 7h3M9 11h3M9 15h3M10 21v-3',
  speaker: 'M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14',
  dashboard: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  person: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4.5 21v-1a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v1',
  public: 'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M8 21h8m-4-3v3',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 5 2.2c-1.1.9-2 1-2 2.8m0 3v.1',
  warning: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 7v6m0 4v.1',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  down: 'm6 9 6 6 6-6',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zm7 0v3m-7 4h2m4-2v2h1',
  pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
  stop: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M5 5l14 14',
  power: 'M12 2v10M6 5a9 9 0 1 0 12 0',
  play: 'M6 4v16l13-8Z',
  plus: 'M12 5v14M5 12h14',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  filter: 'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  ticket: 'M4 5h16a1 1 0 0 1 1 1v3a3 3 0 0 0 0 6v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a3 3 0 0 0 0-6V6a1 1 0 0 1 1-1M14 5v2m0 4v2m0 4v2',
  phone: 'M7 4a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2zM11 18.5h2',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
  check: 'm4 12 5 5L20 6',
  close: 'M6 6l12 12M6 18 18 6',
  counter: 'M2 16h20v4H2zM5 16V5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v11M10 8h4M7 13h10',
  share: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 1 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 1 0 7 7l1-1',
  bell: 'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20a2.5 2.5 0 0 0 4 0',
  reset: 'M4 11a8.5 8.5 0 1 1 2 7M4 5v6h6',
  print: 'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1',
  full: 'M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6',
  shrink: 'M9 3v6H3m18 0h-6V3M3 15h6v6m6 0v-6h6',
  scan: 'M3 8V3h5M16 3h5v5m0 8v5h-5M8 21H3v-5M2 12h20',
  log: 'M9 4H4v16h5m6-13 5 5-5 5m-7-5h12',
  more: 'M5 12h.01M12 12h.01M19 12h.01'
}

export function icon(name, size = 18) {
  const namespace = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(namespace, 'svg')
  const path = document.createElementNS(namespace, 'path')
  for (const [attr, value] of Object.entries({
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': name === 'more' ? 3.5 : 1.75, 'stroke-linecap': 'round',
    'stroke-linejoin': 'round', 'aria-hidden': 'true'
  })) svg.setAttribute(attr, value)
  path.setAttribute('d', paths[name])
  svg.append(path)
  return svg
}
