export type Role = "PARENT" | "KID";
export type QuestCategory = "HABIT" | "CHORE";
export type VerificationMode = "AUTO_TRUST" | "PARENT_APPROVAL";
export type QuestScope = "PERSONAL" | "HOUSEHOLD_SHARED";
export type QuestCadence = "DAILY" | "WEEKLY" | "ONE_TIME";
export type QuestLogStatus =
  | "CREDITED"
  | "PENDING_APPROVAL"
  | "REJECTED"
  | "REVOKED";

export type RewardType = "ITEM_OR_PRIVILEGE" | "CASH_OUT";
export type RedemptionStatus =
  | "REQUESTED"
  | "PARENT_DELIVERED"
  | "RECEIVED_SETTLED"
  | "CANCELLED";

export type BonusRequestStatus = "PENDING" | "APPROVED" | "REJECTED";
export type QuestRequestStatus = "PENDING" | "APPROVED" | "REJECTED";
export type RewardRequestStatus = "PENDING" | "APPROVED" | "REJECTED";
export type MessageChannelType = "GROUP" | "DIRECT";

export type LedgerEntryType =
  | "EARN"
  | "REVOKE"
  | "ESCROW_HOLD"
  | "ESCROW_RELEASE_REFUND"
  | "ESCROW_SETTLE"
  | "MANUAL_ADJUST";

export interface Household {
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
  parent_pin_hash: string;
  created_at: string;
}

export interface Profile {
  id: number;
  household_id: number;
  name: string;
  role: Role;
  avatar_emoji: string;
  color_theme: string;
  particle_theme?: string | null;
  bank_skin?: string;
  bank_motion?: string;
  bank_glow?: string;
  pinned_reward_id?: number | null;
  pin_hash: string | null;
  bonus_muted_until: string | null;
  locked_credits: number;
  full_safe_locked?: number;
  created_at: string;
}

export interface PublicProfile {
  id: number;
  household_id: number;
  name: string;
  role: Role;
  avatar_emoji: string;
  color_theme: string;
  particle_theme?: string | null;
  bank_skin?: string;
  bank_motion?: string;
  bank_glow?: string;
  pinned_reward_id?: number | null;
  full_safe_locked?: number;
  has_pin: boolean;
  has_passkey?: boolean;
  bonus_muted_until: string | null;
}

export interface Quest {
  id: number;
  household_id: number;
  title: string;
  description: string;
  icon: string;
  category: QuestCategory;
  credit_reward: number;
  verification_mode: VerificationMode;
  scope: QuestScope;
  cadence: QuestCadence;
  max_per_period: number;
  assigned_kid_id: number | null;
  early_bird_cutoff: string | null;
  early_bird_bonus: number;
  is_active: number;
  created_at: string;
}

export interface QuestLog {
  id: number;
  household_id: number;
  quest_id: number;
  kid_id: number;
  period_key: string;
  status: QuestLogStatus;
  credits_awarded: number;
  early_bird_awarded: number;
  note: string | null;
  parent_note?: string | null;
  photos_json: string;
  logged_at: string;
  completed_at: string | null;
  reviewed_at: string | null;
  reviewed_by: number | null;
}

export interface BonusRequest {
  id: number;
  household_id: number;
  kid_id: number;
  title: string;
  reason: string | null;
  requested_credits: number;
  approved_credits: number | null;
  status: BonusRequestStatus;
  parent_note: string | null;
  created_at: string;
  reviewed_at: string | null;
  reviewed_by: number | null;
}

export interface QuestRequest {
  id: number;
  household_id: number;
  kid_id: number;
  title: string;
  description: string;
  icon: string;
  category: QuestCategory;
  suggested_cadence: QuestCadence;
  suggested_scope: QuestScope;
  status: QuestRequestStatus;
  created_quest_id: number | null;
  parent_note: string | null;
  created_at: string;
  reviewed_at: string | null;
  reviewed_by: number | null;
}

export interface RewardRequest {
  id: number;
  household_id: number;
  kid_id: number;
  title: string;
  description: string;
  icon: string;
  suggested_credits: number | null;
  status: RewardRequestStatus;
  created_reward_id: number | null;
  parent_note: string | null;
  created_at: string;
  reviewed_at: string | null;
  reviewed_by: number | null;
}

export interface FamilyMessage {
  id: number;
  household_id: number;
  sender_id: number;
  channel_type: MessageChannelType;
  recipient_id: number | null;
  body: string;
  photos_json: string;
  created_at: string;
}

export interface MessageReactionSummary {
  emoji: string;
  count: number;
  reactedByMe: boolean;
  reactorNames: string[];
}

