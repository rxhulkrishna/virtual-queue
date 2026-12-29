export function fail(status, message, publicCode, retryAfter) {
  throw Object.assign(Error(message), { status, publicCode, retryAfter })
}
