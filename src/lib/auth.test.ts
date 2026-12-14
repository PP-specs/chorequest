import { describe, expect, it } from "vitest";
import {
  hashPin,
  signPrimaryProfileToken,
  signSessionToken,
  verifyPin,
  verifyPrimaryProfileToken,
  verifySessionToken,
} from "@/lib/auth";

describe("PIN & Session Security", () => {
  it("hashes and verifies 4-digit PINs safely", () => {
    const hash = hashPin("4829");
    expect(verifyPin("4829", hash)).toBe(true);
    expect(verifyPin("0000", hash)).toBe(false);
    expect(verifyPin("abc", hash)).toBe(false);
  });

  it("rejects invalid PIN format", () => {
    expect(() => hashPin("123")).toThrow();
    expect(() => hashPin("12a4")).toThrow();
  });

  it("signs and verifies session tokens and rejects tampered tokens", () => {
    const token = signSessionToken({
      householdId: 1,
      profileId: 2,
      role: "PARENT",
    });
    const verified = verifySessionToken(token);
    expect(verified?.profileId).toBe(2);
    expect(verified?.role).toBe("PARENT");

    const tampered = `${token.slice(0, -3)}xxx`;
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it("signs and verifies primary device profile tokens and rejects tampered tokens", () => {
    const token = signPrimaryProfileToken(12, 34);
    expect(verifyPrimaryProfileToken(token)).toEqual({
      householdId: 12,
      profileId: 34,
    });
    expect(verifyPrimaryProfileToken(`${token}x`)).toBeNull();
  });
});
