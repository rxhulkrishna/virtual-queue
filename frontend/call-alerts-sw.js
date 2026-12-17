self.addEventListener('push', event => {
  event.waitUntil(self.registration.showNotification('It’s your turn', {
    body: 'Open your queue ticket for directions.'
  }))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/'))
})
