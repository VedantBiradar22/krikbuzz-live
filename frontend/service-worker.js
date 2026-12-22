"use strict";

const CACHE = "krikbuzz-shell-v4";
const SHELL = ["/", "/styles.css", "/app.js", "/manifest.json", "/icon-192.png", "/icon-512.png", "/flag-india.png", "/flag-australia.png"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith("krikbuzz-shell-") && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || !SHELL.includes(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(event.request);
      if (response.ok) await cache.put(url.pathname, response.clone());
      return response;
    } catch {
      return await cache.match(url.pathname) || Response.error();
    }
  })());
});

self.addEventListener("push", event => {
  let data;
  try { data = event.data?.json(); } catch { return; }
  if (typeof data?.title !== "string" || typeof data.body !== "string") return;
  event.waitUntil(self.registration.showNotification(data.title, {
    body:data.body, tag:data.tag, icon:"/icon-192.png", data:{url:data.url},
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  let target = new URL("/#live", self.location.origin);
  try {
    const candidate = new URL(event.notification.data?.url || "/#live", self.location.origin);
    if (candidate.origin === self.location.origin && candidate.pathname === "/") target = candidate;
  } catch { /* Open the live score if the notification link is invalid. */ }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const match = windows.find(client => new URL(client.url).origin === target.origin);
    if (match) {
      const focused = await match.navigate(target.href);
      if (focused) { await focused.focus(); return; }
    }
    await self.clients.openWindow(target.href);
  })());
});
