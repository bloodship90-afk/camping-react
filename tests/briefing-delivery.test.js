// @vitest-environment node
import { createECDH, randomBytes } from "node:crypto";
import { generateRequestDetails } from "web-push";
import { it, expect, vi, afterEach } from "vitest";
import {
  serverKeys,
  safeSubscription,
  unseal,
} from "../server/briefingStore.js";
import { deviceAction, sendMorning } from "../server/push.js";
import cron from "../api/morning.js";
import api from "../api/briefing.js";
import { koreaDate } from "../src/utils/briefing.js";
import { reservation } from "./fixtures.js";

const secret = randomBytes(32).toString("base64url");
const keys = serverKeys(secret);
function fake(host = "web.push.apple.com") {
  const curve = createECDH("prime256v1");
  return {
    endpoint: "https://" + host + "/test/" + randomBytes(8).toString("hex"),
    keys: {
      p256dh: curve.generateKeys().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
    },
  };
}
function memory() {
  const rows = {};
  return {
    list: () => rows,
    get: (id) => rows[id],
    save: (id, sealed) => {
      rows[id] = { ...rows[id], sealed };
    },
    remove: (id) => delete rows[id],
    reservations: () => ({ one: reservation({ checkin: koreaDate() }) }),
    claim: (id, date) => {
      if (rows[id].lastSent === date) return false;
      rows[id].lastSent = date;
      return true;
    },
    release: (id) => delete rows[id].lastSent,
  };
}
afterEach(() => vi.unstubAllEnvs());
it("only reads registration status and never reactivates a disabled device", async () => {
  const store = memory();
  const device = fake();
  const status = () => deviceAction(store, keys, "status", device);
  expect(await status()).toBe(404);
  await deviceAction(store, keys, "enable", device);
  expect(await status()).toBe(200);
  expect(await status()).toBe(200);
  await deviceAction(store, keys, "disable", device);
  expect(await status()).toBe(404);
  expect(store.list()).toEqual({});
});
it("sends to both platforms once, even after another tab synchronizes the same subscription", async () => {
  const store = memory();
  const iphone = fake(),
    android = fake("fcm.googleapis.com");
  for (const device of [iphone, android])
    await deviceAction(store, keys, "enable", device);
  const send = vi.fn((sub, payload, k) => {
    const details = generateRequestDetails(sub, JSON.stringify(payload), {
      vapidDetails: k.vapidDetails,
    });
    expect(details.headers.Authorization).toMatch(/^vapid /);
    expect(details.body.toString()).not.toContain("오늘 입실");
    expect(payload.body).toContain("오늘 입실 1팀 · A1");
  });
  expect(await sendMorning(store, keys, send)).toEqual({ sent: 2, failed: 0 });
  await deviceAction(store, keys, "enable", iphone);
  expect((await sendMorning(store, keys, send)).sent).toBe(0);
  expect(send).toHaveBeenCalledTimes(2);
  await deviceAction(store, keys, "disable", iphone);
  expect(await deviceAction(store, keys, "test", iphone, send)).toBe(404);
  expect(await deviceAction(store, keys, "test", android, send)).toBe(200);
  expect(send).toHaveBeenCalledTimes(3);
});
it("keeps push URLs encrypted and rejects tampered rows and unrelated hosts", async () => {
  const store = memory(),
    sub = fake();
  await deviceAction(store, keys, "enable", sub);
  const [[id, record]] = Object.entries(store.list());
  expect(record.sealed).not.toContain(sub.endpoint);
  expect(unseal(record.sealed, "wrong", keys)).toBeNull();
  expect(unseal(record.sealed.slice(1), id, keys)).toBeNull();
  expect(safeSubscription(fake("example.com"))).toBeNull();
  expect(await deviceAction(store, keys, "test", fake("example.com"))).toBe(
    400,
  );
});
it("drops expired endpoints and retries only failed devices when the job runs again", async () => {
  const store = memory();
  for (const host of [
    "fcm.googleapis.com",
    "web.push.apple.com",
    "updates.push.services.mozilla.com",
  ])
    await deviceAction(store, keys, "enable", fake(host));
  const send = vi
    .fn()
    .mockRejectedValueOnce({ statusCode: 410 })
    .mockRejectedValueOnce({ statusCode: 503 })
    .mockResolvedValue(undefined);
  expect(await sendMorning(store, keys, send)).toEqual({ sent: 1, failed: 1 });
  expect(Object.keys(store.list())).toHaveLength(2);
  expect(await sendMorning(store, keys, send)).toEqual({ sent: 1, failed: 0 });
});
it("prevents public cron runs, and returns only the public key for enrollment", async () => {
  const res = {
    status: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
    end: vi.fn(),
    json: vi.fn(),
  };
  vi.stubEnv("CRON_SECRET", secret);
  vi.stubEnv("VITE_FIREBASE_DATABASE_URL", "https://example.invalid");
  await cron({ method: "GET", headers: {} }, res);
  expect(res.status).toHaveBeenCalledWith(401);
  await api({ method: "GET" }, res);
  expect(res.json).toHaveBeenCalledWith({
    publicKey: keys.vapidDetails.publicKey,
  });
  await api(
    {
      method: "POST",
      headers: { origin: "https://somewhere.invalid", host: "example.invalid" },
    },
    res,
  );
  expect(res.status).toHaveBeenLastCalledWith(403);
});
