import { NextResponse } from "next/server";
import { clearHouseholdCookie, clearSessionCookie } from "@/lib/api-helpers";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return clearHouseholdCookie(res);
}
