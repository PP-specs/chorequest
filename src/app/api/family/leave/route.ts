import { NextResponse } from "next/server";
import {
  clearHouseholdCookie,
  clearPrimaryProfileCookie,
  clearSessionCookie,
} from "@/lib/api-helpers";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  clearPrimaryProfileCookie(res);
  return clearHouseholdCookie(res);
}
