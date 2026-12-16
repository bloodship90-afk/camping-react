import { sendNotification } from "web-push";
import { briefing } from "../src/utils/briefing.js";
import { deviceId, safeSubscription, seal, unseal } from "./briefingStore.js";

const send = (subscription, payload, keys) =>
  sendNotification(subscription, JSON.stringify(payload), {
    vapidDetails: keys.vapidDetails,
    TTL: 3600,
    urgency: "high",
    timeout: 8000,
  });

async function currentBriefing(store) {
  const raw = await store.reservations();
  if (raw !== null && (typeof raw !== "object" || Array.isArray(raw)))
    throw new Error("Invalid data");
  return briefing(raw);
}

export async function deviceAction(store, keys, action, value, deliver = send) {
  const sub = safeSubscription(value);
  if (!sub) return 400;
  const id = deviceId(sub, keys);
  if (action === "enable") {
    await store.save(id, seal(sub, keys));
    return 200;
  }
  if (action === "disable") {
    await store.remove(id);
    return 200;
  }
  if (action !== "test" && action !== "status") return 400;
  const registered = unseal((await store.get(id))?.sealed, id, keys);
  if (!registered) return 404;
  if (action === "status") return 200;
  const payload = await currentBriefing(store);
  await deliver(
    registered,
    { ...payload, title: "[시험] " + payload.title, date: "test" },
    keys,
  );
  return 200;
}

export async function sendMorning(store, keys, deliver = send) {
  const devices = Object.entries((await store.list()) || {}).flatMap(
    ([id, record]) => {
      const sub = unseal(record?.sealed, id, keys);
      return sub ? [{ id, sub, lastSent: record.lastSent }] : [];
    },
  );
  if (!devices.length) return { sent: 0, failed: 0 };
  const payload = await currentBriefing(store);
  const results = await Promise.allSettled(
    devices.map(async ({ id, sub, lastSent }) => {
      if (lastSent === payload.date || !(await store.claim(id, payload.date)))
        return false;
      try {
        await deliver(sub, payload, keys);
        return true;
      } catch (error) {
        if ([404, 410].includes(error.statusCode)) {
          await store.remove(id);
          return false;
        }
        await store.release(id);
        throw error;
      }
    }),
  );
  return {
    sent: results.filter((r) => r.value === true).length,
    failed: results.filter((r) => r.status === "rejected").length,
  };
}
