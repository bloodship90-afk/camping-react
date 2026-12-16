import { makeStore, serverKeys } from "../server/briefingStore.js";
import { sendMorning } from "../server/push.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  const secret = process.env.CRON_SECRET;
  if (
    req.method !== "GET" ||
    !secret ||
    secret.length < 32 ||
    req.headers.authorization !== "Bearer " + secret
  )
    return res.status(401).end();
  if (process.env.VITE_DEVICE_ACCESS_MODE === "required")
    return res.status(503).end();
  try {
    const result = await sendMorning(
      makeStore(process.env.VITE_FIREBASE_DATABASE_URL),
      serverKeys(secret),
    );
    return res.status(result.failed ? 502 : 200).json(result);
  } catch {
    return res.status(502).json({ ok: false });
  }
}
