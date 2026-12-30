import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  createClient,
  type Client,
  type InValue,
  type Transaction,
} from "@libsql/client";

export type SqlArg = InValue;

export interface RunResult {
  lastInsertRowid: number;
  rowsAffected: number;
}

export interface DbExecutor {
  readonly isTransaction: boolean;
  get<T = Record<string, unknown>>(
    sql: string,
    ...args: SqlArg[]
  ): Promise<T | undefined>;
  all<T = Record<string, unknown>>(
    sql: string,
    ...args: SqlArg[]
  ): Promise<T[]>;
  run(sql: string, ...args: SqlArg[]): Promise<RunResult>;
  exec(sql: string): Promise<void>;
}

export interface DbClient extends DbExecutor {
  readonly url: string;
  readonly client: Client;
  close(): void;
}

const FAMILY_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateFamilyCode(): string {
  let part1 = "";
  let part2 = "";
  for (let i = 0; i < 4; i++) {
    part1 += FAMILY_CODE_CHARS[crypto.randomInt(FAMILY_CODE_CHARS.length)];
    part2 += FAMILY_CODE_CHARS[crypto.randomInt(FAMILY_CODE_CHARS.length)];
  }
  return `CQ-${part1}-${part2}`;
}

export function normalizeFamilyCode(input: string): string {
  const cleaned = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleaned.startsWith("CQ") && cleaned.length === 10) {
    return `CQ-${cleaned.slice(2, 6)}-${cleaned.slice(6, 10)}`;
  }
  if (cleaned.startsWith("FAM") && cleaned.length === 11) {
    return `CQ-${cleaned.slice(3, 7)}-${cleaned.slice(7, 11)}`;
  }
  if (cleaned.length === 8) {
    return `CQ-${cleaned.slice(0, 4)}-${cleaned.slice(4, 8)}`;
  }
  return input.trim().toUpperCase();
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS households (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🏆',
  family_code TEXT UNIQUE,
  currency_code TEXT NOT NULL DEFAULT 'INR',
  currency_symbol TEXT NOT NULL DEFAULT '₹',
  rate_credits INTEGER NOT NULL DEFAULT 100 CHECK (rate_credits > 0),
  rate_money_minor INTEGER NOT NULL DEFAULT 5000 CHECK (rate_money_minor > 0),
  min_cashout_credits INTEGER NOT NULL DEFAULT 100 CHECK (min_cashout_credits > 0),
  investment_bonus_enabled INTEGER NOT NULL DEFAULT 0,
  investment_bonus_bps INTEGER NOT NULL DEFAULT 200 CHECK (investment_bonus_bps >= 0),
  investment_bonus_interval_days INTEGER NOT NULL DEFAULT 1 CHECK (investment_bonus_interval_days > 0),
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  parent_pin_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('PARENT', 'KID')),
  avatar_emoji TEXT NOT NULL DEFAULT '🧒',
  color_theme TEXT NOT NULL DEFAULT 'indigo',
  particle_theme TEXT,
  bank_skin TEXT NOT NULL DEFAULT 'none',
  bank_motion TEXT NOT NULL DEFAULT 'none',
  bank_glow TEXT NOT NULL DEFAULT 'none',
  pinned_reward_id INTEGER REFERENCES rewards(id) ON DELETE SET NULL,
  pin_hash TEXT,
  bonus_muted_until TEXT,
  locked_credits INTEGER NOT NULL DEFAULT 0,
  full_safe_locked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS quests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '⭐',
  category TEXT NOT NULL CHECK (category IN ('HABIT', 'CHORE')),
  credit_reward INTEGER NOT NULL CHECK (credit_reward > 0),
  verification_mode TEXT NOT NULL CHECK (verification_mode IN ('AUTO_TRUST', 'PARENT_APPROVAL')),
  scope TEXT NOT NULL CHECK (scope IN ('PERSONAL', 'HOUSEHOLD_SHARED')),
  cadence TEXT NOT NULL CHECK (cadence IN ('DAILY', 'WEEKLY', 'ONE_TIME')),
  max_per_period INTEGER NOT NULL DEFAULT 1 CHECK (max_per_period > 0),
  assigned_kid_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  early_bird_cutoff TEXT,
  early_bird_bonus INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS quest_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  quest_id INTEGER NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
  kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  period_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('CREDITED', 'PENDING_APPROVAL', 'REJECTED', 'REVOKED')),
  credits_awarded INTEGER NOT NULL DEFAULT 0,
  early_bird_awarded INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  photos_json TEXT NOT NULL DEFAULT '[]',
  parent_note TEXT,
  logged_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  reviewed_at TEXT,
  reviewed_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  parent_reminded_at TEXT
);

