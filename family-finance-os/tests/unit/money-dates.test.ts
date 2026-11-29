import { describe, expect, it } from "vitest";
import { allocateEvenly, mulRate, parseMajorToMinor, ratioBps, sumMinor } from "@/lib/core/money";
import { addMonths, parseFlexibleDate, todayIL } from "@/lib/core/dates";
import { normalizeMerchant } from "@/lib/core/normalize";

describe("money — integer minor units only", () => {
  it("parses Israeli formats without float error", () => {
    expect(parseMajorToMinor("1,234.56")).toBe(123456);
    expect(parseMajorToMinor("0.1")).toBe(10);
    expect(parseMajorToMinor("₪ 45")).toBe(4500);
    expect(parseMajorToMinor("120.00-")).toBe(-12000);
    expect(parseMajorToMinor("(50.5)")).toBe(-5050);
    expect(() => parseMajorToMinor("abc")).toThrow();
  });
  it("0.1 + 0.2 is exactly 0.3 in minor units", () => {
    expect(sumMinor([parseMajorToMinor("0.1"), parseMajorToMinor("0.2")])).toBe(30);
  });
  it("rejects non-integer minor values", () => {
    expect(() => sumMinor([1.5])).toThrow();
  });
  it("allocates without losing an agora", () => {
    const parts = allocateEvenly(10000, 3);
    expect(parts).toEqual([3334, 3333, 3333]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(10000);
  });
  it("applies rates with banker's rounding", () => {
    expect(mulRate(-1000, "1.15")).toBe(-1150);
    expect(mulRate(5, "0.5")).toBe(2); // 2.5 → 2 (half-even)
    expect(ratioBps(750, 1000)).toBe(7500);
    expect(ratioBps(1, 0)).toBeNull();
  });
});

describe("dates — calendar dates in Asia/Jerusalem", () => {
  it("today in Jerusalem differs from UTC near midnight", () => {
    expect(todayIL(new Date("2026-11-29T22:30:00Z"))).toBe("2026-11-30");
  });
  it("month arithmetic clamps to end of month", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-11-01", 1, 10)).toBe("2026-12-10");
  });
  it("parses dd/mm/yyyy", () => {
    expect(parseFlexibleDate("05/11/2026")).toBe("2026-11-05");
    expect(parseFlexibleDate("5.11.26")).toBe("2026-11-05");
    expect(() => parseFlexibleDate("31/02/2026")).toThrow();
  });
  it("normalizes merchant names", () => {
    expect(normalizeMerchant("שופרסל דיל #123 רעננה")).toBe("שופרסל דיל רעננה");
  });
});
