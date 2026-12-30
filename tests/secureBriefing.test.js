// @vitest-environment node
import { createECDH, randomBytes } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { familyRules } from "../security/familyRules.mjs";
import {
  approvedUids,
  callerUid,
  briefingToken,
} from "../server/briefingAuth.js";
import { serverKeys, deviceId, seal, unseal } from "../server/briefingStore.js";
import { deviceAction, sendMorning } from "../server/push.js";
import { koreaDate } from "../src/utils/briefing.js";
import { reservation } from "./fixtures.js";

const keys = serverKeys(randomBytes(32).toString("base64url"));
const sub = () => ({
  endpoint: "https://fcm.googleapis.com/test/" + randomBytes(8).toString("hex"),
  keys: {
    p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
  },
});
const memory = () => {
  const rows = {};
  return {
    list: () => rows,
    get: (id) => rows[id],
    save: (id, sealed) => {
      rows[id] = { ...rows[id], sealed };
    },
    bind: (id, previous, sealed) => {
      if (rows[id]?.sealed !== previous) return false;
      rows[id].sealed = sealed;
      return true;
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
};
const jwt = (uid, project = "fswc-2f9e2") =>
  "a." +
  Buffer.from(
    JSON.stringify({
      sub: uid,
      aud: project,
      iss: "https://securetoken.google.com/" + project,
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString("base64url") +
  ".c";
afterEach(() => vi.unstubAllEnvs());

it("does not bind or re-enable an absent subscription; only authenticated owners bind existing entries", async () => {
  const store = memory(),
    device = sub(),
    access = { ownerUid: "familyA", enforced: true };
  expect(
    await deviceAction(store, keys, "bind", device, undefined, access),
  ).toBe(404);
  expect(store.list()).toEqual({});
  await deviceAction(store, keys, "enable", device);
  expect(await deviceAction(store, keys, "bind", device)).toBe(403);
  expect(
    await deviceAction(store, keys, "bind", device, undefined, access),
  ).toBe(200);
  expect(
    unseal(
      store.get(deviceId(device, keys)).sealed,
      deviceId(device, keys),
      keys,
    ).ownerUid,
  ).toBe("familyA");
  expect(
    await deviceAction(store, keys, "test", device, vi.fn(), {
      ownerUid: "familyB",
      enforced: true,
    }),
  ).toBe(403);
  await deviceAction(store, keys, "disable", device, undefined, access);
  expect(
    await deviceAction(store, keys, "bind", device, undefined, access),
  ).toBe(404);
});

it("skips all unbound and revoked subscriptions after cutover, preserving once-per-day delivery", async () => {
  const store = memory(),
    family = sub(),
    stranger = sub(),
    old = sub();
  await deviceAction(store, keys, "enable", family, undefined, {
    ownerUid: "familyA",
  });
  await deviceAction(store, keys, "enable", stranger, undefined, {
    ownerUid: "notApproved",
  });
  await deviceAction(store, keys, "enable", old);
  const deliver = vi.fn().mockResolvedValue(undefined),
    approved = new Set(["familyA"]);
  expect(await sendMorning(store, keys, deliver, approved)).toEqual({
    sent: 1,
    failed: 0,
  });
  expect(deliver.mock.calls[0][0].endpoint).toBe(family.endpoint);
  expect(await sendMorning(store, keys, deliver, approved)).toEqual({
    sent: 0,
    failed: 0,
  });
  expect(deliver).toHaveBeenCalledTimes(1);
});

it("rejects non-FSWC, forged, and disabled account tokens; never accepts unverified claims", async () => {
  vi.stubEnv("VITE_FSWC_FIREBASE_API_KEY", "test-key");
  const lookup = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ users: [{ localId: "familyA" }] }),
  });
  expect(
    await callerUid("Bearer " + jwt("familyA", "unrelated"), lookup),
  ).toBeNull();
  expect(lookup).not.toHaveBeenCalled();
  expect(await callerUid("Bearer " + jwt("familyA"), lookup)).toBe("familyA");
  expect(await callerUid("Bearer " + jwt("forged"), lookup)).toBeNull();
  lookup.mockResolvedValue({
    ok: true,
    json: async () => ({ users: [{ localId: "familyA", disabled: true }] }),
  });
  expect(await callerUid("Bearer " + jwt("familyA"), lookup)).toBeNull();
});

it("requires a matching separate server identity and allowlist", async () => {
  vi.stubEnv("VITE_FSWC_FIREBASE_API_KEY", "test-key");
  vi.stubEnv("BRIEFING_FIREBASE_UID", "service");
  vi.stubEnv("BRIEFING_FIREBASE_REFRESH_TOKEN", "test-refresh");
  vi.stubEnv("BRIEFING_APPROVED_UIDS", "familyA,familyB");
  expect([...approvedUids()]).toEqual(["familyA", "familyB"]);
  const good = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ user_id: "service", id_token: jwt("service") }),
  });
  expect(await briefingToken(good)).toBe(jwt("service"));
  good.mockResolvedValue({
    ok: true,
    json: async () => ({ user_id: "service", id_token: jwt("familyA") }),
  });
  await expect(briefingToken(good)).rejects.toThrow("mismatch");
  expect(() => familyRules(["service"], "service")).toThrow();
  expect(
    familyRules(["familyA"], "service").rules.reservations[".write"],
  ).not.toContain("service");
  expect(familyRules(["familyA"], "service").rules[".read"]).toBe(false);
});

