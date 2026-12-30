import { initializeApp, getApps } from "firebase/app";
import { getDatabase, connectDatabaseEmulator } from "firebase/database";
const existingConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
// New web config is an atomic group. Never mix Firebase credentials
// from an unrelated project with FSWC's existing Realtime Database.
const fswcWebConfig = {
  apiKey: import.meta.env.VITE_FSWC_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FSWC_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FSWC_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FSWC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FSWC_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FSWC_FIREBASE_APP_ID,
};
const usingFswcWebConfig = Object.values(fswcWebConfig).some(Boolean);
const config = usingFswcWebConfig
  ? { ...fswcWebConfig, databaseURL: existingConfig.databaseURL }
  : existingConfig;
export const missingFirebaseKeys = [
  "apiKey",
  "databaseURL",
  "projectId",
  "appId",
]
  .filter((k) => !config[k])
  .map(
    (k) =>
      ({
        apiKey: "VITE_FIREBASE_API_KEY",
        databaseURL: "VITE_FIREBASE_DATABASE_URL",
        projectId: "VITE_FIREBASE_PROJECT_ID",
        appId: "VITE_FIREBASE_APP_ID",
      })[k],
  );
let app = null,
  db = null,
  initializationError = null;
if (!missingFirebaseKeys.length)
  try {
    const url = new URL(config.databaseURL);
    if (
      usingFswcWebConfig &&
      (Object.values(fswcWebConfig).some((value) => !value) ||
        config.projectId !== "fswc-2f9e2" ||
        config.authDomain !== "fswc-2f9e2.firebaseapp.com" ||
        url.hostname !==
          "fswc-2f9e2-default-rtdb.asia-southeast1.firebasedatabase.app")
    )
      throw new Error("FSWC 웹 앱 인증 설정을 확인해 주세요.");
    if (url.protocol !== "https:")
      throw new Error("Firebase Database URL은 https 주소여야 합니다.");
    app = getApps()[0] || initializeApp(config);
    db = getDatabase(app);
    // Explicit development-only emulator setting; production builds cannot use it.
    if (
      import.meta.env.DEV &&
      import.meta.env.VITE_USE_FIREBASE_EMULATOR === "true"
    )
      connectDatabaseEmulator(db, "127.0.0.1", 9000);
  } catch (error) {
    initializationError = error;
    db = null;
  }
export const isFirebaseConfigured = !!db;
export { db, initializationError };
export default app;
