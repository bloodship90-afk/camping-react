const path = "/api/briefing";

export const isStandalone = () =>
  navigator.standalone === true ||
  !!window.matchMedia?.("(display-mode: standalone)").matches;
export const appleMobile = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const pushSupported = () =>
  window.isSecureContext &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

async function worker() {
  const sw = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  return sw.active ? sw : navigator.serviceWorker.ready;
}
async function request(action, subscription) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, subscription }),
    signal: AbortSignal.timeout(16000),
  });
  if (action === "status" && response.status === 404) return false;
  if (!response.ok || !(await response.json()).ok)
    throw new Error(
      "알림 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
    );
  return true;
}

export function startBriefing() {
  if (!("serviceWorker" in navigator)) return;
  worker().catch(() => {
    /* Opening settings retries registration without interrupting reservations. */
  });
}

export async function pushStatus() {
  if (Notification.permission !== "granted") return false;
  const sw = await worker();
  const sub = await sw.pushManager.getSubscription();
  return sub ? request("status", sub) : false;
}

export async function enablePush() {
  // iOS requires the permission request to start in the button's click handler.
  if ((await Notification.requestPermission()) !== "granted")
    throw new Error("이 기기에서 알림을 허용해 주세요.");
  const result = await fetch(path, {
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (!result.ok) throw new Error("알림 서버 설정이 아직 완료되지 않았습니다.");
  const { publicKey } = await result.json();
  const key = Uint8Array.from(
    atob(publicKey.replace(/-/g, "+").replace(/_/g, "/") + "="),
    (c) => c.charCodeAt(0),
  );
  const sw = await worker();
  const existing = await sw.pushManager.getSubscription();
  if (
    existing &&
    existing.options.applicationServerKey &&
    String(new Uint8Array(existing.options.applicationServerKey)) !==
      String(key)
  )
    await existing.unsubscribe();
  const sub = await sw.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  try {
    await request("enable", sub);
  } catch (error) {
    await sub.unsubscribe().catch(() => {});
    throw error;
  }
}

export async function disablePush() {
  const sw = await worker();
  const sub = await sw.pushManager.getSubscription();
  if (sub) {
    await request("disable", sub);
    // The server already opted this device out, even if browser cleanup fails.
    await sub.unsubscribe().catch(() => {});
  }
}
export async function testPush() {
  const sw = await worker();
  const sub = await sw.pushManager.getSubscription();
  if (!sub) throw new Error("알림을 다시 켜 주세요.");
  await request("test", sub);
}
