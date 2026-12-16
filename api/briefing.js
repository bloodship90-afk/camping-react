import { makeStore, serverKeys } from "../server/briefingStore.js";
import { deviceAction } from "../server/push.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  const secret = process.env.CRON_SECRET;
  const db = process.env.VITE_FIREBASE_DATABASE_URL;
  if (
    !secret ||
    secret.length < 32 ||
    !db ||
    process.env.VITE_DEVICE_ACCESS_MODE === "required"
  ) {
    return res.status(503).json({ ready: false });
  }
  const keys = serverKeys(secret);
  if (req.method === "GET")
    return res.status(200).json({ publicKey: keys.vapidDetails.publicKey });
  if (req.method !== "POST") return res.status(405).end();
  if (
    req.headers.origin !== "https://" + req.headers.host ||
    !req.headers["content-type"]?.startsWith("application/json")
  )
    return res.status(403).end();
  if (Number(req.headers["content-length"]) > 5000)
    return res.status(413).end();
  try {
    const { action, subscription } = req.body || {};
    const status = await deviceAction(
      makeStore(db),
      keys,
      action,
      subscription,
    );
    return res.status(status).json({ ok: status === 200 });
  } catch {
    return res.status(502).json({ ok: false });
  }
}
