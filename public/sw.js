// Deliberately do not cache reservations or dashboard responses.
self.addEventListener("install", (event) =>
  event.waitUntil(self.skipWaiting()),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
self.addEventListener("push", (event) => {
  let payload;
  try {
    const message = event.data.json();
    payload = message.data || message;
  } catch {
    payload = {};
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || "포레스트소울", {
      body: payload.body || "예약 현황을 확인해 주세요.",
      tag: "camp-briefing-" + (payload.date || "today"),
      icon: "/camp-192.png",
      lang: "ko",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const tab = tabs.find(
        (t) =>
          new URL(t.url).pathname === "/" &&
          !new URL(t.url).searchParams.has("register-device"),
      );
      if (!tab) return self.clients.openWindow("/");
      tab.postMessage({ type: "open-briefing" });
      return tab.focus();
    })(),
  );
});
