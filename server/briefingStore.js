import {
  createCipheriv,
  createDecipheriv,
  createECDH,
  createHmac,
  hkdfSync,
  randomBytes,
} from "node:crypto";

// Only sealed subscriptions leave the server. Reservation records are read-only here.
export function serverKeys(secret) {
  if (!secret || secret.length < 32) throw new Error("Missing briefing secret");
  const key = (purpose) =>
    Buffer.from(hkdfSync("sha256", secret, "camping-briefing-v1", purpose, 32));
  const privateKey = key("vapid");
  const curve = createECDH("prime256v1");
  curve.setPrivateKey(privateKey);
  return {
    vapidDetails: {
      subject: "https://camping-react.vercel.app",
      publicKey: curve.getPublicKey().toString("base64url"),
      privateKey: privateKey.toString("base64url"),
    },
    encryption: key("encryption"),
    index: key("index"),
  };
}

export function safeSubscription(value) {
  try {
    const {
      endpoint,
      keys: { p256dh, auth },
    } = value;
    if (typeof endpoint !== "string" || endpoint.length > 2048) return null;
    const url = new URL(endpoint);
    if (
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password ||
      url.hash ||
      url.href !== endpoint
    )
      return null;
    const host = url.hostname;
    if (
      !(
        host === "fcm.googleapis.com" ||
        host === "web.push.apple.com" ||
        host === "updates.push.services.mozilla.com" ||
        host.endsWith(".notify.windows.com")
      )
    )
      return null;
    if (
      typeof p256dh !== "string" ||
      typeof auth !== "string" ||
      !/^B[A-Za-z0-9_-]{86}$/.test(p256dh) ||
      !/^[A-Za-z0-9_-]{22}$/.test(auth)
    )
      return null;
    return { endpoint, keys: { p256dh, auth } };
  } catch {
    return null;
  }
}

export function deviceId(sub, keys) {
  return createHmac("sha256", keys.index)
    .update(sub.endpoint)
    .update("\0")
    .update(sub.keys.auth)
    .digest("hex");
}
export function seal(sub, keys) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keys.encryption, iv);
  const cipherText = Buffer.concat([
    cipher.update(JSON.stringify(sub)),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), cipherText]).toString(
    "base64url",
  );
}
export function unseal(value, id, keys) {
  if (typeof value !== "string" || value.length > 5000) return null;
  try {
    const buf = Buffer.from(value, "base64url");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      keys.encryption,
      buf.subarray(0, 12),
    );
    decipher.setAuthTag(buf.subarray(12, 28));
    const sub = safeSubscription(
      JSON.parse(
        Buffer.concat([
          decipher.update(buf.subarray(28)),
          decipher.final(),
        ]).toString(),
      ),
    );
    return sub && deviceId(sub, keys) === id ? sub : null;
  } catch {
    return null;
  }
}

export function makeStore(dbUrl) {
  const base = new URL(dbUrl);
  if (base.protocol !== "https:") throw new Error("Invalid database URL");
  const request = async (path, method = "GET", value, headers = {}) => {
    const res = await fetch(new URL("/" + path + ".json", base), {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(value),
      cache: "no-store",
      signal: AbortSignal.timeout(9000),
    });
    if (res.status === 412) return null;
    if (!res.ok) throw new Error("Briefing storage unavailable");
    return res;
  };
  const group = "briefingSubscriptions";
  const read = async (path) => (await request(path)).json();
  return {
    reservations: () => read("reservations"),
    list: () => read(group),
    get: (id) => read(group + "/" + id),
    save: (id, sealed) => request(group + "/" + id + "/sealed", "PUT", sealed),
    remove: (id) => request(group + "/" + id, "DELETE"),
    // Conditional writes prevent duplicate deliveries from concurrent cron requests.
    async claim(id, date) {
      const path = group + "/" + id + "/lastSent";
      const res = await request(path, "GET", undefined, {
        "X-Firebase-ETag": "true",
      });
      if ((await res.json()) === date) return false;
      return !!(await request(path, "PUT", date, {
        "if-match": res.headers.get("etag"),
      }));
    },
    release: (id) => request(group + "/" + id + "/lastSent", "DELETE"),
  };
}
