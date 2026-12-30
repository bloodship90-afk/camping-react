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
  it("keeps the ordinary URL usable while automatically enrolling in the background", async () => {
    vi.stubEnv("VITE_DEVICE_ACCESS_MODE", "enroll");
    render(<App />);
    expect(mocks.useReservations).toHaveBeenCalled();
    await waitFor(() => expect(mocks.enroll).toHaveBeenCalledTimes(1));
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

  it("automatically enrolls on the same URL before querying in required mode", async () => {
    vi.stubEnv("VITE_DEVICE_ACCESS_MODE", "required");
    let finish;
    mocks.enroll.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<App />);
    expect(mocks.useReservations).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.enroll).toHaveBeenCalledTimes(1));
    expect(mocks.useReservations).not.toHaveBeenCalled();
    finish({ user: { uid: sampleUid, isAnonymous: true } });
    await waitFor(() => expect(mocks.useReservations).toHaveBeenCalled());
  });

  it("keeps ordinary dashboard usable if background enrollment fails", async () => {
    vi.stubEnv("VITE_DEVICE_ACCESS_MODE", "enroll");
    mocks.enroll.mockRejectedValueOnce(new Error("network"));
    render(<App />);
    await waitFor(() => expect(mocks.enroll).toHaveBeenCalledTimes(1));
    expect(mocks.useReservations).toHaveBeenCalled();
  });

  it("fails closed in required mode if signup fails", async () => {
    vi.stubEnv("VITE_DEVICE_ACCESS_MODE", "required");
    mocks.enroll.mockRejectedValueOnce(new Error("network"));
    render(<App />);
    await screen.findByRole("alert");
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
  it("shows only the current device suffix in the installed app without navigating or copying", async () => {
    vi.stubEnv("VITE_DEVICE_ACCESS_MODE", "required");
    mocks.auth.currentUser = { uid: sampleUid, isAnonymous: true };
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "관리 메뉴" }));
    fireEvent.click(
      screen.getByRole("button", { name: "이 기기 등록번호 확인" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("status", { name: "기기 확인번호" }).textContent,
      ).toContain(sampleUid.slice(-10)),
    );
    expect(
      screen.getByRole("status", { name: "기기 확인번호" }).textContent,
    ).not.toContain(sampleUid);
    expect(window.location.pathname).toBe("/");
    expect(mocks.enroll).not.toHaveBeenCalled();
  });
});
