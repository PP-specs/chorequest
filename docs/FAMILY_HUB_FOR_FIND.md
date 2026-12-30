# Shared Family Code Integration Guide (For the **Find** Dev Agent)

> Give this file directly to the **Find** developer agent as full context on how to connect **Find** to the shared ChoreQuest Family Code system.

---

## 1. Overview

**ChoreQuest** is the Family Identity Hub for all apps in this ecosystem (`Find`, `Nudge`, `Patch`, etc.).

- **Production Hub Base URL:** `https://chorequest-olive.vercel.app`
- **External API Prefix:** `/api/ext/v1`
- **Family Code Format:** `CQ-XXXX-XXXX` (existing codes stay valid forever)
  - The hub normalizes user input automatically: lowercase, missing hyphens, spaces, bare 8-char codes (`7K4M9P2X`), and `FAM-XXXX-XXXX` aliases all work.
- **App Identifier (`appId`):** Use `"find"` consistently on every call.
- **Auth Mechanism:** Explicit `Authorization: Bearer cq_app_...` opaque token (no cookies, no CSRF issues, safe to call from browser **or** via a Vercel serverless proxy).

### What Is Shared (and What Is NOT)
- **Shared:** `household` (`id`, `name`, `icon`, `family_code`, `timezone`), `profiles` (`id`, `name`, `role: "PARENT" | "KID"`, `avatar_emoji`, `color_theme`, `particle_theme`), 4-digit Parent PIN verification, and optional app-scoped JSON state sync (`connected_app_data`, isolated per `appId` + `profileId`).
- **NEVER exposed to Find:** `pin_hash`, passkeys, ChoreQuest credit balances, ledger history, messages, or check-in photos.

---

## 2. TypeScript Types

```ts
export interface FamilyHousehold {
  id: number;
  name: string;
  icon: string;
  family_code: string;
  timezone: string;
}

export interface FamilyProfile {
  id: number;
  name: string;
  role: "PARENT" | "KID";
  avatar_emoji: string;
  color_theme: string;        // e.g. "indigo" | "gold" | "emerald" | "sunset" | "cyber" | "ocean" | "amethyst" | "crimson"
  particle_theme: string | null;
}

export interface JoinFamilyResponse {
  token: string;              // Opaque bearer token: "cq_app_..." — store locally
  appId: string;              // "find"
  version: string;            // Pass back as ?v= on GET /family to get 204 when unchanged
  household: FamilyHousehold;
  profiles: FamilyProfile[];
}

export interface RefreshFamilyResponse {
  appId: string;
  version: string;
  household: FamilyHousehold;
  profiles: FamilyProfile[];
}

export interface VerifyPinResponse {
  ok: true;
  role: "PARENT" | "KID";
  profileId: number | null;
}

export interface AppDataGetResponse<T = unknown> {
  appId: string;
  profileId: number;
  key: string;
  version: number;            // 0 if nothing stored yet
  updatedAt: string | null;
  payload: T | null;
}
```

---

## 3. API Endpoints

Base URL: `https://chorequest-olive.vercel.app/api/ext/v1`

### 3.1 Join a Family (`POST /family/join`)
No auth header required (unless optional `FAMILY_HUB_APP_KEYS` is configured on ChoreQuest — in which case pass `X-Family-App-Key`).

```json
// Request
{
  "familyCode": "CQ-7K4M-9P2X",
  "appId": "find",
  "deviceLabel": "Find on iPhone"
}

// 200 Response
{
  "token": "cq_app_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "appId": "find",
  "version": "AbCd1234EfGh5678",
  "household": {
    "id": 1,
    "name": "Priydarshi Family",
    "icon": "🏆",
    "family_code": "CQ-7K4M-9P2X",
    "timezone": "Asia/Kolkata"
  },
  "profiles": [
    {
      "id": 1,
      "name": "Mom",
      "role": "PARENT",
      "avatar_emoji": "👩‍💼",
      "color_theme": "indigo",
      "particle_theme": null
    },
    {
      "id": 2,
      "name": "Aarav",
      "role": "KID",
      "avatar_emoji": "🚀",
      "color_theme": "gold",
      "particle_theme": null
    }
  ]
}
```

Errors:
- `400` — missing/invalid `familyCode` or `appId`
- `404` — no family found for that code

---

### 3.2 Refresh Family Roster (`GET /family?v=<version>`)
Requires `Authorization: Bearer <token>`.