export type ReminderRepeatRule =
  | "NONE"
  | "DAILY"
  | "WEEKDAYS"
  | "WEEKENDS"
  | "CUSTOM";

export interface KidReminder {
  id: number;
  household_id: number;
  kid_id: number;
  parent_id: number;
  parent_name: string;
  parent_avatar: string;
  creator_role?: Role;
  kid_name?: string;
  kid_avatar?: string;
  title: string;
  message: string;
  remaining_count: number;
  event_at: string | null;
  lead_minutes: number;
  remind_at: string;
  repeat_rule: ReminderRepeatRule;
  repeat_days: string;
  event_time: string | null;
  push_sent_at: string | null;
  dismissed_at: string | null;
  created_at: string;
}

export interface PasskeyCredentialSummary {
  id: string;
  profile_id: number;
  device_label: string;
  created_at: string;
  last_used_at: string | null;
}

export interface Reward {
  id: number;
  household_id: number;
  title: string;
  description: string;
  icon: string;
  type: RewardType;
  credit_cost: number;
  stock: number | null;
  is_active: number;
  created_at: string;
}

export interface Redemption {
  id: number;
  household_id: number;
  reward_id: number;
  kid_id: number;
  title_snapshot: string;
  icon_snapshot: string;
  type_snapshot: RewardType;
  credit_cost_snapshot: number;
  cash_value_snapshot: number | null;
  status: RedemptionStatus;
  note: string | null;
  created_at: string;
  delivered_at: string | null;
  settled_at: string | null;
  settled_by: number | null;
}

export interface LedgerEntry {
  id: number;
  household_id: number;
  kid_id: number;
  entry_type: LedgerEntryType;
  available_delta: number;
  escrow_delta: number;
  reference_type: string | null;
  reference_id: number | null;
  description: string;
  created_at: string;
}

export interface KidWallet {
  kid_id: number;
  available_credits: number;
  locked_credits: number;
  saved_credits: number;
  escrow_credits: number;
  lifetime_earned: number;
  available_money_minor: number;
  saved_money_minor: number;
  escrow_money_minor: number;
  streak_days: number;
  is_streak_frozen?: boolean;
  full_safe_locked?: boolean;
  today_completed_count?: number;
  today_pending_count?: number;
  today_daily_all_done?: boolean;
}

export interface KidWeeklyDigest {
  kid_id: number;
  kid_name: string;
  kid_avatar: string;
  earned_7d: number;
  spent_7d: number;
  quests_7d: number;
  early_birds_7d: number;
  streak_bonus_7d: number;
  streak_days: number;
}

export interface FamilyWeeklyDigest {
  start_day_key: string;
  end_day_key: string;
  total_earned_7d: number;
  total_spent_7d: number;
  total_quests_7d: number;
  total_early_birds_7d: number;
  total_streak_bonus_7d: number;
  kids: KidWeeklyDigest[];
}

export interface QuestTimeSlot {
  slot: number;
  sample_count: number;
  avg_minutes_of_day: number;
  avg_time_hhmm: string;
  avg_time_label: string;
  earliest_minutes: number;
  earliest_time_label: string;
  latest_minutes: number;
  latest_time_label: string;
}

export interface QuestWithProgress extends Quest {
  period_key: string;
  completed_count: number;
  pending_count: number;
  shared_claimed_by_kid_id: number | null;
  shared_claimed_by_name: string | null;
  can_complete: boolean;
  blocked_reason: string | null;
  avg_minutes_of_day?: number | null;
  avg_time_label?: string | null;
  avg_time_slots?: QuestTimeSlot[];
}

export interface UnreadMessageSummary {
  total: number;
  group: number;
  directByPeerId: Record<number, number>;
}

export type CreditGoalPeriod = "DAILY" | "WEEKLY" | "MONTHLY" | "CUSTOM";

export interface KidCreditGoal {
  id: number;
  household_id: number;
  kid_id: number;
  title: string;
  period_type: CreditGoalPeriod;
  target_credits: number;
  start_day_key: string | null;
  end_day_key: string | null;
  created_at: string;
}

export type CreditGoalEtaStatus = "COMPLETED" | "ON_TRACK" | "BEHIND" | "NO_DATA";

export interface KidCreditGoalWithProgress extends KidCreditGoal {
  earned_credits: number;
  remaining_credits: number;
  progress_pct: number;
  is_completed: boolean;
  window_start_day: string;
  window_end_day: string;
  days_remaining: number;
  avg_daily_credits: number;
  eta_days: number | null;
  eta_date_key: string | null;
  eta_label: string;
  eta_status: CreditGoalEtaStatus;
}

