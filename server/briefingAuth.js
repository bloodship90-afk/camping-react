// Server-only Firebase identity; never expose the refresh token to a client.
const uidPattern = /^[A-Za-z0-9_-]{1,128}$/;
const project = "fswc-2f9e2";
const apiKey = () => process.env.VITE_FSWC_FIREBASE_API_KEY;
const tokenClaims = (token) => {
  if (typeof token !== "string" || token.length > 8192) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const p = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return p.aud === project &&
      p.iss === "https://securetoken.google.com/" + project &&
      typeof p.sub === "string" &&
      uidPattern.test(p.sub) &&
      Number(p.exp) > Date.now() / 1000
      ? p
      : null;
  } catch {
    return null;
  }
};

export function secureBriefing() {
  return process.env.VITE_DEVICE_ACCESS_MODE === "required";
}

export function approvedUids() {
  const ids = (process.env.BRIEFING_APPROVED_UIDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const service = process.env.BRIEFING_FIREBASE_UID;
  if (
    !ids.length ||
    !uidPattern.test(service || "") ||
    ids.some((id) => !uidPattern.test(id) || id === service)
  )
    throw new Error("Briefing access list unavailable");
  return new Set(ids);
}

// accounts:lookup validates the token on Google's server. The local claims
// check alone is not accepted as authentication.
export async function callerUid(authorization, request = fetch) {
  const token = /^Bearer ([A-Za-z0-9._-]+)$/.exec(authorization || "")?.[1];
  const claims = tokenClaims(token);
  if (!claims || !apiKey()) return null;
  const res = await request(
    "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" +
      encodeURIComponent(apiKey()),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: token }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!res.ok) return null;
  const users = (await res.json()).users;
  if (
    !Array.isArray(users) ||
    users.length !== 1 ||
    users[0].disabled ||
    users[0].localId !== claims.sub
  )
    return null;
  return claims.sub;
}

// A dedicated anonymous device identity, not an administrator credential.
// Rules grant it only reservation reads and the briefing subscription path.
export async function briefingToken(request = fetch) {
  const refresh = process.env.BRIEFING_FIREBASE_REFRESH_TOKEN;
  const uid = process.env.BRIEFING_FIREBASE_UID;
  if (!refresh || !apiKey() || !uidPattern.test(uid || ""))
    throw new Error("Briefing service identity unavailable");
  const res = await request(
    "https://securetoken.googleapis.com/v1/token?key=" +
      encodeURIComponent(apiKey()),
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refresh,
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!res.ok) throw new Error("Briefing service sign-in failed");
  const result = await res.json();
  const claims = tokenClaims(result.id_token);
  if (result.user_id !== uid || claims?.sub !== uid)
    throw new Error("Briefing service identity mismatch");
  return result.id_token;
}
