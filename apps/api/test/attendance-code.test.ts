import { describe, expect, it } from "vitest";
import {
  codeForWindow,
  currentCode,
  newSessionSecret,
  verifyCode,
  windowAt,
} from "../src/lib/attendanceCode";

const SECRET = "test-secret";
const INTERVAL = 15;

describe("attendance codes", () => {
  it("is deterministic per window and 6 digits", () => {
    const code = codeForWindow(SECRET, 12345);
    expect(code).toMatch(/^\d{6}$/);
    expect(codeForWindow(SECRET, 12345)).toBe(code);
  });

  it("rotates between windows and differs across secrets", () => {
    expect(codeForWindow(SECRET, 1)).not.toBe(codeForWindow(SECRET, 2));
    expect(codeForWindow(SECRET, 1)).not.toBe(codeForWindow(newSessionSecret(), 1));
  });

  it("computes remaining seconds within the window", () => {
    const nowMs = 1_000_000 * 1000 + 5_000; // 5s into a window
    const { code, secondsRemaining } = currentCode(SECRET, nowMs, INTERVAL);
    expect(code).toBe(codeForWindow(SECRET, windowAt(nowMs, INTERVAL)));
    expect(secondsRemaining).toBeGreaterThan(0);
    expect(secondsRemaining).toBeLessThanOrEqual(INTERVAL);
  });

  it("accepts the current and previous window, rejects older ones", () => {
    const nowMs = 987_654_321_000;
    const window = windowAt(nowMs, INTERVAL);
    expect(verifyCode(SECRET, codeForWindow(SECRET, window), nowMs, INTERVAL)).toBe(true);
    expect(verifyCode(SECRET, codeForWindow(SECRET, window - 1), nowMs, INTERVAL)).toBe(true);
    expect(verifyCode(SECRET, codeForWindow(SECRET, window - 2), nowMs, INTERVAL)).toBe(false);
    expect(verifyCode(SECRET, codeForWindow(SECRET, window + 2), nowMs, INTERVAL)).toBe(false);
  });

  it("tolerates whitespace, rejects malformed input", () => {
    const nowMs = Date.now();
    const window = windowAt(nowMs, INTERVAL);
    const code = codeForWindow(SECRET, window);
    expect(verifyCode(SECRET, ` ${code.slice(0, 3)} ${code.slice(3)} `, nowMs, INTERVAL)).toBe(
      true,
    );
    expect(verifyCode(SECRET, "abc123", nowMs, INTERVAL)).toBe(false);
    expect(verifyCode(SECRET, "12345", nowMs, INTERVAL)).toBe(false);
    expect(verifyCode(SECRET, "", nowMs, INTERVAL)).toBe(false);
  });
});
