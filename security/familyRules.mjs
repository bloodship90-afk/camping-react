// The exact verified allowlist must match BRIEFING_APPROVED_UIDS in Vercel.
// Do not infer approved devices from all Authentication users.
const uidPattern = /^[A-Za-z0-9_-]{1,128}$/;

export function familyRules(ids, serviceUid) {
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    !uidPattern.test(serviceUid || "") ||
    ids.some(
      (id) =>
        typeof id !== "string" || !uidPattern.test(id) || id === serviceUid,
    )
  )
    throw new Error(
      "A verified family list and distinct server UID are required.",
    );
  const member =
    "(" +
    [...new Set(ids)].map((uid) => "auth.uid === '" + uid + "'").join(" || ") +
    ")";
  const server = "auth.uid === '" + serviceUid + "'";
  return {
    rules: {
      ".read": false,
      ".write": false,
      reservations: {
        ".read": "auth != null && (" + member + " || " + server + ")",
        ".write": "auth != null && " + member,
      },
      briefingSubscriptions: {
        ".read": "auth != null && " + server,
        ".write": "auth != null && " + server,
      },
    },
  };
}
