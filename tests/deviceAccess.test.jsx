import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import App from "../src/App.jsx";

const mocks = vi.hoisted(() => ({
  authCallback: null,
  dashboardError: null,
  auth: {},
  enroll: vi.fn(),
  getAuth: vi.fn(),
  subscribe: vi.fn(),
  useReservations: vi.fn(),
}));

vi.mock("firebase/auth", () => ({
  getAuth: mocks.getAuth,
  onAuthStateChanged: mocks.subscribe,
  setPersistence: vi.fn(),
  signInAnonymously: mocks.enroll,
  connectAuthEmulator: vi.fn(),
  browserLocalPersistence: {},
}));

vi.mock("../src/firebase/firebaseClient.js", () => ({
  default: {},
  db: {},
  missingFirebaseKeys: [],
  isFirebaseConfigured: true,
  initializationError: null,
}));

vi.mock("../src/hooks/useReservations.js", () => ({
  useReservations: mocks.useReservations,
}));

const sampleUid = "ApprovedBrowserUID";

beforeEach(() => {
  mocks.dashboardError = null;
  mocks.authCallback = null;
  mocks.auth.currentUser = null;
  mocks.auth.authStateReady = async () => {};
  mocks.getAuth.mockReturnValue(mocks.auth);
  mocks.subscribe.mockImplementation((auth, callback) => {
    mocks.authCallback = callback;
    callback(auth.currentUser);
    return () => {};
  });
  mocks.useReservations.mockImplementation(() => ({
    reservations: {},
    error: mocks.dashboardError,
    loaded: false,
  }));
  mocks.enroll.mockResolvedValue({
    user: { uid: sampleUid, isAnonymous: true },
  });
  history.replaceState({}, "", "/");
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("family browser access", () => {
  it("keeps dashboard behavior unchanged when optional enrollment is added", () => {
    vi.stubEnv("VITE_DEVICE_ACCESS_MODE", "enroll");
    render(<App />);
    expect(mocks.useReservations).toHaveBeenCalled();
    expect(mocks.getAuth).not.toHaveBeenCalled();
  });

  it("shows registration only, registers after a tap, and copies the UID", async () => {
    vi.stubEnv("VITE_DEVICE_ACCESS_MODE", "enroll");
    history.replaceState({}, "", "/?register-device=1");
    const clipboard = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: clipboard },
      configurable: true,
    });
    render(<App />);
    expect(mocks.useReservations).not.toHaveBeenCalled();
    expect(mocks.enroll).not.toHaveBeenCalled();
    fireEvent.click(
      await screen.findByRole("button", { name: "이 브라우저 등록하기" }),
    );
    expect((await screen.findByLabelText("등록번호")).value).toBe(sampleUid);
    fireEvent.click(screen.getByRole("button", { name: "등록번호 복사" }));
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith(sampleUid));
    expect(mocks.useReservations).not.toHaveBeenCalled();
  });

  it("does not subscribe to reservations without a session in required mode", async () => {
    vi.stubEnv("VITE_DEVICE_ACCESS_MODE", "required");
    render(<App />);
    expect(
      (await screen.findByRole("button", { name: "이 브라우저 등록하기" }))
        .disabled,
    ).toBe(false);
    expect(mocks.useReservations).not.toHaveBeenCalled();
  });

  it("uses a returning browser session without a repeated signup", () => {
    vi.stubEnv("VITE_DEVICE_ACCESS_MODE", "required");
    mocks.auth.currentUser = { uid: sampleUid, isAnonymous: true };
    render(<App />);
    expect(mocks.useReservations).toHaveBeenCalled();
    expect(mocks.enroll).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("heading", { name: "가족 기기 등록" }),
    ).toBeNull();
  });

  it("guides an authenticated but unapproved browser back to registration", () => {
    vi.stubEnv("VITE_DEVICE_ACCESS_MODE", "required");
    mocks.auth.currentUser = { uid: sampleUid, isAnonymous: true };
    mocks.dashboardError = { code: "PERMISSION_DENIED" };
    render(<App />);
    expect(screen.getByLabelText("등록번호").value).toBe(sampleUid);
  });

  it("rejects a misspelled mode instead of falling back to a legacy dashboard", () => {
    vi.stubEnv("VITE_DEVICE_ACCESS_MODE", "require");
    render(<App />);
    expect(screen.getByRole("alert").textContent).toContain("등록 설정");
    expect(mocks.useReservations).not.toHaveBeenCalled();
  });
});
