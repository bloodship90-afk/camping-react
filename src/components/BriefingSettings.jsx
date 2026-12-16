import { useEffect, useRef, useState } from "react";
import { briefing } from "../utils/briefing.js";
import {
  appleMobile,
  isStandalone,
  pushSupported,
  pushStatus,
  enablePush,
  disablePush,
  testPush,
} from "../utils/pushClient.js";
import "./BriefingSettings.css";

export default function BriefingSettings({
  prompt,
  clearPrompt,
  reservations,
  onClose,
}) {
  const dialog = useRef(null);
  const [installed, setInstalled] = useState(isStandalone);
  const [publicKey, setPublicKey] = useState(null);
  const [enabled, setEnabled] = useState(false);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const needsHome = appleMobile() && !installed;
  const supported = !needsHome && pushSupported();
  const preview = reservations && briefing(reservations);
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    const onInstalled = () => setInstalled(true);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("appinstalled", onInstalled);
      el.close();
    };
  }, []);
  useEffect(() => {
    let live = true;
    if (!supported) {
      setBusy(false);
      return;
    }
    pushStatus()
      .then((status) => {
        if (!live) return;
        setPublicKey(status.publicKey);
        setEnabled(status.enabled);
      })
      .catch(() => {
        if (live)
          setReason("알림 등록을 확인하지 못했습니다. 다시 시도해 주세요.");
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [supported]);
  async function act(action) {
    setBusy(true);
    setReason("");
    setMessage("");
    try {
      if (action === "install") {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice.outcome === "accepted") setInstalled(true);
        clearPrompt();
      } else if (action === "test") {
        await testPush();
        setMessage("이 기기로 시험 알림을 보냈습니다.");
      } else if (enabled) {
        await disablePush();
        setEnabled(false);
        setMessage("이 기기에서 알림을 껐습니다.");
      } else {
        await enablePush(publicKey);
        setEnabled(true);
        setMessage("매일 오전 8시대에 이 기기로 보내 드립니다.");
      }
    } catch (error) {
      setReason(
        /[가-힣]/.test(error.message)
          ? error.message
          : "설정을 마치지 못했습니다. 알림 권한과 인터넷 연결을 확인해 주세요.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className="briefing"
      ref={dialog}
      aria-labelledby="briefing-title"
      onCancel={onClose}
    >
      <div className="briefing-head">
        <h2 id="briefing-title">아침 브리핑</h2>
        <button type="button" onClick={onClose}>
          닫기
        </button>
      </div>
      <p>매일 오전 8시대 · 한국 시간</p>
      {preview && (
        <div className="briefing-preview">
          <div>
            <img src="/camp-192.png" alt="" width="32" height="32" />
            <strong>{preview.title}</strong>
          </div>
          <p>{preview.body}</p>
        </div>
      )}
      {!installed && (
        <section>
          <h3>홈 화면에 설치</h3>
          {needsHome ? (
            <p>
              iPhone과 iPad에서는 Safari의 공유 메뉴에서 ‘홈 화면에 추가’를
              선택하세요. ‘웹 앱으로 열기’가 보이면 켜고, 추가한 아이콘으로 열어
              알림을 허용하세요.
            </p>
          ) : prompt ? (
            <button
              className="briefing-action"
              disabled={busy}
              onClick={() => act("install")}
            >
              앱 설치
            </button>
          ) : (
            <p>
              Chrome 또는 Edge의 메뉴에서 ‘앱 설치’나 ‘홈 화면에 추가’를
              선택하세요. 이미 설치했다면 홈 화면의 아이콘으로 여세요.
            </p>
          )}
        </section>
      )}
      {!needsHome && (
        <section>
          <h3>이 기기 알림{enabled ? " · 켜짐" : ""}</h3>
          {!supported ? (
            <p>
              이 브라우저에서는 푸시 알림을 사용할 수 없습니다. 최신 Chrome이나
              iOS 16.4 이상 홈 화면 앱에서 열어 주세요.
            </p>
          ) : !publicKey ? (
            !reason && (
              <p>
                {busy
                  ? "알림 설정 확인 중…"
                  : "아침 알림을 준비하고 있습니다. 지금은 위에서 오늘의 브리핑을 확인할 수 있습니다."}
              </p>
            )
          ) : Notification.permission === "denied" ? (
            <p>
              기기 설정에서 포레스트소울 또는 이 사이트의 알림을 허용한 뒤 다시
              열어 주세요.
            </p>
          ) : (
            <div className="briefing-actions">
              {enabled && (
                <button
                  className="briefing-action"
                  disabled={busy}
                  onClick={() => act("test")}
                >
                  시험 알림 받기
                </button>
              )}
              <button
                className={enabled ? "" : "briefing-action"}
                disabled={busy || (!enabled && !preview)}
                onClick={() => act("toggle")}
              >
                {busy ? "확인 중…" : enabled ? "알림 끄기" : "알림 켜기"}
              </button>
            </div>
          )}
        </section>
      )}
      {reason && <p role="alert">{reason}</p>}
      {message && <p role="status">{message}</p>}
    </dialog>
  );
}
