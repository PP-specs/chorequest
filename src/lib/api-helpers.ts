import { NextResponse } from "next/server";
import { getDb } from "@/db";
import type { Household, Profile } from "@/db/types";
import {
  getSession,
  HOUSEHOLD_COOKIE_NAME,
  PRIMARY_PROFILE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  signHouseholdToken,
  signPrimaryProfileToken,
  signSessionToken,
  type SessionPayload,
} from "@/lib/auth";
import {
  EconomyError,
  getHouseholdById,
  getProfileById,
} from "@/lib/economy";

export interface AuthContext {
  household: Household;
  profile: Profile;
  session: SessionPayload;
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof EconomyError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error("API error:", err);
  return NextResponse.json(
    { error: "Internal server error" },
    { status: 500 }
  );
}

export async function getAuthContext(): Promise<AuthContext | null> {
  const session = await getSession();
  if (!session) return null;

  const db = await getDb();
  const household = await getHouseholdById(db, session.householdId);
  if (!household) return null;

  const profile = await getProfileById(db, household.id, session.profileId);
  if (!profile || profile.role !== session.role) return null;

  return { household, profile, session };
}

export async function requireAuth(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) {
    throw new EconomyError("Please select a profile to continue", 401);
  }
  return ctx;
}

export async function requireParent(): Promise<AuthContext> {
  const ctx = await requireAuth();
  if (ctx.profile.role !== "PARENT") {
    throw new EconomyError("Family PIN authorization required", 403);
  }
  return ctx;
}

export function attachSessionCookie(
  response: NextResponse,
  payload: Omit<SessionPayload, "exp">
): NextResponse {
  const token = signSessionToken(payload);
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return response;
}

export function clearSessionCookie(response: NextResponse): NextResponse {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

export function attachHouseholdCookie(
  response: NextResponse,
  householdId: number
): NextResponse {
  const token = signHouseholdToken(householdId);
  response.cookies.set(HOUSEHOLD_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return response;
}

export function clearHouseholdCookie(response: NextResponse): NextResponse {
  response.cookies.set(HOUSEHOLD_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

export function attachPrimaryProfileCookie(
  response: NextResponse,
  householdId: number,
  profileId: number
): NextResponse {
  const token = signPrimaryProfileToken(householdId, profileId);
  response.cookies.set(PRIMARY_PROFILE_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return response;
}

export function clearPrimaryProfileCookie(response: NextResponse): NextResponse {
  response.cookies.set(PRIMARY_PROFILE_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

export function sanitizeHousehold(h: Household) {
  return {
    id: h.id,
    name: h.name,
    icon: h.icon || "🏆",
    family_code: h.family_code,
    currency_code: h.currency_code,
    currency_symbol: h.currency_symbol,
    rate_credits: h.rate_credits,
    rate_money_minor: h.rate_money_minor,
    min_cashout_credits: h.min_cashout_credits ?? 100,
    investment_bonus_enabled: h.investment_bonus_enabled ? 1 : 0,
    investment_bonus_bps: h.investment_bonus_bps ?? 200,
    investment_bonus_interval_days: h.investment_bonus_interval_days ?? 1,
    timezone: h.timezone,
    created_at: h.created_at,
  };
}
