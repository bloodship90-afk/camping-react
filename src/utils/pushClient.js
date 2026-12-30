import { getDeviceAuth } from "../firebase/deviceAuth.js";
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
async function request(action, subscription, knownUser = null) {
  let token = null;
  try {
    const user = knownUser || getDeviceAuth().currentUser;
    if (user?.isAnonymous) token = await user.getIdToken();
  } catch {
    // Transitional mode continues to serve existing registrations.
  }
  if (action === "bind" && !token) return false;
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify({ action, subscription }),
    signal: AbortSignal.timeout(16000),
  });
  if ((action === "status" || action === "bind") && response.status === 404)
    return false;
  if (!response.ok || !(await response.json()).ok)
    throw new Error(
      "알림 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
    );
  return true;
}

// After automatic identity enrollment, associate an already enabled push
// subscription with that verified device. No permission prompt or subscription
// creation is triggered by opening the app.
export async function bindExistingPush(user) {
  if (!pushSupported() || Notification.permission !== "granted") return false;
  const sw = await worker();
  const sub = await sw.pushManager.getSubscription();
  return sub ? request("bind", sub, user) : false;
}

export function startBriefing() {
  if (!("serviceWorker" in navigator)) return;
  worker().catch(() => {
    /* Opening settings retries registration without interrupting reservations. */
  });
}

export async function pushStatus() {
  const result = await fetch(path, {
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (result.status === 503) return { publicKey: null, enabled: false };
  const { publicKey } = result.ok ? await result.json() : {};
  if (!publicKey) throw new Error("알림 서버 상태를 확인하지 못했습니다.");
  if (Notification.permission !== "granted")
    return { publicKey, enabled: false };
  const sw = await worker();
  const sub = await sw.pushManager.getSubscription();
  return { publicKey, enabled: sub ? await request("status", sub) : false };
}

export async function enablePush(publicKey) {
  // iOS requires the permission request to start in the button's click handler.
  if ((await Notification.requestPermission()) !== "granted")
    throw new Error("이 기기에서 알림을 허용해 주세요.");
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
