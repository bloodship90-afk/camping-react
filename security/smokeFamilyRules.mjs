import assert from "node:assert/strict";
import { createMockUserToken } from "@firebase/util";

// Only the local, isolated demo-project emulator. No production endpoint.
const projectId = "demo-fswc-cutover";
const namespace = projectId + "-default-rtdb";
const family = "FamilyTestA",
  outsider = "OutsideTest",
  service = "BriefingServiceTest";
async function request(
  path,
  uid = null,
  method = "GET",
  data = undefined,
  headers = {},
) {
  const url = new URL("http://127.0.0.1:9000/" + path + ".json");
  url.searchParams.set("ns", namespace);
  if (uid)
    url.searchParams.set("auth", createMockUserToken({ sub: uid }, projectId));
  return fetch(url, {
    method,
    body: JSON.stringify(data),
    headers: { "Content-Type": "application/json", ...headers },
    signal: AbortSignal.timeout(5000),
  });
}
async function allowed(path, uid, method, data, headers) {
  const res = await request(path, uid, method, data, headers);
  assert.equal(
    res.status,
    200,
    "expected allowance for " + path + " and " + uid,
  );
  return res;
}
async function denied(path, uid, method, data) {
  const res = await request(path, uid, method, data);
  assert.ok(
    [401, 403].includes(res.status),
    "expected denial for " + path + " and " + uid + ", got " + res.status,
  );
}
const data = {
  fakeReservation: { name: "Synthetic reservation", status: "active" },
};
await allowed("reservations", family, "PUT", data);
assert.deepEqual(await (await allowed("reservations", family)).json(), data);
const tag = (
  await allowed("reservations", family, "GET", undefined, {
    "X-Firebase-ETag": "true",
  })
).headers.get("etag");
assert.ok(tag);
await allowed(
  "reservations",
  family,
  "PUT",
  { fakeReservation: { ...data.fakeReservation, status: "cancelled" } },
  { "if-match": tag },
);
assert.equal(
  await (await allowed("reservations/fakeReservation/status", service)).json(),
  "cancelled",
);
await denied("reservations", service, "PUT", data);
await allowed("briefingSubscriptions/fake", service, "PUT", {
  sealed: "synthetic",
});
assert.equal(
  await (await allowed("briefingSubscriptions/fake/sealed", service)).json(),
  "synthetic",
);
for (const uid of [outsider, null]) {
  await denied("reservations", uid);
  await denied("reservations", uid, "PUT", data);
}
for (const uid of [family, outsider, null]) {
  await denied("briefingSubscriptions", uid);
  await denied("briefingSubscriptions/fake", uid, "PUT", { sealed: "bad" });
}
for (const uid of [family, outsider, service, null]) {
  await denied("", uid);
  await denied("other", uid, "PUT", true);
}
console.log(
  "Isolated demo emulator: approved family read/write and ETag whole-path save; service reservation read-only and subscription read/write; others denied.",
);