- **`204 No Content`** if `?v=` matches current `version` (zero body bytes — **always pass `v`** to save Vercel transfer quota!).
- **`200 OK`** with `{ appId, version, household, profiles }` if anything changed.
- **`401 Unauthorized`** if the token was **revoked** by a parent inside ChoreQuest (`Parent → Family → Connected Apps`). Clear local token & prompt to re-link with Family Code.

---

### 3.3 Disconnect / Logout (`DELETE /family`)
Requires `Authorization: Bearer <token>`. Revokes the token immediately on ChoreQuest.

```json
// 200 Response
{ "ok": true }
```

---

### 3.4 Verify 4-Digit Family / Parent PIN (`POST /pin/verify`)
Requires `Authorization: Bearer <token>`.

```json
// Request (profileId is optional; defaults to unified household Parent PIN)
{
  "pin": "1234",
  "profileId": 1
}

// 200 Response
{ "ok": true, "role": "PARENT", "profileId": 1 }
```

Errors:
- `400` — PIN is not exactly 4 digits
- `401` — Incorrect PIN
- `429` — Rate limited (5 failed attempts per 60 seconds; show wait message)

---

### 3.5 Optional App-Scoped Cloud Sync (`GET` / `PUT` / `DELETE` `/app-data`)
Requires `Authorization: Bearer <token>`.
Strictly isolated to `(household_id, app_id="find", profileId, key)`.
**Max payload size:** `512 KB` per `(profileId, key)` — **do NOT store raw base64 photos here!**

- **Pull:** `GET /app-data?profileId=2&key=items&sinceVersion=3`
  - Returns `204` if unchanged (`sinceVersion === row.version`).
  - Returns `200` with `{ appId, profileId, key, version, updatedAt, payload }` (`version: 0, payload: null` if empty).
- **Push:** `PUT /app-data`
  ```json
  {
    "profileId": 2,
    "key": "items",
    "payload": { "places": [] },
    "baseVersion": 3
  }
  ```
  - Returns `200` with `{ ok: true, appId, profileId, key, version: 4, updatedAt }`.
  - Returns `409` `{ error, currentVersion }` if another device updated it first (pull latest, merge, retry).
  - Returns `413` if serialized JSON exceeds `512 KB`.
- **Delete:** `DELETE /app-data?profileId=2&key=items`

---

## 4. Recommended Client Helper (Copy-Paste Ready)

```ts
// familyHubClient.ts (works in both vanilla JS and React/Next.js)
const HUB_URL = "https://chorequest-olive.vercel.app/api/ext/v1";
const APP_ID = "find";
const STORAGE_KEY = "find_family_session_v1";

export function loadFamilySession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveFamilySession(session) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

export function clearFamilySession() {
  localStorage.removeItem(STORAGE_KEY);
}

export function guessDeviceLabel() {
  const ua = navigator.userAgent || "";
  if (/iPhone/i.test(ua)) return "Find on iPhone";
  if (/iPad/i.test(ua)) return "Find on iPad";
  if (/Android/i.test(ua)) return "Find on Android";
  return "Find on Desktop";
}

export async function joinFamily(familyCode) {
  const res = await fetch(`${HUB_URL}/family/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      familyCode: String(familyCode || "").trim(),
      appId: APP_ID,
      deviceLabel: guessDeviceLabel(),
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || "Could not join family");
  saveFamilySession(json);
  return json;
}

export async function refreshFamily() {
  const session = loadFamilySession();
  if (!session?.token) return null;

  const qs = session.version ? `?v=${encodeURIComponent(session.version)}` : "";
  const res = await fetch(`${HUB_URL}/family${qs}`, {
    headers: { Authorization: `Bearer ${session.token}` },
  });

  if (res.status === 204) return session; // Unchanged — saved bandwidth!
  if (res.status === 401) {
    clearFamilySession();
    return null; // Revoked from ChoreQuest Parent -> Family
  }
  if (!res.ok) return session; // Keep cached session if temporarily offline

  const data = await res.json();
  const updated = { ...session, ...data };
  saveFamilySession(updated);
  return updated;
}

export async function verifyFamilyPin(pin, profileId) {
  const session = loadFamilySession();
  if (!session?.token) throw new Error("Not linked to a family");

  const res = await fetch(`${HUB_URL}/pin/verify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify({ pin, profileId }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || "PIN check failed");
  return json;
}

export async function disconnectFamily() {
  const session = loadFamilySession();
  if (session?.token) {
    await fetch(`${HUB_URL}/family`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${session.token}` },
    }).catch(() => {});
  }
  clearFamilySession();
}

