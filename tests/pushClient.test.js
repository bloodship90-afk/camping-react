import { afterEach, expect, it, vi } from "vitest";
import {
  disablePush,
  enablePush,
  pushStatus,
  startBriefing,
  testPush,
} from "../src/utils/pushClient.js";

afterEach(() => vi.unstubAllGlobals());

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
      json: async () => ({ ok: true, publicKey: "B" + "A".repeat(86) }),
    };
  });
  vi.stubGlobal("fetch", fetch);
  return { actions, fetch, requestPermission, unsubscribe, pushManager };
}

it("does not ask permission or enroll when a family member opens the dashboard", async () => {
  const b = browser("default");
  startBriefing();
  expect(await pushStatus()).toBe(false);
  expect(b.requestPermission).not.toHaveBeenCalled();
  expect(b.fetch).not.toHaveBeenCalled();
  expect(b.pushManager.subscribe).not.toHaveBeenCalled();
});

it("only changes registration on explicit opt-in and opt-out", async () => {
  const b = browser("granted");
  expect(await pushStatus()).toBe(true);
  expect(b.actions).toEqual(["status"]);
  await enablePush();
  await testPush();
  await disablePush();
  expect(b.actions).toEqual(["status", "enable", "test", "disable"]);
  expect(b.unsubscribe).toHaveBeenCalledOnce();
  expect(b.requestPermission).toHaveBeenCalledOnce();
});

it("leaves a denied device alone", async () => {
  const b = browser("denied");
  await expect(enablePush()).rejects.toThrow("허용");
  expect(b.fetch).not.toHaveBeenCalled();
  expect(b.pushManager.subscribe).not.toHaveBeenCalled();
});
