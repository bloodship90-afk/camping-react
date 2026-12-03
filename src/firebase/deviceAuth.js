import {
  browserLocalPersistence,
  connectAuthEmulator,
  getAuth,
  setPersistence,
  signInAnonymously,
} from "firebase/auth";
import app from "./firebaseClient.js";

let configuredAuth;
let enrollment;

export function getDeviceAuth() {
  if (!app) throw new Error("Firebase 설정을 확인해 주세요.");
  if (!configuredAuth) {
    const auth = getAuth(app);
    if (
      import.meta.env.DEV &&
      import.meta.env.VITE_USE_FIREBASE_EMULATOR === "true"
    )
      connectAuthEmulator(auth, "http://127.0.0.1:9099", {
        disableWarnings: true,
      });
    configuredAuth = auth;
  }
  return configuredAuth;
}

async function enroll(auth) {
  await auth.authStateReady();
  if (auth.currentUser?.isAnonymous) return auth.currentUser;
  if (auth.currentUser)
    throw new Error(
      "이 브라우저에 다른 인증 세션이 있어 자동 등록하지 않았습니다.",
    );
  // A failure to persist must not hand out a code that will vanish on reload.
  await setPersistence(auth, browserLocalPersistence);
  return (await signInAnonymously(auth)).user;
}

export function enrollDevice(auth) {
  if (enrollment) return enrollment;
  // Serialize enrollment between same-origin tabs where Web Locks is supported.
  const start = () => enroll(auth);
  enrollment = (
    globalThis.navigator?.locks
      ? navigator.locks.request("forest-soul-device-enrollment", start)
      : start()
  ).finally(() => {
    enrollment = undefined;
  });
  return enrollment;
}

export function normalizeDeviceAccessMode(value) {
  if (value === "enroll" || value === "required") return value;
  if (!value || value === "legacy") return "legacy";
  // Refuse typos rather than accidentally treating a protected build as legacy.
  return "invalid";
}

export function isPermissionDenied(error) {
  return /permission[_ -]?denied/i.test(error?.code || error?.message || "");
}
