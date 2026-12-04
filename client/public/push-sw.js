/* RENTA Web Push handlers, loaded into the generated service worker via workbox.importScripts.
   The server sends payload-less pushes (SPEC §1.2), so a generic notification is shown unless a
   JSON payload with title/body/url is present. Never put private data in a push payload. */

var RENTA_DEFAULT_TITLE = "RENTA";
var RENTA_DEFAULT_BODY = "You have a new notification on RENTA";
var RENTA_DEFAULT_URL = "/notifications";

function rentaReadPayload(event) {
  if (!event.data) return {};
  try {
    var data = event.data.json();
    return data && typeof data === "object" ? data : {};
  } catch (error) {
    try {
      var text = event.data.text();
      return text ? { body: String(text).slice(0, 300) } : {};
    } catch (ignored) {
      return {};
    }
  }
}

/** Only same-origin paths are opened; anything else falls back to the notifications page. */
function rentaSafeUrl(value) {
  try {
    var url = new URL(typeof value === "string" && value ? value : RENTA_DEFAULT_URL, self.location.origin);
    if (url.origin !== self.location.origin) return new URL(RENTA_DEFAULT_URL, self.location.origin).href;
    return url.href;
  } catch (error) {
    return new URL(RENTA_DEFAULT_URL, self.location.origin).href;
  }
}

self.addEventListener("push", function (event) {
  var payload = rentaReadPayload(event);
  var title = typeof payload.title === "string" && payload.title.trim() ? payload.title.trim().slice(0, 120) : RENTA_DEFAULT_TITLE;
  var body = typeof payload.body === "string" && payload.body.trim() ? payload.body.trim().slice(0, 300) : RENTA_DEFAULT_BODY;
  event.waitUntil(
    self.registration.showNotification(title, {
      body: body,
      icon: "/pwa-192.png",
      badge: "/pwa-192.png",
      tag: typeof payload.tag === "string" && payload.tag ? payload.tag : "renta-notification",
      renotify: true,
      data: { url: rentaSafeUrl(payload.url) },
    })
  );
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var target = rentaSafeUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i += 1) {
        var client = clientList[i];
        if (client.url === target && "focus" in client) return client.focus();
      }
      for (var j = 0; j < clientList.length; j += 1) {
        var open = clientList[j];
        if (new URL(open.url).origin === self.location.origin && "navigate" in open && "focus" in open) {
          return open.focus().then(function (focused) {
            return focused ? focused.navigate(target) : self.clients.openWindow(target);
          });
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
