import { it, expect } from "vitest";
import { briefing, koreaDate } from "../src/utils/briefing.js";
import { reservation } from "./fixtures.js";

it("uses Korea's calendar when the server is still on the previous date", () => {
  expect(koreaDate(new Date("2026-12-31T23:07:00Z"))).toBe("2027-01-01");
});
it("counts stays once and separates check-ins, stayovers and departing teams in site order", () => {
  const today = "2026-12-17";
  const at = (site, checkin = today, nights = 1, status = "active") =>
    reservation({ checkin, nights, site, status });
  const result = briefing(
    {
      one: at("C3", today, 3),
      two: at("A2"),
      three: at("B1", "2026-12-13", 2),
      ongoing: at("C4", "2026-12-15", 4),
      leaving: at("B3", "2026-12-16", 1),
      leftBefore: at("A3", "2026-12-13"),
      tomorrow: at("C1", "2026-12-18"),
      cancelled: at("C2", today, 1, "cancelled"),
      invalid: at("A8"),
      nextWeek: at("A1", "2026-12-21"),
    },
    today,
  );
  expect(result.body).toBe(
    "이번 주 예약 6팀\n오늘 입실 2팀 · A2, C3\n연박 1팀 · C4",
  );
  expect(JSON.stringify(result)).not.toMatch(/홍길동|010-|R1|성인|명/);
});
it("distinguishes empty days from an empty week, including a Sunday and a year boundary", () => {
  expect(
    briefing({ a: reservation({ checkin: "2026-12-30" }) }, "2027-01-03").body,
  ).toBe("이번 주 예약 1팀\n오늘 입실 없음\n연박 없음");
  expect(briefing({}, "2026-12-21").body).toBe(
    "이번 주 예약 0팀\n오늘 입실 없음\n연박 없음",
  );
});
