import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Rotating attendance codes, TOTP-style: HMAC-SHA256(secret, timeWindow)
 * truncated to 6 digits. The code changes every `intervalSeconds` and
 * verification accepts one previous window for clock skew and typing time —
 * so a code is worthless roughly half a minute after it appears, which is
 * the property that makes forwarding it out of the hall impractical
 * (proposal §5.1: "expires faster than it can be forwarded").
 */

export const DEFAULT_INTERVAL_SECONDS = 15;

export function newSessionSecret(): string {
  return randomBytes(32).toString("hex");
}

export function windowAt(nowMs: number, intervalSeconds: number): number {
  return Math.floor(nowMs / 1000 / intervalSeconds);
}

export function codeForWindow(secret: string, window: number): string {
  const digest = createHmac("sha256", secret).update(String(window)).digest();
  // Dynamic truncation as in RFC 4226.
  const offset = digest[digest.length - 1]! & 0x0f;
  const value =
    ((digest[offset]! & 0x7f) << 24) |
    (digest[offset + 1]! << 16) |
    (digest[offset + 2]! << 8) |
    digest[offset + 3]!;
  return String(value % 1_000_000).padStart(6, "0");
}

export function currentCode(
  secret: string,
  nowMs: number,
  intervalSeconds: number,
): { code: string; secondsRemaining: number } {
  const window = windowAt(nowMs, intervalSeconds);
  const windowEndMs = (window + 1) * intervalSeconds * 1000;
  return {
    code: codeForWindow(secret, window),
    secondsRemaining: Math.max(1, Math.ceil((windowEndMs - nowMs) / 1000)),
  };
}

export function verifyCode(
  secret: string,
  submitted: string,
  nowMs: number,
  intervalSeconds: number,
  skewWindows = 1,
): boolean {
  const cleaned = submitted.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleaned)) return false;
  const submittedBuffer = Buffer.from(cleaned);
  const window = windowAt(nowMs, intervalSeconds);
  for (let w = window; w >= window - skewWindows; w--) {
    const expected = Buffer.from(codeForWindow(secret, w));
    if (expected.length === submittedBuffer.length && timingSafeEqual(expected, submittedBuffer)) {
      return true;
    }
  }
  return false;
}
