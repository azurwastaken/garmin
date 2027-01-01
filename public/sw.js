// The coach's notifications on this browser (src/proactive/), and nothing else: it answers no request and
// keeps nothing, health data is never cached

// Always shown: Safari takes the permission back from a push that shows nothing
const show = (event) => {
  const { title, text, href } = event.data.json()
  event.waitUntil(
    self.registration.showNotification(title, {
      body: text,
      data: href,
      icon: '/icon-192.png',
      lang: 'fr',
    })
  )
}

const open = (event) => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow(event.notification.data))
}

self.addEventListener('push', show)
self.addEventListener('notificationclick', open)
