import { dateStr, getCheckoutDate, getWeekDates } from "./dateUtils.js";
import { fields } from "./reservationModel.js";
import { inWeek } from "./reservationUtils.js";
import { ALL_SITES } from "../constants/sites.js";

export function koreaDate(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function briefing(raw, today = koreaDate()) {
  const days = getWeekDates(0, today);
  const week = Object.values(raw || {})
    .map(fields)
    .filter((r) => r.status === "active" && inWeek(r, days));
  const arrivals = week.filter((r) => r.checkin === today);
  const continuing = week.filter(
    (r) => r.checkin < today && dateStr(getCheckoutDate(r)) > today,
  );
  const line = (label, rows) => {
    const sites = ALL_SITES.filter((site) => rows.some((r) => r.site === site));
    return (
      label +
      (rows.length ? " " + rows.length + "팀 · " + sites.join(", ") : " 없음")
    );
  };
  const weekLine = "이번 주 예약 " + week.length + "팀";
  return {
    title:
      "포레스트소울 · " + today.slice(5).replace("-", "/") + " 아침 브리핑",
    body: [
      weekLine,
      line("오늘 입실", arrivals),
      line("연박", continuing),
    ].join("\n"),
    date: today,
  };
}