CREATE TABLE IF NOT EXISTS bonus_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  reason TEXT,
  requested_credits INTEGER NOT NULL CHECK (requested_credits > 0),
  approved_credits INTEGER,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  parent_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  reviewed_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  parent_reminded_at TEXT
);

CREATE TABLE IF NOT EXISTS quest_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '⭐',
  category TEXT NOT NULL CHECK (category IN ('HABIT', 'CHORE')),
  suggested_cadence TEXT NOT NULL CHECK (suggested_cadence IN ('DAILY', 'WEEKLY', 'ONE_TIME')),
  suggested_scope TEXT NOT NULL CHECK (suggested_scope IN ('PERSONAL', 'HOUSEHOLD_SHARED')),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  created_quest_id INTEGER REFERENCES quests(id) ON DELETE SET NULL,
  parent_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  reviewed_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  parent_reminded_at TEXT
);

CREATE TABLE IF NOT EXISTS reward_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '🎁',
  suggested_credits INTEGER CHECK (suggested_credits IS NULL OR suggested_credits > 0),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  created_reward_id INTEGER REFERENCES rewards(id) ON DELETE SET NULL,
  parent_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  reviewed_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  parent_reminded_at TEXT
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  channel_type TEXT NOT NULL CHECK (channel_type IN ('GROUP', 'DIRECT')),
  recipient_id INTEGER REFERENCES profiles(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  photos_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS message_reactions (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (message_id, profile_id, emoji)
);

CREATE TABLE IF NOT EXISTS kid_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  parent_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  remaining_count INTEGER NOT NULL DEFAULT 0,
  event_at TEXT,
  lead_minutes INTEGER NOT NULL DEFAULT 0,
  remind_at TEXT NOT NULL DEFAULT '',
  repeat_rule TEXT NOT NULL DEFAULT 'NONE',
  repeat_days TEXT NOT NULL DEFAULT '',
  event_time TEXT,
  push_sent_at TEXT,
  dismissed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS streak_bonus_claims (
  kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  day_key TEXT NOT NULL,
  streak_days INTEGER NOT NULL,
  credits_awarded INTEGER NOT NULL,
  claimed_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (kid_id, day_key)
);

CREATE TABLE IF NOT EXISTS investment_bonus_claims (
  kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  day_key TEXT NOT NULL,
  base_savings_credits INTEGER NOT NULL,
  credits_awarded INTEGER NOT NULL,
  claimed_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (kid_id, day_key)
);

CREATE INDEX IF NOT EXISTS idx_kid_reminders_kid ON kid_reminders(kid_id, id DESC);

CREATE TABLE IF NOT EXISTS kid_credit_goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  period_type TEXT NOT NULL CHECK (period_type IN ('DAILY', 'WEEKLY', 'MONTHLY', 'CUSTOM')),
  target_credits INTEGER NOT NULL CHECK (target_credits > 0),
  start_day_key TEXT,
  end_day_key TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_kid_credit_goals_kid ON kid_credit_goals(kid_id, id DESC);

CREATE TABLE IF NOT EXISTS streak_pauses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  start_day_key TEXT NOT NULL,
  end_day_key TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('SICK', 'VACATION', 'EXAM', 'OTHER')),
  note TEXT NOT NULL DEFAULT '',
  created_by_parent_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_streak_pauses_kid ON streak_pauses(kid_id, end_day_key DESC);

