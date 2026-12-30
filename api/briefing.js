import { makeStore, serverKeys } from "../server/briefingStore.js";
import { deviceAction } from "../server/push.js";
import {
  approvedUids,
  briefingToken,
  callerUid,
  secureBriefing,
} from "../server/briefingAuth.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  const secret = process.env.CRON_SECRET;
  const db = process.env.VITE_FIREBASE_DATABASE_URL;
  if (!secret || secret.length < 32 || !db) {
    return res.status(503).json({ ready: false });
  }
  const keys = serverKeys(secret);
  const enforced = secureBriefing();
  if (req.method === "GET") {
    if (enforced) {
      try {
        approvedUids();
        if (!process.env.BRIEFING_FIREBASE_REFRESH_TOKEN) throw new Error();
      } catch {
        return res.status(503).json({ ready: false });
      }
    }
    return res.status(200).json({ publicKey: keys.vapidDetails.publicKey });
  }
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
    const authorization = req.headers.authorization;
    let ownerUid = null;
    if (authorization) {
      try {
        ownerUid = await callerUid(authorization);
      } catch (error) {
        if (enforced || action === "bind") throw error;
        // In the still-public enrollment phase, a temporary Identity Toolkit
        // outage must not break existing opt-in/status/test/disable behavior.
      }
    }
    if ((enforced || action === "bind") && !ownerUid)
      return res.status(403).end();
    if (enforced && !approvedUids().has(ownerUid)) return res.status(403).end();
    const status = await deviceAction(
      makeStore(db, enforced ? await briefingToken() : null),
      keys,
      action,
      subscription,
      undefined,
      { ownerUid, enforced },
    );
    return res.status(status).json({ ok: status === 200 });
  } catch {
    return res.status(502).json({ ok: false });
  }
}
