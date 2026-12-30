import { useEffect, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { enrollDevice, getDeviceAuth } from "../firebase/deviceAuth.js";
import { bindExistingPush } from "../utils/pushClient.js";

export function DeviceRegistration({ uid, loading, error, create }) {
  const [copied, setCopied] = useState(false);
  const code = useRef(null);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(uid);
      setCopied(true);
    } catch {
      code.current?.focus();
      code.current?.select();
      setCopied(false);
    }
  }

  return (
    <main className="device-registration">
      <div className="device-registration__card">
        <h1>가족 기기 등록</h1>
        <p>평소 현황판을 보는 브라우저에서 한 번만 등록해 주세요.</p>
        {uid ? (
          <>
            <p>등록번호를 복사해서 현황판 관리자에게 카톡으로 보내 주세요.</p>
            <label htmlFor="device-registration-code">등록번호</label>
            <input
              id="device-registration-code"
              ref={code}
              type="text"
              readOnly
              value={uid}
              autoComplete="off"
              spellCheck="false"
            />
            <button type="button" onClick={copyCode}>
              등록번호 복사
            </button>
            <p aria-live="polite">
              {copied
                ? "복사했어요."
                : "복사되지 않으면 번호를 길게 눌러 복사해 주세요."}
            </p>
            <p>
              승인 안내를 받은 뒤 같은 브라우저에서 현황판을 다시 열어 주세요.
            </p>
            <a href={window.location.pathname}>현황판 열기</a>
          </>
        ) : (
          <button type="button" disabled={loading} onClick={create}>
            {loading ? "확인 중…" : "이 브라우저 등록하기"}
          </button>
        )}
        {error && (
          <p role="alert">
            등록을 완료하지 못했어요. 시크릿 모드가 아닌 평소 브라우저에서 다시
            시도해 주세요. 계속 안 되면 현황판 관리자에게 알려 주세요.
          </p>
        )}
      </div>
    </main>
  );
}

// During rollout the ordinary dashboard must remain available even if automatic
// enrollment fails. Creating an anonymous identity does NOT approve it.
export function AutoEnrollDuringTransition({ children }) {
  useEffect(() => {
    try {
      enrollDevice(getDeviceAuth())
        .then((user) => bindExistingPush(user))
        .catch(() => {});
    } catch {
      // The existing public dashboard remains usable while enrollment is staged.
    }
  }, []);
  return children;
}

export default function DeviceAccessGate({ enrollmentOnly, children }) {
  const [state, setState] = useState({
    loading: true,
    uid: null,
    error: false,
  });
  const auth = useRef(null);

  useEffect(() => {
    let unsubscribe;
    let active = true;
    let hadUser = false;
    try {
      auth.current = getDeviceAuth();
      unsubscribe = onAuthStateChanged(
        auth.current,
        (user) => {
          if (!active) return;
          if (user || enrollmentOnly || hadUser)
            setState({
              loading: false,
              uid: user?.isAnonymous ? user.uid : null,
              error: !user ? hadUser : !user.isAnonymous,
            });
          if (user) hadUser = true;
        },
        () => {
          if (active) setState({ loading: false, uid: null, error: true });
        },
      );
      if (!enrollmentOnly)
        enrollDevice(auth.current)
          .then((user) => {
            if (active) {
              hadUser = true;
              setState({ loading: false, uid: user.uid, error: false });
              bindExistingPush(user).catch(() => {});
            }
          })
          .catch(() => {
            if (active) setState({ loading: false, uid: null, error: true });
          });
    } catch {
      setState({ loading: false, uid: null, error: true });
    }
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [enrollmentOnly]);

  async function create() {
    if (!auth.current) return;
    setState({ loading: true, uid: null, error: false });
    try {
      const user = await enrollDevice(auth.current);
      setState({ loading: false, uid: user.uid, error: false });
    } catch {
      setState({ loading: false, uid: null, error: true });
    }
  }

  if (state.uid && !enrollmentOnly) return children(state.uid);
  return <DeviceRegistration key={state.uid} {...state} create={create} />;
}
