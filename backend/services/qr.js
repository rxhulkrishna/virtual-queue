import QRCode from 'qrcode'

export function createQrMatrix(value) {
  if (typeof value !== 'string' || !value.trim() || Buffer.byteLength(value) > 512) {
    throw Object.assign(new Error('QR content must be between 1 and 512 bytes.'), { status: 400 })
  }

  const { modules } = QRCode.create(value, { errorCorrectionLevel: 'M' })
  return { size: modules.size, modules: Array.from(modules.data).join('') }
}
