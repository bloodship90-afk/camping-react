import { afterEach, expect, it, vi } from "vitest";
import {
  bindExistingPush,
  disablePush,
  enablePush,
  pushStatus,
  startBriefing,
  testPush,
} from "../src/utils/pushClient.js";

afterEach(() => vi.unstubAllGlobals());
const publicKey = "B" + "A".repeat(86);

function browser(permission) {
  const requestPermission = vi.fn().mockResolvedValue(permission);
  vi.stubGlobal("Notification", { permission, requestPermission });
  const unsubscribe = vi.fn().mockResolvedValue(true);
  const subscription = { endpoint: "test", options: {}, unsubscribe };
  const pushManager = {
    getSubscription: vi.fn().mockResolvedValue(subscription),
    subscribe: vi.fn().mockResolvedValue(subscription),
  };
  const register = vi.fn().mockResolvedValue({ active: true, pushManager });
  vi.stubGlobal("navigator", { serviceWorker: { register } });
  const actions = [];
  const fetch = vi.fn(async (path, options) => {
    if (options.method === "POST")
      actions.push(JSON.parse(options.body).action);
    return {
      ok: true,
      json: async () => ({ ok: true, publicKey }),
    };
  });
  vi.stubGlobal("fetch", fetch);
  return { actions, fetch, requestPermission, unsubscribe, pushManager };
}

it("does not ask permission or enroll when a family member opens the dashboard", async () => {
  const b = browser("default");
  startBriefing();
  expect(b.requestPermission).not.toHaveBeenCalled();
  expect(b.fetch).not.toHaveBeenCalled();
  expect(b.pushManager.subscribe).not.toHaveBeenCalled();
  expect(await pushStatus()).toEqual({ publicKey, enabled: false });
  expect(b.actions).toEqual([]);
  expect(b.requestPermission).not.toHaveBeenCalled();
});

it("does not offer push enrollment until the server is ready", async () => {
  const b = browser("default");
  b.fetch.mockResolvedValueOnce({ status: 503, ok: false });
  expect(await pushStatus()).toEqual({ publicKey: null, enabled: false });
  expect(b.requestPermission).not.toHaveBeenCalled();
  expect(b.actions).toEqual([]);
});

it("only changes registration on explicit opt-in and opt-out", async () => {
  const b = browser("granted");
  expect(await pushStatus()).toEqual({ publicKey, enabled: true });
  expect(b.actions).toEqual(["status"]);
  await enablePush(publicKey);
  await testPush();
  await disablePush();
  expect(b.actions).toEqual(["status", "enable", "test", "disable"]);
  expect(b.unsubscribe).toHaveBeenCalledOnce();
  expect(b.requestPermission).toHaveBeenCalledOnce();
});

it("leaves a denied device alone", async () => {
  const b = browser("denied");
  await expect(enablePush(publicKey)).rejects.toThrow("허용");
  expect(b.fetch).not.toHaveBeenCalled();
  expect(b.pushManager.subscribe).not.toHaveBeenCalled();
});

it("binds only a local existing push subscription after anonymous enrollment", async () => {
  const b = browser("granted");
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("PushManager", function () {});
  const user = {
    isAnonymous: true,
    getIdToken: vi.fn().mockResolvedValue("synthetic-id-token"),
  };
  expect(await bindExistingPush(user)).toBe(true);
  expect(b.actions).toEqual(["bind"]);
  expect(b.fetch.mock.calls[0][1].headers.Authorization).toBe(
    "Bearer synthetic-id-token",
  );
  expect(b.requestPermission).not.toHaveBeenCalled();
  expect(b.pushManager.subscribe).not.toHaveBeenCalled();
  b.pushManager.getSubscription.mockResolvedValue(null);
  expect(await bindExistingPush(user)).toBe(false);
  expect(b.actions).toEqual(["bind"]);
});