CREATE TABLE IF NOT EXISTS passkey_credentials (
  id TEXT PRIMARY KEY,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports_json TEXT NOT NULL DEFAULT '[]',
  device_label TEXT NOT NULL DEFAULT 'Passkey Device',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_passkeys_profile ON passkey_credentials(household_id, profile_id);

CREATE TABLE IF NOT EXISTS connected_app_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  app_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT '',
  last_used_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_connected_app_tokens_hh ON connected_app_tokens(household_id, revoked_at);

CREATE TABLE IF NOT EXISTS connected_app_data (
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  app_id TEXT NOT NULL,
  data_key TEXT NOT NULL DEFAULT 'state',
  payload_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (household_id, profile_id, app_id, data_key)
);

CREATE INDEX IF NOT EXISTS idx_connected_app_data_lookup ON connected_app_data(household_id, app_id, profile_id);

CREATE TABLE IF NOT EXISTS webauthn_challenges (
  challenge TEXT PRIMARY KEY,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('REGISTER', 'AUTH')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '🎁',
  type TEXT NOT NULL CHECK (type IN ('ITEM_OR_PRIVILEGE', 'CASH_OUT')),
  credit_cost INTEGER NOT NULL CHECK (credit_cost > 0),
  stock INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  reward_id INTEGER NOT NULL REFERENCES rewards(id) ON DELETE RESTRICT,
  kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title_snapshot TEXT NOT NULL,
  icon_snapshot TEXT NOT NULL DEFAULT '🎁',
  type_snapshot TEXT NOT NULL CHECK (type_snapshot IN ('ITEM_OR_PRIVILEGE', 'CASH_OUT')),
  credit_cost_snapshot INTEGER NOT NULL CHECK (credit_cost_snapshot > 0),
  cash_value_snapshot INTEGER,
  status TEXT NOT NULL CHECK (status IN ('REQUESTED', 'PARENT_DELIVERED', 'RECEIVED_SETTLED', 'CANCELLED')),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  delivered_at TEXT,
  settled_at TEXT,
  settled_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS credit_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('EARN', 'REVOKE', 'ESCROW_HOLD', 'ESCROW_RELEASE_REFUND', 'ESCROW_SETTLE', 'MANUAL_ADJUST')),
  available_delta INTEGER NOT NULL,
  escrow_delta INTEGER NOT NULL,
  reference_type TEXT,
  reference_id INTEGER,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_quest_logs_lookup ON quest_logs(quest_id, period_key, status);
CREATE INDEX IF NOT EXISTS idx_quest_logs_kid ON quest_logs(kid_id, period_key, status);
CREATE INDEX IF NOT EXISTS idx_bonus_requests_kid ON bonus_requests(kid_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_quest_requests_kid ON quest_requests(kid_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_reward_requests_kid ON reward_requests(kid_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_lookup ON messages(household_id, channel_type, sender_id, recipient_id, id);
CREATE INDEX IF NOT EXISTS idx_redemptions_kid_status ON redemptions(kid_id, status);
CREATE INDEX IF NOT EXISTS idx_ledger_kid ON credit_ledger(kid_id, created_at);

CREATE TABLE IF NOT EXISTS message_reads (
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  channel_type TEXT NOT NULL CHECK (channel_type IN ('GROUP', 'DIRECT')),
  peer_id INTEGER NOT NULL DEFAULT 0,
  last_read_message_id INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (profile_id, channel_type, peer_id)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_push_subs_profile ON push_subscriptions(household_id, profile_id);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

async function ensureMigrations(db: DbExecutor): Promise<void> {
  const householdCols = await db.all<{ name: string }>(
    "PRAGMA table_info(households)"
  );
  if (!householdCols.some((c) => c.name === "icon")) {
    await db.exec(
      "ALTER TABLE households ADD COLUMN icon TEXT NOT NULL DEFAULT '🏆';"
    );
  }
  if (!householdCols.some((c) => c.name === "min_cashout_credits")) {
    await db.exec(
      "ALTER TABLE households ADD COLUMN min_cashout_credits INTEGER NOT NULL DEFAULT 100;"
    );
  }
  if (!householdCols.some((c) => c.name === "investment_bonus_enabled")) {
    await db.exec(
      "ALTER TABLE households ADD COLUMN investment_bonus_enabled INTEGER NOT NULL DEFAULT 0;"
    );
  }
  if (!householdCols.some((c) => c.name === "investment_bonus_bps")) {
    await db.exec(
      "ALTER TABLE households ADD COLUMN investment_bonus_bps INTEGER NOT NULL DEFAULT 200;"
    );
  }
  if (!householdCols.some((c) => c.name === "investment_bonus_interval_days")) {
    await db.exec(
      "ALTER TABLE households ADD COLUMN investment_bonus_interval_days INTEGER NOT NULL DEFAULT 1;"
    );
  }
  if (!householdCols.some((c) => c.name === "family_code")) {
    await db.exec("ALTER TABLE households ADD COLUMN family_code TEXT;");
  }
  await db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_households_family_code ON households(family_code);"
  );

  // Backfill unique family_code for any existing households
  const missingCodes = await db.all<{ id: number }>(
    "SELECT id FROM households WHERE family_code IS NULL OR family_code = ''"
  );
  for (const h of missingCodes) {
    let code = generateFamilyCode();
    while (
      await db.get("SELECT 1 FROM households WHERE family_code = ?", code)
    ) {
      code = generateFamilyCode();
    }
    await db.run("UPDATE households SET family_code = ? WHERE id = ?", code, h.id);
  }

  // Update seeded Fill Water Bottles daily cap to 3
  await db.exec(
    "UPDATE quests SET max_per_period = 3 WHERE title = 'Fill Water Bottles' AND max_per_period = 1;"
  );

  const cols = await db.all<{ name: string }>("PRAGMA table_info(profiles)");
  if (!cols.some((c) => c.name === "bonus_muted_until")) {
    await db.exec("ALTER TABLE profiles ADD COLUMN bonus_muted_until TEXT;");
  }
  if (!cols.some((c) => c.name === "particle_theme")) {
    await db.exec("ALTER TABLE profiles ADD COLUMN particle_theme TEXT;");
  }
  if (!cols.some((c) => c.name === "bank_skin")) {
    await db.exec(
      "ALTER TABLE profiles ADD COLUMN bank_skin TEXT NOT NULL DEFAULT 'none';"
    );
  }
  if (!cols.some((c) => c.name === "bank_motion")) {
    await db.exec(
      "ALTER TABLE profiles ADD COLUMN bank_motion TEXT NOT NULL DEFAULT 'none';"
    );
  }
  if (!cols.some((c) => c.name === "bank_glow")) {
    await db.exec(
      "ALTER TABLE profiles ADD COLUMN bank_glow TEXT NOT NULL DEFAULT 'none';"
    );
  }
  if (!cols.some((c) => c.name === "pinned_reward_id")) {
    await db.exec(
      "ALTER TABLE profiles ADD COLUMN pinned_reward_id INTEGER;"
    );
  }
  if (!cols.some((c) => c.name === "full_safe_locked")) {
    await db.exec(
      "ALTER TABLE profiles ADD COLUMN full_safe_locked INTEGER NOT NULL DEFAULT 0;"
    );
  }
  if (!cols.some((c) => c.name === "locked_credits")) {
    await db.exec(
      "ALTER TABLE profiles ADD COLUMN locked_credits INTEGER NOT NULL DEFAULT 0;"
    );
  }
  // Unified Family PIN policy: clear any legacy per-profile PIN hashes
  await db.exec(
    "UPDATE profiles SET pin_hash = NULL WHERE pin_hash IS NOT NULL;"
  );

  const questCols = await db.all<{ name: string }>("PRAGMA table_info(quests)");
  if (!questCols.some((c) => c.name === "early_bird_cutoff")) {
    await db.exec("ALTER TABLE quests ADD COLUMN early_bird_cutoff TEXT;");
  }
  if (!questCols.some((c) => c.name === "early_bird_bonus")) {
    await db.exec(
      "ALTER TABLE quests ADD COLUMN early_bird_bonus INTEGER NOT NULL DEFAULT 0;"
    );
  }

  const logCols = await db.all<{ name: string }>(
    "PRAGMA table_info(quest_logs)"
  );
  if (!logCols.some((c) => c.name === "photos_json")) {
    await db.exec(
      "ALTER TABLE quest_logs ADD COLUMN photos_json TEXT NOT NULL DEFAULT '[]';"
    );
  }
  if (!logCols.some((c) => c.name === "completed_at")) {
    await db.exec("ALTER TABLE quest_logs ADD COLUMN completed_at TEXT;");
  }
  if (!logCols.some((c) => c.name === "early_bird_awarded")) {
    await db.exec(
      "ALTER TABLE quest_logs ADD COLUMN early_bird_awarded INTEGER NOT NULL DEFAULT 0;"
    );
  }
  if (!logCols.some((c) => c.name === "parent_reminded_at")) {
    await db.exec("ALTER TABLE quest_logs ADD COLUMN parent_reminded_at TEXT;");
  }
  if (!logCols.some((c) => c.name === "parent_note")) {
    await db.exec("ALTER TABLE quest_logs ADD COLUMN parent_note TEXT;");
  }

  for (const tbl of ["bonus_requests", "quest_requests", "reward_requests"]) {
    const cols = await db.all<{ name: string }>(`PRAGMA table_info(${tbl})`);
    if (!cols.some((c) => c.name === "parent_reminded_at")) {
      await db.exec(`ALTER TABLE ${tbl} ADD COLUMN parent_reminded_at TEXT;`);
    }
  }
  await db.exec(
    `UPDATE quest_logs
     SET completed_at = CASE
       WHEN instr(logged_at, 'T') > 0 THEN logged_at
       ELSE replace(logged_at, ' ', 'T') || 'Z'
     END
     WHERE completed_at IS NULL AND logged_at IS NOT NULL;`
  );

  const msgCols = await db.all<{ name: string }>("PRAGMA table_info(messages)");
  if (!msgCols.some((c) => c.name === "photos_json")) {
    await db.exec(
      "ALTER TABLE messages ADD COLUMN photos_json TEXT NOT NULL DEFAULT '[]';"
    );
  }

  await db.exec(
    `CREATE TABLE IF NOT EXISTS message_reads (
      profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      channel_type TEXT NOT NULL CHECK (channel_type IN ('GROUP', 'DIRECT')),
      peer_id INTEGER NOT NULL DEFAULT 0,
      last_read_message_id INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (profile_id, channel_type, peer_id)
    );
    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (message_id, profile_id, emoji)
    );
    CREATE TABLE IF NOT EXISTS kid_reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      parent_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      remaining_count INTEGER NOT NULL DEFAULT 0,
      event_at TEXT,
      lead_minutes INTEGER NOT NULL DEFAULT 0,
      remind_at TEXT NOT NULL DEFAULT '',
      repeat_rule TEXT NOT NULL DEFAULT 'NONE',
      repeat_days TEXT NOT NULL DEFAULT '',
      event_time TEXT,
      push_sent_at TEXT,
      dismissed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS streak_bonus_claims (
      kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      day_key TEXT NOT NULL,
      streak_days INTEGER NOT NULL,
      credits_awarded INTEGER NOT NULL,
      claimed_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (kid_id, day_key)
    );
    CREATE TABLE IF NOT EXISTS investment_bonus_claims (
      kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      day_key TEXT NOT NULL,
      base_savings_credits INTEGER NOT NULL,
      credits_awarded INTEGER NOT NULL,
      claimed_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (kid_id, day_key)
    );
    CREATE INDEX IF NOT EXISTS idx_kid_reminders_kid ON kid_reminders(kid_id, id DESC);
    CREATE TABLE IF NOT EXISTS kid_credit_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      period_type TEXT NOT NULL CHECK (period_type IN ('DAILY', 'WEEKLY', 'MONTHLY', 'CUSTOM')),
      target_credits INTEGER NOT NULL CHECK (target_credits > 0),
      start_day_key TEXT,
      end_day_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_kid_credit_goals_kid ON kid_credit_goals(kid_id, id DESC);
    CREATE TABLE IF NOT EXISTS streak_pauses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      kid_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      start_day_key TEXT NOT NULL,
      end_day_key TEXT NOT NULL,
      reason TEXT NOT NULL CHECK (reason IN ('SICK', 'VACATION', 'EXAM', 'OTHER')),
      note TEXT NOT NULL DEFAULT '',
      created_by_parent_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_streak_pauses_kid ON streak_pauses(kid_id, end_day_key DESC);
    CREATE TABLE IF NOT EXISTS passkey_credentials (
      id TEXT PRIMARY KEY,
      household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      public_key TEXT NOT NULL,
      counter INTEGER NOT NULL DEFAULT 0,
      transports_json TEXT NOT NULL DEFAULT '[]',
      device_label TEXT NOT NULL DEFAULT 'Passkey Device',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_used_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_passkeys_profile ON passkey_credentials(household_id, profile_id);

CREATE TABLE IF NOT EXISTS connected_app_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  app_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT '',
  last_used_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_connected_app_tokens_hh ON connected_app_tokens(household_id, revoked_at);

CREATE TABLE IF NOT EXISTS connected_app_data (
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  app_id TEXT NOT NULL,
  data_key TEXT NOT NULL DEFAULT 'state',
  payload_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (household_id, profile_id, app_id, data_key)
);

CREATE INDEX IF NOT EXISTS idx_connected_app_data_lookup ON connected_app_data(household_id, app_id, profile_id);
    CREATE TABLE IF NOT EXISTS webauthn_challenges (
      challenge TEXT PRIMARY KEY,
      household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('REGISTER', 'AUTH')),
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_push_subs_profile ON push_subscriptions(household_id, profile_id);
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`
  );

  const remCols = await db.all<{ name: string }>(
    "PRAGMA table_info(kid_reminders)"
  );
  if (!remCols.some((c) => c.name === "title")) {
    await db.exec(
      "ALTER TABLE kid_reminders ADD COLUMN title TEXT NOT NULL DEFAULT '';"
    );
  }
  if (!remCols.some((c) => c.name === "event_at")) {
    await db.exec("ALTER TABLE kid_reminders ADD COLUMN event_at TEXT;");
  }
  if (!remCols.some((c) => c.name === "lead_minutes")) {
    await db.exec(
      "ALTER TABLE kid_reminders ADD COLUMN lead_minutes INTEGER NOT NULL DEFAULT 0;"
    );
  }
  if (!remCols.some((c) => c.name === "remind_at")) {
    await db.exec(
      "ALTER TABLE kid_reminders ADD COLUMN remind_at TEXT NOT NULL DEFAULT '';"
    );
  }
  if (!remCols.some((c) => c.name === "push_sent_at")) {
    await db.exec("ALTER TABLE kid_reminders ADD COLUMN push_sent_at TEXT;");
  }
  if (!remCols.some((c) => c.name === "dismissed_at")) {
    await db.exec("ALTER TABLE kid_reminders ADD COLUMN dismissed_at TEXT;");
  }
  if (!remCols.some((c) => c.name === "repeat_rule")) {
    await db.exec(
      "ALTER TABLE kid_reminders ADD COLUMN repeat_rule TEXT NOT NULL DEFAULT 'NONE';"
    );
  }
  if (!remCols.some((c) => c.name === "repeat_days")) {
    await db.exec(
      "ALTER TABLE kid_reminders ADD COLUMN repeat_days TEXT NOT NULL DEFAULT '';"
    );
  }
  if (!remCols.some((c) => c.name === "event_time")) {
    await db.exec("ALTER TABLE kid_reminders ADD COLUMN event_time TEXT;");
  }
  await db.exec(
    `UPDATE kid_reminders
     SET remind_at = CASE
           WHEN instr(created_at, 'T') > 0 THEN created_at
           ELSE replace(created_at, ' ', 'T') || 'Z'
         END,
         push_sent_at = COALESCE(
           push_sent_at,
           CASE
             WHEN instr(created_at, 'T') > 0 THEN created_at
             ELSE replace(created_at, ' ', 'T') || 'Z'
           END
         )
     WHERE remind_at = '' AND created_at IS NOT NULL;`
  );
  await db.exec(
    "CREATE INDEX IF NOT EXISTS idx_kid_reminders_due ON kid_reminders(household_id, dismissed_at, remind_at);"
  );
}

function wrapExecutor(target: Client | Transaction, isTransaction: boolean): DbExecutor {
  return {
    isTransaction,
    async get<T = Record<string, unknown>>(
      sql: string,
      ...args: SqlArg[]
    ): Promise<T | undefined> {
      const rs = await target.execute({ sql, args });
      return rs.rows[0] as unknown as T | undefined;
    },
    async all<T = Record<string, unknown>>(
      sql: string,
      ...args: SqlArg[]
    ): Promise<T[]> {
      const rs = await target.execute({ sql, args });
      return rs.rows as unknown as T[];
    },
    async run(sql: string, ...args: SqlArg[]): Promise<RunResult> {
      const rs = await target.execute({ sql, args });
      return {
        lastInsertRowid: Number(rs.lastInsertRowid ?? 0),
        rowsAffected: rs.rowsAffected,
      };
    },
    async exec(sql: string): Promise<void> {
      await target.executeMultiple(sql);
    },
  };
}

function resolveLibsqlUrl(urlOrPath: string): string {
  if (urlOrPath === ":memory:") return ":memory:";
  if (/^(libsql|https?|wss?|file):/i.test(urlOrPath)) return urlOrPath;
  fs.mkdirSync(path.dirname(urlOrPath), { recursive: true });
  return `file:${path.resolve(urlOrPath)}`;
}

export async function createDatabase(
  urlOrPath: string,
  authToken?: string
): Promise<DbClient> {
  const url = resolveLibsqlUrl(urlOrPath);
  const client = createClient(authToken ? { url, authToken } : { url });
  const executor = wrapExecutor(client, false);
  const db: DbClient = {
    ...executor,
    url,
    client,
    close() {
      client.close();
    },
  };

  if (url.startsWith("file:")) {
    await db.exec("PRAGMA journal_mode = WAL;");
  }
  await db.exec("PRAGMA foreign_keys = ON;");
  await db.exec(SCHEMA_SQL);
  await ensureMigrations(db);
  return db;
}

const globalForDb = globalThis as typeof globalThis & {
  __chorequestDbPromise?: Promise<DbClient>;
  __chorequestDbKey?: string;
};

export async function getDb(): Promise<DbClient> {
  const remoteUrl =
    process.env.TURSO_DATABASE_URL ||
    process.env.LIBSQL_URL ||
    process.env.DATABASE_URL ||
    "";
  const authToken =
    process.env.TURSO_AUTH_TOKEN || process.env.LIBSQL_AUTH_TOKEN || undefined;

  if (process.env.VERCEL === "1" && !remoteUrl) {
    throw new Error(
      "TURSO_DATABASE_URL (and TURSO_AUTH_TOKEN) must be set when running on Vercel."
    );
  }

  const targetUrl =
    remoteUrl ||
    process.env.CHOREQUEST_DB_PATH ||
    path.join(process.cwd(), "data", "chorequest.db");
  const cacheKey = `${targetUrl}|${authToken ?? ""}`;

  if (
    !globalForDb.__chorequestDbPromise ||
    globalForDb.__chorequestDbKey !== cacheKey
  ) {
    if (globalForDb.__chorequestDbPromise) {
      const oldPromise = globalForDb.__chorequestDbPromise;
      oldPromise
        .then((old) => old.close())
        .catch(() => {
          // ignore close errors during switch
        });
    }
    globalForDb.__chorequestDbKey = cacheKey;
    globalForDb.__chorequestDbPromise = createDatabase(targetUrl, authToken).catch(
      (err) => {
        if (globalForDb.__chorequestDbKey === cacheKey) {
          globalForDb.__chorequestDbPromise = undefined;
        }
        throw err;
      }
    );
  }

  return globalForDb.__chorequestDbPromise;
}

export async function withTransaction<T>(
  db: DbExecutor,
  fn: (tx: DbExecutor) => Promise<T>
): Promise<T> {
  if (db.isTransaction) {
    return fn(db);
  }
  const client = (db as DbClient).client;
  const tx = await client.transaction("write");
  try {
    const result = await fn(wrapExecutor(tx, true));
    await tx.commit();
    return result;
  } catch (err) {
    try {
      await tx.rollback();
    } catch {
      // Ignore rollback errors if transaction already closed
    }
    throw err;
  } finally {
    tx.close();
  }
}
