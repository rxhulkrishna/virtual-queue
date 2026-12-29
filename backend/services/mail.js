export function createMailer(config, send = fetch) {
  return {
    enabled: Boolean(config),
    async deliver(account, token, reset) {
      if (!config || !account.email) return 'manual'
      const subject = reset ? 'Reset your Virtual Queue password' : 'Set up your Virtual Queue account'
      const text = [subject, 'Username: ' + account.username,
        config.origin + '/setup#' + token,
        'This private link works once and expires in ' + (reset ? '30 minutes.' : '24 hours.'),
        'If you did not expect this message, contact your administrator.'].join('\n\n')
      try {
        const response = await send('https://api.resend.com/emails', {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(6000),
          headers: { Authorization: 'Bearer ' + config.key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: config.from, to: [account.email], subject, text })
        })
        await response.body?.cancel()
        return response.ok ? 'sent' : 'failed'
      } catch {
        return 'failed'
      }
    }
  }
}