export async function pullAppData(profileId, key = "state", sinceVersion = null) {
  const session = loadFamilySession();
  if (!session?.token) throw new Error("Not linked to a family");

  const params = new URLSearchParams({ profileId: String(profileId), key });
  if (sinceVersion !== null) params.set("sinceVersion", String(sinceVersion));

  const res = await fetch(`${HUB_URL}/app-data?${params}`, {
    headers: { Authorization: `Bearer ${session.token}` },
  });
  if (res.status === 204) return { unchanged: true };
  if (res.status === 401) {
    clearFamilySession();
    throw new Error("Family link was revoked. Please re-enter your Family Code.");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || "Failed to load synced data");
  return { unchanged: false, ...json };
}

export async function pushAppData(profileId, payload, key = "state", baseVersion = null) {
  const session = loadFamilySession();
  if (!session?.token) throw new Error("Not linked to a family");

  const res = await fetch(`${HUB_URL}/app-data`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify({ profileId, key, payload, baseVersion }),
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 409) {
    return { conflict: true, currentVersion: json.currentVersion, error: json.error };
  }
  if (!res.ok) throw new Error(json.error || "Failed to save synced data");
  return { conflict: false, ...json };
}
```

---

## 5. UX Flow Checklist for **Find**

1. **First Launch / Unlinked State:**
   - Show a clean **"Enter Family Code"** input (placeholder `CQ-7K4M-9P2X`).
   - Hint: *"Find your Family Code in ChoreQuest under Switch Accounts or Parent → Family."*
   - Link button calls `joinFamily(code)`.
2. **Profile Picker Screen:**
   - Render `household.icon + household.name` and member cards (`profile.avatar_emoji`, `profile.name`, `role` badge).
   - Optionally remember the user's primary profile on that device.
   - **If user taps a `PARENT` profile:** prompt for the 4-digit PIN and call `verifyFamilyPin(pin, profile.id)` before unlocking parent views.
   - **If user taps a `KID` profile:** enter directly (or optionally allow switching via a small Switch Profile button).
3. **Background Refresh (Bandwidth-Friendly):**
   - Call `refreshFamily()` **only** on app startup/focus (never inside `setInterval`).
   - If `refreshFamily()` returns `null` (revoked from ChoreQuest), return to the Family Code screen cleanly.
4. **Offline Support:**
   - Keep the last `household` + `profiles` + app data cached in `localStorage` / `IndexedDB` so **Find** still opens cleanly offline.
5. **Theme Match (Optional Bonus):**
   - Map `profile.color_theme` (`indigo`, `gold`, `emerald`, `sunset`, `cyber`, `ocean`, `amethyst`, `crimson`) to Find's accent palette for a cohesive family experience.

---

## 6. Quick `curl` Smoke Test

```bash
# 1) Join family
curl -sS -X POST https://chorequest-olive.vercel.app/api/ext/v1/family/join \
  -H "Content-Type: application/json" \
  -d '{"familyCode":"CQ-XXXX-XXXX","appId":"find","deviceLabel":"curl test"}'

# 2) Refresh with version (expect HTTP 204 when unchanged)
curl -i "https://chorequest-olive.vercel.app/api/ext/v1/family?v=<VERSION>" \
  -H "Authorization: Bearer <TOKEN>"

# 3) Verify 4-digit Parent PIN
curl -sS -X POST https://chorequest-olive.vercel.app/api/ext/v1/pin/verify \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"pin":"1234"}'

# 4) Disconnect (revoke token)
curl -sS -X DELETE https://chorequest-olive.vercel.app/api/ext/v1/family \
  -H "Authorization: Bearer <TOKEN>"
```

---

## 7. Security & Env Vars (Optional Hardening)

Everything works immediately with **zero** extra env vars on ChoreQuest. Later, if you want to lock it down further on Vercel (`chorequest` project settings):

- `FAMILY_HUB_ALLOWED_ORIGINS`: comma-separated exact origins (e.g. `https://find-app.vercel.app,https://nudge.vercel.app`). `localhost` / `127.0.0.1` remain allowed in dev.
- `FAMILY_HUB_APP_KEYS`: comma-separated server-to-server secrets (e.g. `find:super-secret-key,nudge:other-secret`). If set, put a thin `/api/family` serverless proxy inside **Find** that adds `X-Family-App-Key` so the key is never exposed in browser JS.
