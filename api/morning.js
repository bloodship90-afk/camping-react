import { makeStore, serverKeys } from "../server/briefingStore.js";
import { sendMorning } from "../server/push.js";
import {
  approvedUids,
  briefingToken,
  secureBriefing,
} from "../server/briefingAuth.js";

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
  try {
    const enforced = secureBriefing();
    const approved = enforced ? approvedUids() : null;
    const result = await sendMorning(
      makeStore(
        process.env.VITE_FIREBASE_DATABASE_URL,
        enforced ? await briefingToken() : null,
      ),
      serverKeys(secret),
      undefined,
      approved,
    );
    return res.status(result.failed ? 502 : 200).json(result);
  } catch {
    return res.status(502).json({ ok: false });
  }
}