it("does not silently re-enable if an opt-out wins the binding race", async () => {
  const store = memory(),
    device = sub();
  await deviceAction(store, keys, "enable", device);
  const id = deviceId(device, keys);
  store.bind = () => {
    store.remove(id);
    return false;
  };
  expect(
    await deviceAction(store, keys, "bind", device, undefined, {
      ownerUid: "familyA",
    }),
  ).toBe(404);
  expect(store.list()).toEqual({});
});

it("required mode refuses a non-approved client before reading the database or obtaining the service token", async () => {
  const { default: api } = await import("../api/briefing.js");
  vi.stubEnv("VITE_DEVICE_ACCESS_MODE", "required");
  vi.stubEnv("CRON_SECRET", "x".repeat(36));
  vi.stubEnv("VITE_FIREBASE_DATABASE_URL", "https://example.invalid");
  vi.stubEnv("VITE_FSWC_FIREBASE_API_KEY", "test-key");
  vi.stubEnv("BRIEFING_FIREBASE_UID", "service");
  vi.stubEnv("BRIEFING_APPROVED_UIDS", "familyA");
  const fetcher = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ users: [{ localId: "outsider" }] }),
  });
  vi.stubGlobal("fetch", fetcher);
  const res = {
    status: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
    end: vi.fn(),
    json: vi.fn(),
  };
  await api(
    {
      method: "POST",
      headers: {
        origin: "https://example.invalid",
        host: "example.invalid",
        "content-type": "application/json",
        authorization: "Bearer " + jwt("outsider"),
      },
      body: { action: "enable", subscription: sub() },
    },
    res,
  );
  expect(res.status).toHaveBeenLastCalledWith(403);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toContain("accounts:lookup");
  vi.unstubAllGlobals();
});

it("transitional enrollment phase keeps legacy status available if identity validation is unavailable", async () => {
  const { default: api } = await import("../api/briefing.js");
  vi.stubEnv("VITE_DEVICE_ACCESS_MODE", "enroll");
  vi.stubEnv("CRON_SECRET", "x".repeat(36));
  vi.stubEnv("VITE_FIREBASE_DATABASE_URL", "https://example.invalid");
  vi.stubEnv("VITE_FSWC_FIREBASE_API_KEY", "test-key");
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new Error("temporary identity failure"))
    .mockResolvedValue({ ok: true, json: async () => null });
  vi.stubGlobal("fetch", fetcher);
  const res = {
    status: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
    end: vi.fn(),
    json: vi.fn(),
  };
  await api(
    {
      method: "POST",
      headers: {
        origin: "https://example.invalid",
        host: "example.invalid",
        "content-type": "application/json",
        authorization: "Bearer " + jwt("familyA"),
      },
      body: { action: "status", subscription: sub() },
    },
    res,
  );
  expect(res.status).toHaveBeenLastCalledWith(404);
  expect(fetcher).toHaveBeenCalledTimes(2);
  vi.unstubAllGlobals();
});
