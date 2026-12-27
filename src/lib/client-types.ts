import type {
  BonusRequest,
  FamilyMessage,
  FamilyWeeklyDigest,
  KidCreditGoalWithProgress,
  KidReminder,
  KidWallet,
  KidWeeklyDigest,
  LedgerEntry,
  MessageReactionSummary,
  OverdueParentReviewSummary,
  PasskeyCredentialSummary,
  PublicProfile,
  Quest,
  QuestLog,
  QuestRequest,
  QuestWithProgress,
  Redemption,
  Reward,
  RewardRequest,
  StreakPause,
  UnreadMessageSummary,
} from "@/db/types";

export interface SafeHousehold {
  id: number;
  name: string;
  icon: string;
  family_code: string;
  currency_code: string;
  currency_symbol: string;
  rate_credits: number;
  rate_money_minor: number;
  min_cashout_credits: number;
  investment_bonus_enabled: number;
  investment_bonus_bps: number;
  investment_bonus_interval_days: number;
  timezone: string;
  created_at: string;
}

export interface SessionResponse {
  initialized: boolean;
  version?: string;
  household: SafeHousehold | null;
  profiles: PublicProfile[];
  currentProfile: PublicProfile | null;
  primaryProfile: PublicProfile | null;
}

export interface KidDashboardData {
  role: "KID";
  version?: string;
  household: SafeHousehold;
  profile: PublicProfile;
  primaryProfile: PublicProfile | null;
  isBonusMuted: boolean;
  dailyStreakBonus?: {
    credits: number;
    streakDays: number;
    dayKey: string;
  } | null;
  dailyInvestmentBonus?: {
    credits: number;
    baseSavings: number;
    dayKey: string;
    percent: number;
    intervalDays: number;
  } | null;
  weeklyDigest?: KidWeeklyDigest;
  creditGoals?: KidCreditGoalWithProgress[];
  activePause?: StreakPause | null;
  wallet: KidWallet;
  quests: QuestWithProgress[];
  rewards: Reward[];
  redemptions: Redemption[];
  bonusRequests: BonusRequest[];
  questRequests: QuestRequest[];
  rewardRequests: RewardRequest[];
  messagePeers: PublicProfile[];
  unreadMessages: UnreadMessageSummary;
  reminders: KidReminder[];
  recentLogs: (QuestLog & {
    quest_title: string;
    quest_icon: string;
    quest_credit_reward?: number;
  })[];
  ledger: LedgerEntry[];
}

export interface ParentDashboardData {
  role: "PARENT";
  version?: string;
  household: SafeHousehold;
  profile: PublicProfile;
  primaryProfile: PublicProfile | null;
  parents: PublicProfile[];
  kids: (PublicProfile & {
    is_bonus_muted: boolean;
    activePause?: StreakPause | null;
    wallet: KidWallet;
  })[];
  streakPauses?: (StreakPause & { kid_name: string; kid_avatar: string })[];
  quests: (Quest & { assigned_kid_name: string | null })[];
  pendingLogs: (QuestLog & {
    quest_title: string;
    quest_icon: string;
    quest_credit_reward: number;
    kid_name: string;
    kid_avatar: string;
  })[];
  bonusRequests: (BonusRequest & {
    kid_name: string;
    kid_avatar: string;
    kid_muted_until: string | null;
  })[];
  questRequests: (QuestRequest & {
    kid_name: string;
    kid_avatar: string;
  })[];
  rewardRequests: (RewardRequest & {
    kid_name: string;
    kid_avatar: string;
  })[];
  messagePeers: PublicProfile[];
  unreadMessages: UnreadMessageSummary;
  reminders: KidReminder[];
  weeklyDigest?: FamilyWeeklyDigest;
  overdueReviews?: OverdueParentReviewSummary;
  passkeys: PasskeyCredentialSummary[];
  recentLogs: (QuestLog & {
    quest_title: string;
    quest_icon: string;
    quest_credit_reward?: number;
    kid_name: string;
    kid_avatar: string;
  })[];
  rewards: Reward[];
  redemptions: (Redemption & { kid_name: string; kid_avatar: string })[];
  ledger: (LedgerEntry & { kid_name: string; kid_avatar: string })[];
}

export type ThreadMessage = FamilyMessage & {
  sender_name: string;
  sender_avatar: string;
  sender_role: string;
  reactions: MessageReactionSummary[];
};

export function formatMoney(minorAmount: number, symbol: string): string {
  const sign = minorAmount < 0 ? "-" : "";
  const abs = Math.abs(minorAmount);
  const major = abs / 100;
  const formatted = Number.isInteger(major) ? String(major) : major.toFixed(2);
  return `${sign}${symbol}${formatted}`;
}

export function parseQuestPhotos(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is string =>
        typeof item === "string" &&
        (item.startsWith("data:image/") || item.startsWith("/api/photos/"))
    );
  } catch {
    return [];
  }
}

export function formatCompletedDateTime(
  rawTimestamp: string | null | undefined,
  timeZone?: string
): string {
  if (!rawTimestamp) return "";
  const normalized =
    rawTimestamp.includes("T") || rawTimestamp.endsWith("Z")
      ? rawTimestamp
      : `${rawTimestamp.replace(" ", "T")}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return rawTimestamp;
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: timeZone || undefined,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

export function formatShortTime(
  rawTimestamp: string | null | undefined,
  timeZone?: string
): string {
  if (!rawTimestamp) return "";
  const normalized =
    rawTimestamp.includes("T") || rawTimestamp.endsWith("Z")
      ? rawTimestamp
      : `${rawTimestamp.replace(" ", "T")}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: timeZone || undefined,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(d);
  } catch {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
}

export function previewCashMinor(
  credits: number,
  rateCredits: number,
  rateMoneyMinor: number
): number {
  if (rateCredits <= 0 || rateMoneyMinor <= 0) return 0;
  return Math.round((credits * rateMoneyMinor) / rateCredits);
}