export type StreakPauseReason = "SICK" | "VACATION" | "EXAM" | "OTHER";

export interface StreakPause {
  id: number;
  household_id: number;
  kid_id: number;
  start_day_key: string;
  end_day_key: string;
  reason: StreakPauseReason;
  note: string;
  created_by_parent_id: number | null;
  created_at: string;
}

export interface OverdueParentReviewItem {
  id: number;
  kind: "QUEST_CHECKIN" | "BONUS_REQUEST" | "QUEST_IDEA" | "REWARD_IDEA";
  kid_name: string;
  title: string;
  detail: string;
  submitted_at: string;
  hours_waiting: number;
}

export interface OverdueParentReviewSummary {
  questCheckIns: OverdueParentReviewItem[];
  bonusRequests: OverdueParentReviewItem[];
  questIdeas: OverdueParentReviewItem[];
  rewardIdeas: OverdueParentReviewItem[];
  total: number;
  summaryText: string;
}

export type StatsRange = "WEEK" | "MONTH" | "YEAR" | "ALL_TIME";

export interface EarningsBucket {
  key: string;
  label: string;
  credits: number;
  money_minor: number;
  quests: number;
  cumulative_credits: number;
  cumulative_money_minor: number;
  cumulative_earned_credits: number;
  cumulative_earned_money_minor: number;
}

export interface QuestAvgTimeStat {
  quest_id: number;
  quest_title: string;
  quest_icon: string;
  category: QuestCategory;
  credit_reward: number;
  max_per_period?: number;
  sample_count: number;
  avg_minutes_of_day: number | null;
  avg_time_hhmm: string | null;
  avg_time_label: string | null;
  earliest_minutes: number | null;
  earliest_time_label: string | null;
  latest_minutes: number | null;
  latest_time_label: string | null;
  time_slots?: QuestTimeSlot[];
}

export interface EarningsStatsResponse {
  range: StatsRange;
  kid_id: number | "ALL";
  currency_symbol: string;
  days_in_range: number;
  total_credits: number;
  total_money_minor: number;
  total_quests: number;
  total_spent_credits: number;
  total_quest_credits: number;
  total_bonus_credits: number;
  total_streak_bonus_credits: number;
  total_investment_bonus_credits: number;
  total_round_up_credits: number;
  current_balance_credits: number;
  current_balance_money_minor: number;
  lifetime_earned_credits: number;
  lifetime_earned_money_minor: number;
  lifetime_spent_credits: number;
  opening_balance_credits: number;
  opening_earned_credits: number;
  avg_daily_credits: number;
  avg_daily_money_minor: number;
  avg_daily_quests: number;
  chore_avg_times: QuestAvgTimeStat[];
  buckets: EarningsBucket[];
}

export interface PushSubscriptionRecord {
  id: number;
  household_id: number;
  profile_id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  created_at: string;
  updated_at: string;
}

export interface PhotoGalleryItem {
  log_id: number;
  quest_id: number;
  quest_title: string;
  quest_icon: string;
  kid_id: number;
  kid_name: string;
  kid_avatar: string;
  status: QuestLogStatus;
  credits_awarded: number;
  note: string | null;
  parent_note: string | null;
  completed_at: string;
  photos: string[];
}

export interface PhotoGalleryResponse {
  items: PhotoGalleryItem[];
  total: number;
  hasMore: boolean;
  quests: { id: number; title: string; icon: string }[];
}

export interface HeatmapDayChore {
  quest_title: string;
  quest_icon: string;
  credits_awarded: number;
  completed_at: string;
}

export interface HeatmapDayCell {
  day_key: string;
  day_num: number;
  credits: number;
  quests: number;
  is_frozen: boolean;
  is_future: boolean;
  level: 0 | 1 | 2 | 3; // 0 none, 1 partial, 2 strong/full sweep, 3 frozen
  chores: HeatmapDayChore[];
}

export interface PersonalBestRecords {
  best_day_credits: number;
  best_day_key: string | null;
  today_credits: number;
  best_week_credits: number;
  best_week_key: string | null;
  this_week_credits: number;
  longest_streak_days: number;
  current_streak_days: number;
  most_chores_day_count: number;
  most_chores_day_key: string | null;
  today_chores_count: number;
}

export interface KidActivityInsights {
  kid_id: number;
  month_key: string;
  first_weekday: number; // 0 = Sun .. 6 = Sat
  days: HeatmapDayCell[];
  records: PersonalBestRecords;
}
