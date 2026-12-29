"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlarmClock,
  AlertTriangle,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  BellRing,
  Camera,
  CheckCircle2,
  Clock,
  Coins,
  Flame,
  Gift,
  HandHeart,
  History,
  ImagePlus,
  Lightbulb,
  Lock,
  MessageCircle,
  Pencil,
  Pin,
  PinOff,
  ShoppingBag,
  Snowflake,
  Sparkles,
  Sunrise,
  Trash2,
  Trophy,
  VolumeX,
  XCircle,
} from "lucide-react";
import ActivityHeatmapAndRecords from "@/components/ActivityHeatmapAndRecords";
import CustomIconPicker from "@/components/CustomIconPicker";
import CreditGoalsCard from "@/components/CreditGoalsCard";
import EarningsChart from "@/components/EarningsChart";
import FamilyMessages from "@/components/FamilyMessages";
import Modal from "@/components/Modal";
import NotificationManager, {
  type InAppPopupAlert,
} from "@/components/NotificationManager";
import PhotoAttachments from "@/components/PhotoAttachments";
import PiggyBank from "@/components/PiggyBank";
import PinnedRewardCard from "@/components/PinnedRewardCard";
import SavingsLockControl from "@/components/SavingsLockControl";
import {
  ActiveRemindersList,
  ReminderComposerForm,
  formatReminderDateTime,
} from "@/components/ReminderScheduler";
import SoundToggle from "@/components/SoundToggle";
import StatusWidgets from "@/components/StatusWidgets";
import ThemePicker from "@/components/ThemePicker";
import { KidWeeklyDigestCard } from "@/components/WeeklyDigestCard";
import {
  BANK_GLOWS,
  BANK_MOTIONS,
  BANK_SKINS,
  getSkinIdForTheme,
  resolveBankGlowId,
  resolveBankMotionId,
  resolveBankSkinId,
  type BankGlowId,
  type BankMotionId,
  type BankSkinId,
} from "@/lib/bank-skins";
import {
  applyPreferredTheme,
  applyThemeToDocument,
  readDeviceThemePreference,
  resolveParticleChoice,
  resolveThemeId,
  type ParticleChoice,
  type ThemeId,
} from "@/lib/themes";
import {
  clearClientCaches,
  readCachedDashboard,
  writeCachedDashboard,
} from "@/lib/client-cache";
import {
  formatCompletedDateTime,
  formatMoney,
  parseQuestPhotos,
  previewCashMinor,
  type KidDashboardData,
} from "@/lib/client-types";
import { compressImageFileToDataUrl } from "@/lib/photo-utils";
import { playCoinCascade, playSound } from "@/lib/sounds";
import {
  circularMinuteDistance,
  getLocalClockHHMM,
  getLocalMinutesOfDay,
} from "@/lib/time";
import { useDeviceProfile } from "@/lib/device";
import { useAdaptivePoll } from "@/lib/use-adaptive-poll";
import type {
  KidReminder,
  QuestWithProgress,
  Reward,
  UnreadMessageSummary,
} from "@/db/types";

type Tab = "quests" | "stats" | "shop" | "messages" | "purchases";
type QuestSortOption =
  | "smart_time"
  | "credits_asc"
  | "credits_desc"
  | "name_asc"
  | "instant_first"
  | "early_bird_first";
type QuestStatusFilter = "all" | "todo" | "done";

const QUEST_SORT_STORAGE_KEY = "chorequest_quest_sort";

const QUEST_SORT_OPTIONS: { value: QuestSortOption; label: string }[] = [
  { value: "smart_time", label: "Best Time Now" },
  { value: "credits_asc", label: "Credits: Low → High" },
  { value: "credits_desc", label: "Credits: High → Low" },
  { value: "name_asc", label: "Name: A → Z" },
  { value: "instant_first", label: "Instant First" },
  { value: "early_bird_first", label: "Early Bird First" },
];

function getClosestQuestMinuteDistance(
  q: QuestWithProgress,
  nowMinutesOfDay: number
): number | null {
  if (q.avg_time_slots && q.avg_time_slots.length > 0) {
    return Math.min(
      ...q.avg_time_slots.map((slot) =>
        circularMinuteDistance(slot.avg_minutes_of_day, nowMinutesOfDay)
      )
    );
  }
  if (q.avg_minutes_of_day !== null && q.avg_minutes_of_day !== undefined) {
    return circularMinuteDistance(q.avg_minutes_of_day, nowMinutesOfDay);
  }
  return null;
}

function getQuestCompletionRank(q: QuestWithProgress): number {
  if (q.can_complete) return 0;
  if (q.pending_count > 0) return 1;
  return 2;
}

function sortAndFilterQuests(
  items: QuestWithProgress[],
  sortBy: QuestSortOption,
  statusFilter: QuestStatusFilter,
  nowMinutesOfDay: number
): QuestWithProgress[] {
  const filtered =
    statusFilter === "todo"
      ? items.filter((q) => q.can_complete)
      : statusFilter === "done"
        ? items.filter((q) => !q.can_complete)
        : items;

  return [...filtered].sort((a, b) => {
    // Always keep completed / blocked chores at the bottom of their subsection
    const rankDiff = getQuestCompletionRank(a) - getQuestCompletionRank(b);
    if (rankDiff !== 0) return rankDiff;

    if (sortBy === "smart_time") {
      const aDist = getClosestQuestMinuteDistance(a, nowMinutesOfDay);
      const bDist = getClosestQuestMinuteDistance(b, nowMinutesOfDay);
      if (aDist !== null && bDist !== null) {
        return (
          aDist - bDist ||
          a.credit_reward - b.credit_reward ||
          a.title.localeCompare(b.title)
        );
      }
      if ((aDist !== null) !== (bDist !== null)) return aDist !== null ? -1 : 1;
      return a.credit_reward - b.credit_reward || a.title.localeCompare(b.title);
    }
    if (sortBy === "credits_desc") {
      return b.credit_reward - a.credit_reward || a.title.localeCompare(b.title);
    }
    if (sortBy === "name_asc") {
      return a.title.localeCompare(b.title) || a.credit_reward - b.credit_reward;
    }
    if (sortBy === "instant_first") {
      const aInst = a.verification_mode === "AUTO_TRUST" ? 0 : 1;
      const bInst = b.verification_mode === "AUTO_TRUST" ? 0 : 1;
      return aInst - bInst || a.credit_reward - b.credit_reward || a.title.localeCompare(b.title);
    }
    if (sortBy === "early_bird_first") {
      const aEb = a.early_bird_bonus > 0 ? 0 : 1;
      const bEb = b.early_bird_bonus > 0 ? 0 : 1;
      return aEb - bEb || b.early_bird_bonus - a.early_bird_bonus || a.credit_reward - b.credit_reward;
    }
    // Lowest to highest credit value
    return a.credit_reward - b.credit_reward || a.title.localeCompare(b.title);
  });
}

const PAUSE_REASON_LABELS: Record<string, string> = {
  SICK: "Sick Day",
  VACATION: "Vacation",
  EXAM: "Exams / Study",
  OTHER: "Family Break",
};

const SUGGEST_ICONS = ["📚", "🧹", "🛏️", "🪴", "🦷", "🛁", "💧", "🐶", "🎹", "⭐"];
const REWARD_REQUEST_ICONS = ["🎁", "🎮", "🍕", "🍦", "🚲", "🎬", "🎨", "🧸", "🎧", "⚽"];
const KID_AVATARS = ["🦊", "🐼", "🦁", "🦄", "🐸", "🚀", "🌟", "🦖"];

export default function KidDashboard() {
  const router = useRouter();
  const { isPhone } = useDeviceProfile();
  const [data, setData] = useState<KidDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("quests");
  const [questSort, setQuestSort] = useState<QuestSortOption>("smart_time");
  const [goalsExpanded, setGoalsExpanded] = useState(false);
  const [questStatusFilter, setQuestStatusFilter] =
    useState<QuestStatusFilter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [unreadSummary, setUnreadSummary] = useState<UnreadMessageSummary>({
    total: 0,
    group: 0,
    directByPeerId: {},
  });
  const [popups, setPopups] = useState<InAppPopupAlert[]>([]);
  const firedReminderIdsRef = useRef<Set<number>>(new Set());
  const tabRef = useRef<Tab>(tab);
  const prevSnapshotRef = useRef<{
    unreadTotal: number;
    pendingLogIds: Set<number>;
    deliveredIds: Set<number>;
    reminderIds: Set<number>;
    completedGoalIds: Set<number>;
    allDailyDone: boolean;
  } | null>(null);

  useEffect(() => {
    tabRef.current = tab;
  }, [tab]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab");
    if (
      t === "quests" ||
      t === "stats" ||
      t === "shop" ||
      t === "messages" ||
      t === "purchases"
    ) {
      queueMicrotask(() => {
        if (active) setTab(t);
      });
    }
    try {
      const savedSort = window.localStorage.getItem(QUEST_SORT_STORAGE_KEY);
      if (
        savedSort === "smart_time" ||
        savedSort === "credits_asc" ||
        savedSort === "credits_desc" ||
        savedSort === "name_asc" ||
        savedSort === "instant_first" ||
        savedSort === "early_bird_first"
      ) {
        queueMicrotask(() => {
          if (active) setQuestSort(savedSort);
        });
      }
    } catch {
      // ignore storage errors
    }
    return () => {
      active = false;
    };
  }, []);

  const dismissPopup = useCallback((id: string) => {
    setPopups((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const dismissAllPopups = useCallback(() => {
    setPopups([]);
  }, []);

  const pushPopup = useCallback((alert: Omit<InAppPopupAlert, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setPopups((prev) => [{ ...alert, id }, ...prev].slice(0, 3));
    window.setTimeout(() => {
      setPopups((prev) => prev.filter((p) => p.id !== id));
    }, 6500);
  }, []);
  const [cashCreditsMap, setCashCreditsMap] = useState<Record<number, string>>(
    {}
  );

  // Scroll-triggered slow coin drop & counter count-up state
  const heroRef = useRef<HTMLElement | null>(null);
  const [isHeroVisible, setIsHeroVisible] = useState(false);
  const [displayedCredits, setDisplayedCredits] = useState<number | null>(null);
  const displayedCreditsRef = useRef<number | null>(null);
  const [pendingDrop, setPendingDrop] = useState(0);
  const [dropTrigger, setDropTrigger] = useState(0);
  const [droppedAmount, setDroppedAmount] = useState(0);
  const [pendingSpend, setPendingSpend] = useState(0);
  const [breakTrigger, setBreakTrigger] = useState(0);
  const [breakFromCredits, setBreakFromCredits] = useState(0);
  const [breakToCredits, setBreakToCredits] = useState(0);
  const [upgradeTrigger, setUpgradeTrigger] = useState(0);
  const [upgradeFromCredits, setUpgradeFromCredits] = useState(0);
  const [upgradeToCredits, setUpgradeToCredits] = useState(0);
  const [animCycle, setAnimCycle] = useState(0);
  const animTimerRef = useRef<number | null>(null);
  const coinCascadeCancelRef = useRef<(() => void) | null>(null);
  const isAnimatingRef = useRef(false);
  const dashboardVersionRef = useRef<string | null>(null);

  // Custom icon & theme modal
  const [iconModalOpen, setIconModalOpen] = useState(false);
  const [customIcon, setCustomIcon] = useState("🦊");
  const [draftTheme, setDraftTheme] = useState<ThemeId>("indigo");
  const [draftParticle, setDraftParticle] = useState<ParticleChoice>("sync");
  const [draftBankSkin, setDraftBankSkin] = useState<BankSkinId>("none");
  const [draftBankMotion, setDraftBankMotion] = useState<BankMotionId>("none");
  const [draftBankGlow, setDraftBankGlow] = useState<BankGlowId>("none");
  const [pinBusy, setPinBusy] = useState(false);

  useEffect(() => {
    if (!data?.profile || iconModalOpen) return;
    applyPreferredTheme(data.profile.color_theme, data.profile.particle_theme);
  }, [data?.profile, iconModalOpen]);

  // Bonus credit request modal
  const [bonusOpen, setBonusOpen] = useState(false);
  const [bonusTitle, setBonusTitle] = useState("");
  const [bonusCredits, setBonusCredits] = useState("15");
  const [bonusReason, setBonusReason] = useState("");

  // Suggest new habit/chore modal
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestTitle, setSuggestTitle] = useState("");
  const [suggestDesc, setSuggestDesc] = useState("");
  const [suggestIcon, setSuggestIcon] = useState("⭐");
  const [suggestCategory, setSuggestCategory] = useState<"HABIT" | "CHORE">(
    "HABIT"
  );
  const [suggestCadence, setSuggestCadence] = useState<
    "DAILY" | "WEEKLY" | "ONE_TIME"
  >("DAILY");
  const [suggestScope, setSuggestScope] = useState<
    "PERSONAL" | "HOUSEHOLD_SHARED"
  >("PERSONAL");

  // Request new reward modal
  const [rewardReqOpen, setRewardReqOpen] = useState(false);
  const [rewardReqTitle, setRewardReqTitle] = useState("");
  const [rewardReqDesc, setRewardReqDesc] = useState("");
  const [rewardReqIcon, setRewardReqIcon] = useState("🎁");
  const [rewardReqCredits, setRewardReqCredits] = useState("");

  // Timed reminder modal (self-reminders for classes, practice, etc.)
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [dismissingRemId, setDismissingRemId] = useState<number | null>(null);

  // Quest check-in modal (optional comment for all quests, compulsory photo for parent check-in)
  const [checkInQuest, setCheckInQuest] = useState<QuestWithProgress | null>(
    null
  );
  const [checkInComment, setCheckInComment] = useState("");
  const [checkInPhotos, setCheckInPhotos] = useState<string[]>([]);
  const [checkInError, setCheckInError] = useState<string | null>(null);
  const [compressingPhotos, setCompressingPhotos] = useState(false);

  const updateDisplayed = useCallback((val: number) => {
    displayedCreditsRef.current = val;
    setDisplayedCredits(val);
  }, []);

  const syncCreditsState = useCallback(
    (kidId: number, actualCredits: number) => {
      if (isAnimatingRef.current) return;

      const key = `chorequest_seen_credits_${kidId}`;
      let seenRaw: string | null = null;
      try {
        seenRaw = sessionStorage.getItem(key);
      } catch {
        seenRaw = null;
      }

      if (seenRaw === null) {
        try {
          sessionStorage.setItem(key, String(actualCredits));
        } catch {
          // ignore
        }
        updateDisplayed(actualCredits);
        setPendingDrop(0);
        setPendingSpend(0);
        return;
      }

      const seen = Number(seenRaw);
      if (Number.isNaN(seen)) {
        updateDisplayed(actualCredits);
        setPendingDrop(0);
        setPendingSpend(0);
        return;
      }

      if (actualCredits > seen) {
        if (displayedCreditsRef.current === null) {
          updateDisplayed(seen);
        }
        setPendingDrop(actualCredits - seen);
        setPendingSpend(0);
      } else if (actualCredits < seen) {
        if (displayedCreditsRef.current === null) {
          updateDisplayed(seen);
        }
        setPendingSpend(seen - actualCredits);
        setPendingDrop(0);
      } else if (displayedCreditsRef.current === null) {
        updateDisplayed(actualCredits);
      }
    },
    [updateDisplayed]
  );

  const applyDashboardSnapshot = useCallback(
    (typed: KidDashboardData) => {
      const nextUnread = typed.unreadMessages ?? {
        total: 0,
        group: 0,
        directByPeerId: {},
      };
      setUnreadSummary(nextUnread);

      const nextPendingLogIds = new Set(
        typed.recentLogs
          .filter((l) => l.status === "PENDING_APPROVAL")
          .map((l) => l.id)
      );
      const nextDeliveredIds = new Set(
        typed.redemptions
          .filter((r) => r.status === "PARENT_DELIVERED")
          .map((r) => r.id)
      );
      const nextReminderIds = new Set((typed.reminders || []).map((r) => r.id));
      const nextCompletedGoalIds = new Set(
        (typed.creditGoals || []).filter((g) => g.is_completed).map((g) => g.id)
      );

      const nextDailyQuests = typed.quests.filter((q) => q.cadence === "DAILY");
      const nextAllDailyDone =
        nextDailyQuests.length > 0 &&
        nextDailyQuests.every(
          (q) => !q.can_complete && q.completed_count >= q.max_per_period
        );

      const prev = prevSnapshotRef.current;
      const nowMs = Date.now();
      if (!prev) {
        let sessionFired: number[] = [];
        try {
          const raw = sessionStorage.getItem(
            `chorequest_fired_rems_${typed.profile.id}`
          );
          if (raw) sessionFired = JSON.parse(raw) as number[];
        } catch {
          sessionFired = [];
        }
        const sessionSet = new Set(sessionFired);
        for (const rem of typed.reminders || []) {
          if (!rem.event_at) {
            firedReminderIdsRef.current.add(rem.id);
            continue;
          }
          const remMs = Date.parse(rem.remind_at);
          if (
            sessionSet.has(rem.id) ||
            (Number.isFinite(remMs) && nowMs - remMs > 5 * 60_000)
          ) {
            firedReminderIdsRef.current.add(rem.id);
          }
        }
      }
      if (prev) {
        if (nextUnread.total > prev.unreadTotal && tabRef.current !== "messages") {
          pushPopup({
            title: "💬 New Message",
            body: `You have ${nextUnread.total} unread message${nextUnread.total === 1 ? "" : "s"}.`,
            actionLabel: "View Chat",
            onAction: () => setTab("messages"),
          });
        }
        const newReminder = (typed.reminders || []).find(
          (rem) => !prev.reminderIds.has(rem.id)
        );
        if (newReminder) {
          if (!newReminder.event_at) {
            firedReminderIdsRef.current.add(newReminder.id);
            pushPopup({
              title: `⏰ Reminder from ${newReminder.parent_name}`,
              body: newReminder.message,
              actionLabel: "View Quests",
              onAction: () => setTab("quests"),
            });
          } else {
            const remMs = Date.parse(newReminder.remind_at);
            if (
              Number.isFinite(remMs) &&
              remMs > nowMs + 5000 &&
              newReminder.parent_id !== typed.profile.id
            ) {
              pushPopup({
                title: `📅 Reminder Scheduled by ${newReminder.parent_name}`,
                body: `${newReminder.title} — alert at ${formatReminderDateTime(newReminder.remind_at)}`,
                actionLabel: "View",
                onAction: () => setTab("quests"),
              });
            }
          }
        }
        if (typed.dailyStreakBonus && typed.dailyStreakBonus.credits > 0) {
          pushPopup({
            title: `🔥 ${typed.dailyStreakBonus.streakDays}-Day Streak Bonus!`,
            body: `+${typed.dailyStreakBonus.credits} free credits dropped into your savings!`,
            actionLabel: "Awesome!",
            onAction: () => window.scrollTo({ top: 0, behavior: "smooth" }),
          });
        }
        if (
          typed.dailyInvestmentBonus &&
          typed.dailyInvestmentBonus.credits > 0
        ) {
          const intervalLabel =
            typed.dailyInvestmentBonus.intervalDays === 1
              ? "Daily"
              : `Every ${typed.dailyInvestmentBonus.intervalDays}d`;
          pushPopup({
            title: `📈 ${intervalLabel} ${typed.dailyInvestmentBonus.percent}% Investment Bonus!`,
            body: `+${typed.dailyInvestmentBonus.credits} credits earned on your ${typed.dailyInvestmentBonus.baseSavings} cr savings!`,
            actionLabel: "Nice!",
            onAction: () => window.scrollTo({ top: 0, behavior: "smooth" }),
          });
        }
        const newlyDelivered = typed.redemptions.find(
          (r) => r.status === "PARENT_DELIVERED" && !prev.deliveredIds.has(r.id)
        );
        if (newlyDelivered) {
          pushPopup({
            title: "🎁 Reward Given — Tick I Got It!",
            body: `${newlyDelivered.icon_snapshot} ${newlyDelivered.title_snapshot}`,
            actionLabel: "View",
            onAction: () => window.scrollTo({ top: 0, behavior: "smooth" }),
          });
        }
        const newlyCredited = typed.recentLogs.find(
          (l) => l.status === "CREDITED" && prev.pendingLogIds.has(l.id)
        );
        if (newlyCredited) {
          const isPartial =
            Boolean(newlyCredited.quest_credit_reward) &&
            newlyCredited.credits_awarded <
              (newlyCredited.quest_credit_reward ?? newlyCredited.credits_awarded);
          pushPopup({
            title: isPartial
              ? `🌗 Partial Reward! +${newlyCredited.credits_awarded}/${newlyCredited.quest_credit_reward} Credits`
              : `✅ Quest Approved! +${newlyCredited.credits_awarded} Credits`,
            body: `${newlyCredited.quest_icon} ${newlyCredited.quest_title}`,
          });
        }
        const newlyRejected = typed.recentLogs.find(
          (l) => l.status === "REJECTED" && prev.pendingLogIds.has(l.id)
        );
        if (newlyRejected) {
          pushPopup({
            title: `❌ Check-In Not Approved`,
            body: newlyRejected.parent_note
              ? `${newlyRejected.quest_icon} ${newlyRejected.quest_title} — "${newlyRejected.parent_note}"`
              : `${newlyRejected.quest_icon} ${newlyRejected.quest_title}`,
          });
        }
        const newlyCompletedGoal = (typed.creditGoals || []).find(
          (g) => g.is_completed && !prev.completedGoalIds.has(g.id)
        );
        if (newlyCompletedGoal) {
          playSound("celebrate");
          pushPopup({
            title: "🎯 Credit Goal Reached!",
            body: `${newlyCompletedGoal.title}: ${newlyCompletedGoal.earned_credits}/${newlyCompletedGoal.target_credits} credits earned!`,
          });
        }
        if (nextAllDailyDone && !prev.allDailyDone) {
          playSound("celebrate");
          pushPopup({
            title: "🎉 Daily Sweep Complete!",
            body: "You finished every single daily habit & chore today — incredible work!",
          });
        }
      }

      prevSnapshotRef.current = {
        unreadTotal: nextUnread.total,
        pendingLogIds: nextPendingLogIds,
        deliveredIds: nextDeliveredIds,
        reminderIds: nextReminderIds,
        completedGoalIds: nextCompletedGoalIds,
        allDailyDone: nextAllDailyDone,
      };
    },
    [pushPopup]
  );

  const loadDashboard = useCallback(
    async (signal?: AbortSignal, conditional = false) => {
      try {
        const v = conditional ? dashboardVersionRef.current : null;
        const url = v ? `/api/dashboard?v=${encodeURIComponent(v)}` : "/api/dashboard";
        const res = await fetch(url, {
          cache: "no-store",
          signal,
        });
        if (signal?.aborted) return;
        if (res.status === 204) return;
        if (res.status === 401) {
          clearClientCaches();
          router.replace("/");
          return;
        }
        const json = await res.json();
        if (signal?.aborted) return;
        if (!res.ok) {
          setBanner({ type: "error", text: json.error || "Failed to load" });
          return;
        }
        if (json.role !== "KID") {
          clearClientCaches();
          router.replace("/parent");
          return;
        }
        const typed = json as KidDashboardData;
        dashboardVersionRef.current = typed.version ?? null;
        writeCachedDashboard("KID", typed);
        setData(typed);
        setCustomIcon(typed.profile.avatar_emoji);
        syncCreditsState(
          typed.profile.id,
          typed.wallet.saved_credits ?? typed.wallet.available_credits
        );
        applyDashboardSnapshot(typed);
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setBanner({ type: "error", text: "Network error loading dashboard" });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [router, syncCreditsState, applyDashboardSnapshot]
  );

  const handleDismissReminder = useCallback(
    async (remId: number, mode: "dismiss" | "next" = "dismiss") => {
      playSound("tap");
      setDismissingRemId(remId);
      try {
        const qs = mode === "next" ? "?mode=next" : "";
        const res = await fetch(`/api/reminders/${remId}${qs}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          const json = await res.json().catch(() => ({}));
          playSound("pinError");
          setBanner({
            type: "error",
            text: json.error || "Could not dismiss reminder",
          });
          return;
        }
        if (mode === "next") {
          firedReminderIdsRef.current.delete(remId);
        } else {
          firedReminderIdsRef.current.add(remId);
        }
        await loadDashboard();
      } catch {
        setBanner({ type: "error", text: "Network error dismissing reminder" });
      } finally {
        setDismissingRemId(null);
      }
    },
    [loadDashboard]
  );

  const triggerScheduledReminderAlert = useCallback(
    (rem: KidReminder) => {
      if (firedReminderIdsRef.current.has(rem.id)) return;
      firedReminderIdsRef.current.add(rem.id);
      try {
        const key = `chorequest_fired_rems_${rem.kid_id}`;
        const existing = sessionStorage.getItem(key);
        const list = existing ? (JSON.parse(existing) as number[]) : [];
        if (!list.includes(rem.id)) {
          list.push(rem.id);
          sessionStorage.setItem(key, JSON.stringify(list.slice(-50)));
        }
      } catch {
        // ignore storage restrictions
      }

      pushPopup({
        title: `⏰ ${rem.title || "Reminder"}`,
        body: rem.message,
        actionLabel:
          rem.repeat_rule && rem.repeat_rule !== "NONE" ? "Next Repeat" : "Got it",
        onAction: () => {
          void handleDismissReminder(
            rem.id,
            rem.repeat_rule && rem.repeat_rule !== "NONE" ? "next" : "dismiss"
          );
        },
      });

      if (
        typeof window !== "undefined" &&
        "Notification" in window &&
        Notification.permission === "granted" &&
        "serviceWorker" in navigator
      ) {
        navigator.serviceWorker.ready
          .then((reg) =>
            reg.showNotification(`⏰ ${rem.title || "Reminder"}`, {
              body: rem.message,
              icon: "/icon-192.png",
              badge: "/icon-192.png",
              tag: `kid-reminder-${rem.id}`,
              data: { url: "/kid" },
            })
          )
          .catch(() => {});
      }
    },
    [pushPopup, handleDismissReminder]
  );

  // Arm live client-side timers so scheduled alerts fire right on time even between polls
  useEffect(() => {
    if (!data?.reminders || data.reminders.length === 0) return;
    const timers: number[] = [];
    const nowMs = Date.now();
    const MAX_TIMEOUT_MS = 24 * 60 * 60 * 1000;

    for (const rem of data.reminders) {
      if (!rem.event_at || firedReminderIdsRef.current.has(rem.id)) continue;
      const remindMs = Date.parse(rem.remind_at);
      if (!Number.isFinite(remindMs)) continue;
      const delay = remindMs - nowMs;
      if (delay > MAX_TIMEOUT_MS) continue;
      const timerId = window.setTimeout(
        () => triggerScheduledReminderAlert(rem),
        Math.max(25, delay)
      );
      timers.push(timerId);
    }

    return () => {
      for (const timerId of timers) window.clearTimeout(timerId);
    };
  }, [data?.reminders, triggerScheduledReminderAlert]);

  useEffect(() => {
    const ctrl = new AbortController();
    const cached = readCachedDashboard<KidDashboardData>("KID");
    if (cached) {
      dashboardVersionRef.current = cached.version;
      queueMicrotask(() => {
        if (ctrl.signal.aborted) return;
        setData(cached.data);
        setCustomIcon(cached.data.profile.avatar_emoji);
        syncCreditsState(
          cached.data.profile.id,
          cached.data.wallet.saved_credits ?? cached.data.wallet.available_credits
        );
        applyDashboardSnapshot(cached.data);
        setLoading(false);
      });
    }

    const url = cached?.version
      ? `/api/dashboard?v=${encodeURIComponent(cached.version)}`
      : "/api/dashboard";
    fetch(url, { cache: "no-store", signal: ctrl.signal })
      .then(async (res) => {
        if (ctrl.signal.aborted || res.status === 204) return;
        if (res.status === 401) {
          clearClientCaches();
          router.replace("/");
          return;
        }
        const json = await res.json();
        if (ctrl.signal.aborted) return;
        if (!res.ok) {
          setBanner({ type: "error", text: json.error || "Failed to load" });
          return;
        }
        if (json.role !== "KID") {
          clearClientCaches();
          router.replace("/parent");
          return;
        }
        const typed = json as KidDashboardData;
        dashboardVersionRef.current = typed.version ?? null;
        writeCachedDashboard("KID", typed);
        setData(typed);
        setCustomIcon(typed.profile.avatar_emoji);
        syncCreditsState(
          typed.profile.id,
          typed.wallet.saved_credits ?? typed.wallet.available_credits
        );
        applyDashboardSnapshot(typed);
      })
      .catch((err) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        if (!cached) {
          setBanner({ type: "error", text: "Network error loading dashboard" });
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [router, syncCreditsState, applyDashboardSnapshot]);

  // Adaptive foreground poll (30s active / 90s idle / paused after 15m unattended)
  useAdaptivePoll(
    () => {
      if (!isAnimatingRef.current) {
        void loadDashboard(undefined, true);
      }
    },
    { activeMs: 30000, idleMs: 90000 }
  );

  // Observe whether Credits Hero is visible in viewport
  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;

    const checkHeroInView = () => {
      if (document.body.style.position === "fixed") return;
      const r = el.getBoundingClientRect();
      if (r.height <= 0) return;
      const visibleH =
        Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
      setIsHeroVisible(visibleH / r.height >= 0.65);
    };

    const obs = new IntersectionObserver(
      (entries) => {
        if (document.body.style.position === "fixed") return;
        for (const entry of entries) {
          setIsHeroVisible(entry.isIntersecting);
        }
      },
      { threshold: 0.65 }
    );
    obs.observe(el);
    window.addEventListener("scroll", checkHeroInView, { passive: true });
    window.addEventListener("resize", checkHeroInView, { passive: true });
    checkHeroInView();
    return () => {
      obs.disconnect();
      window.removeEventListener("scroll", checkHeroInView);
      window.removeEventListener("resize", checkHeroInView);
    };
  }, [loading]);

  // Trigger slow coin drop + slow counter count-up ONLY when Credits Hero is visible
  useEffect(() => {
    if (!data || !isHeroVisible || pendingDrop <= 0 || isAnimatingRef.current) {
      return;
    }

    const target = data.wallet.saved_credits ?? data.wallet.available_credits;
    const start = displayedCreditsRef.current ?? target - pendingDrop;
    const delta = target - start;
    if (delta <= 0) return;

    const kidId = data.profile.id;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const timer = window.setTimeout(() => {
      isAnimatingRef.current = true;
      setPendingDrop(0);

      if (prefersReduced) {
        try {
          sessionStorage.setItem(
            `chorequest_seen_credits_${kidId}`,
            String(target)
          );
        } catch {
          // ignore
        }
        updateDisplayed(target);
        isAnimatingRef.current = false;
        return;
      }

      const crossesToVault = start < 500 && target >= 500;
      coinCascadeCancelRef.current?.();
      if (crossesToVault) {
        setUpgradeFromCredits(start);
        setUpgradeToCredits(target);
        setUpgradeTrigger((t) => t + 1);
        playSound("piggyBreak");
        coinCascadeCancelRef.current = playCoinCascade(
          Math.min(8, Math.max(4, Math.ceil(delta / 25))),
          {
            initialDelayMs: 1150,
            intervalMs: 210,
          }
        );
      } else {
        setDroppedAmount(delta);
        setDropTrigger((t) => t + 1);
        coinCascadeCancelRef.current = playCoinCascade(
          Math.min(8, Math.max(3, Math.ceil(delta / 20))),
          {
            initialDelayMs: 120,
            intervalMs: 185,
          }
        );
      }

      if (animTimerRef.current) clearInterval(animTimerRef.current);
      const durationMs = crossesToVault ? 4900 : 2000;
      const startTime = performance.now();

      animTimerRef.current = window.setInterval(() => {
        const progress = Math.min(1, (performance.now() - startTime) / durationMs);
        const countProgress = crossesToVault
          ? progress < 0.24
            ? 0
            : Math.min(1, (progress - 0.24) / 0.72)
          : progress;
        const eased = 1 - Math.pow(1 - countProgress, 2.2);
        updateDisplayed(Math.round(start + delta * eased));
        if (progress >= 1) {
          if (animTimerRef.current) {
            clearInterval(animTimerRef.current);
            animTimerRef.current = null;
          }
          try {
            sessionStorage.setItem(
              `chorequest_seen_credits_${kidId}`,
              String(target)
            );
          } catch {
            // ignore
          }
          updateDisplayed(target);
          isAnimatingRef.current = false;
          setAnimCycle((c) => c + 1);
        }
      }, 32);
    }, 90);

    return () => clearTimeout(timer);
  }, [data, isHeroVisible, pendingDrop, animCycle, updateDisplayed]);

  // Trigger 4.0s piggy/vault break animation & count-down ONLY when Credits Hero is visible
  useEffect(() => {
    if (!data || !isHeroVisible || pendingSpend <= 0 || isAnimatingRef.current) {
      return;
    }

    const target = data.wallet.saved_credits ?? data.wallet.available_credits;
    const start = displayedCreditsRef.current ?? target + pendingSpend;
    const diff = start - target;
    if (diff <= 0) return;

    const kidId = data.profile.id;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const timer = window.setTimeout(() => {
      isAnimatingRef.current = true;
      setPendingSpend(0);

      if (prefersReduced) {
        try {
          sessionStorage.setItem(
            `chorequest_seen_credits_${kidId}`,
            String(target)
          );
        } catch {
          // ignore
        }
        updateDisplayed(target);
        isAnimatingRef.current = false;
        return;
      }

      const crossesToPiggy = start >= 500 && target < 500;
      coinCascadeCancelRef.current?.();
      if (crossesToPiggy) {
        setBreakFromCredits(start);
        setBreakToCredits(target);
        setBreakTrigger((t) => t + 1);
        playSound("piggyBreak");
        coinCascadeCancelRef.current = playCoinCascade(6, {
          initialDelayMs: 1350,
          intervalMs: 210,
        });
      } else {
        playSound("tap");
      }

      if (animTimerRef.current) clearInterval(animTimerRef.current);
      const durationMs = crossesToPiggy ? 4650 : 1400;
      const startTime = performance.now();

      animTimerRef.current = window.setInterval(() => {
        const progress = Math.min(
          1,
          (performance.now() - startTime) / durationMs
        );
        const countProgress = crossesToPiggy
          ? progress < 0.22
            ? 0
            : Math.min(1, (progress - 0.22) / 0.72)
          : progress;
        const eased = 1 - Math.pow(1 - countProgress, 2);
        updateDisplayed(Math.round(start - diff * eased));
        if (progress >= 1) {
          if (animTimerRef.current) {
            clearInterval(animTimerRef.current);
            animTimerRef.current = null;
          }
          try {
            sessionStorage.setItem(
              `chorequest_seen_credits_${kidId}`,
              String(target)
            );
          } catch {
            // ignore
          }
          updateDisplayed(target);
          isAnimatingRef.current = false;
          setAnimCycle((c) => c + 1);
        }
      }, 32);
    }, 90);

    return () => clearTimeout(timer);
  }, [data, isHeroVisible, pendingSpend, animCycle, updateDisplayed]);

  useEffect(() => {
    return () => {
      if (animTimerRef.current) clearInterval(animTimerRef.current);
      coinCascadeCancelRef.current?.();
    };
  }, []);

  async function handleSwitchProfile() {
    playSound("logoutSwoosh");
    clearClientCaches();
    await fetch("/api/session", { method: "DELETE" });
    router.push("/?switch=1");
  }

  async function handleSetMainDevice() {
    const res = await fetch("/api/device-primary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profileId: profile.id }),
    });
    if (res.ok) {
      playSound("pinSuccess");
      setBanner({
        type: "success",
        text: `This device is now set mainly for ${profile.name}! Opening ChoreQuest here will sign you right in.`,
      });
      await loadDashboard();
    }
  }

  function closeCustomizeModal() {
    if (data?.profile) {
      applyPreferredTheme(data.profile.color_theme, data.profile.particle_theme);
      setDraftBankSkin(resolveBankSkinId(data.profile.bank_skin));
      setDraftBankMotion(resolveBankMotionId(data.profile.bank_motion));
      setDraftBankGlow(resolveBankGlowId(data.profile.bank_glow));
    }
    setIconModalOpen(false);
  }

  async function handleSaveCustomIcon(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = customIcon.trim();
    if (!cleaned) return;
    setBusyId("save-icon");
    try {
      const res = await fetch("/api/profiles/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          avatar_emoji: cleaned,
          color_theme: draftTheme,
          particle_theme: draftParticle,
          bank_skin: draftBankSkin,
          bank_motion: draftBankMotion,
          bank_glow: draftBankGlow,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Could not update profile" });
        return;
      }
      applyThemeToDocument(draftTheme, draftParticle);
      setIconModalOpen(false);
      setBanner({ type: "success", text: "Saved your icon, theme & bank skin!" });
      await loadDashboard();
    } catch {
      setBanner({ type: "error", text: "Network error updating profile" });
    } finally {
      setBusyId(null);
    }
  }

  async function handleTogglePinReward(rewardId: number | null) {
    setPinBusy(true);
    try {
      const res = await fetch("/api/profiles/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned_reward_id: rewardId }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Could not update pinned target" });
        return;
      }
      setBanner({
        type: "success",
        text: rewardId ? "Pinned reward target to your home screen!" : "Unpinned reward target.",
      });
      await loadDashboard();
    } catch {
      setBanner({ type: "error", text: "Network error updating pinned target" });
    } finally {
      setPinBusy(false);
    }
  }

  function openCheckInModal(quest: QuestWithProgress) {
    setCheckInQuest(quest);
    setCheckInComment("");
    setCheckInPhotos([]);
    setCheckInError(null);
  }

  async function handleSelectCheckInFiles(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;

    const remaining = 3 - checkInPhotos.length;
    if (remaining <= 0) {
      setCheckInError("You can attach up to 3 photos.");
      return;
    }

    setCheckInError(null);
    setCompressingPhotos(true);
    try {
      const processed: string[] = [];
      for (const file of files.slice(0, remaining)) {
        const compressed = await compressImageFileToDataUrl(file);
        processed.push(compressed);
      }
      setCheckInPhotos((prev) => [...prev, ...processed].slice(0, 3));
      playSound("questSubmit");
    } catch (err) {
      setCheckInError(
        err instanceof Error ? err.message : "Could not process selected photo"
      );
    } finally {
      setCompressingPhotos(false);
    }
  }

  async function handleSubmitCheckIn(e: React.FormEvent) {
    e.preventDefault();
    if (!checkInQuest) return;
    if (
      checkInQuest.verification_mode === "PARENT_APPROVAL" &&
      checkInPhotos.length === 0
    ) {
      setCheckInError("Please attach at least one photo for parent check-in.");
      return;
    }

    setBusyId(`quest-${checkInQuest.id}`);
    setCheckInError(null);
    setBanner(null);
    try {
      const res = await fetch(`/api/quests/${checkInQuest.id}/log`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          note: checkInComment.trim() || undefined,
          photos: checkInPhotos,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setCheckInError(json.error || "Could not log quest");
        return;
      }
      const completedQuest = checkInQuest;
      playSound(
        completedQuest.verification_mode === "AUTO_TRUST"
          ? "questClaim"
          : "questSubmit"
      );
      setCheckInQuest(null);
      setCheckInComment("");
      setCheckInPhotos([]);
      setBanner({
        type: "success",
        text:
          completedQuest.verification_mode === "AUTO_TRUST"
            ? isHeroVisible
              ? `Awesome! +${completedQuest.credit_reward} credits earned — dropping into your Piggy Bank!`
              : `Awesome! +${completedQuest.credit_reward} credits earned — scroll up to drop them into your Piggy Bank!`
            : `Submitted "${completedQuest.title}" with photo proof for parent check-in!`,
      });
      await loadDashboard();
    } catch {
      setCheckInError("Failed to log quest");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSubmitBonus(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("bonus-submit");
    setBanner(null);
    try {
      const res = await fetch("/api/bonus-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: bonusTitle,
          requestedCredits: Number(bonusCredits),
          reason: bonusReason,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setBanner({
          type: "error",
          text: json.error || "Could not send bonus request",
        });
        return;
      }
      playSound("questSubmit");
      setBonusOpen(false);
      setBonusTitle("");
      setBonusReason("");
      setBanner({
        type: "success",
        text: `Asked your parent for +${bonusCredits} bonus credits!`,
      });
      await loadDashboard();
    } catch {
      setBanner({ type: "error", text: "Network error sending bonus request" });
    } finally {
      setBusyId(null);
    }
  }

  async function handleSubmitQuestSuggestion(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("suggest-submit");
    setBanner(null);
    try {
      const res = await fetch("/api/quest-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: suggestTitle,
          description: suggestDesc,
          icon: suggestIcon.trim() || "⭐",
          category: suggestCategory,
          suggested_cadence: suggestCadence,
          suggested_scope: suggestScope,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setBanner({
          type: "error",
          text: json.error || "Could not send suggestion",
        });
        return;
      }
      playSound("questSubmit");
      setSuggestOpen(false);
      setSuggestTitle("");
      setSuggestDesc("");
      setBanner({
        type: "success",
        text: `Suggested "${suggestTitle}"! Your parent can now set its credit price.`,
      });
      await loadDashboard();
    } catch {
      setBanner({ type: "error", text: "Network error sending suggestion" });
    } finally {
      setBusyId(null);
    }
  }

  async function handleSubmitRewardRequest(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("reward-req-submit");
    setBanner(null);
    try {
      const res = await fetch("/api/reward-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: rewardReqTitle,
          description: rewardReqDesc,
          icon: rewardReqIcon.trim() || "🎁",
          suggested_credits: rewardReqCredits.trim()
            ? Number(rewardReqCredits)
            : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setBanner({
          type: "error",
          text: json.error || "Could not send reward request",
        });
        return;
      }
      playSound("questSubmit");
      const submittedTitle = rewardReqTitle;
      setRewardReqOpen(false);
      setRewardReqTitle("");
      setRewardReqDesc("");
      setRewardReqIcon("🎁");
      setRewardReqCredits("");
      setBanner({
        type: "success",
        text: `Requested "${submittedTitle}"! Your parent can now add it to the Reward Shop.`,
      });
      await loadDashboard();
    } catch {
      setBanner({ type: "error", text: "Network error requesting reward" });
    } finally {
      setBusyId(null);
    }
  }

  async function handleBuyReward(reward: Reward) {
    setBusyId(`buy-${reward.id}`);
    setBanner(null);
    const minCash = data?.household.min_cashout_credits || 100;
    const customCredits =
      reward.type === "CASH_OUT"
        ? Number(
            cashCreditsMap[reward.id] ?? Math.max(reward.credit_cost, minCash)
          )
        : undefined;
    try {
      const res = await fetch("/api/redemptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rewardId: reward.id, customCredits }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setBanner({ type: "error", text: json.error || "Purchase failed" });
        return;
      }
      playSound("rewardBuy");
      setBanner({
        type: "success",
        text: `Requested "${reward.title}"! Credits are held in escrow until you receive it and tick Done.`,
      });
      await loadDashboard();
    } catch {
      setBanner({ type: "error", text: "Network error purchasing reward" });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRedemptionAction(
    redemptionId: number,
    action: "CONFIRM_RECEIVED" | "CANCEL"
  ) {
    setBusyId(`red-${redemptionId}`);
    setBanner(null);
    try {
      const res = await fetch(`/api/redemptions/${redemptionId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setBanner({ type: "error", text: json.error || "Action failed" });
        return;
      }
      playSound(action === "CONFIRM_RECEIVED" ? "celebrate" : "tap");
      setBanner({
        type: "success",
        text:
          action === "CONFIRM_RECEIVED"
            ? "Confirmed received! Credits finalized from escrow."
            : "Purchase cancelled and credits returned to your wallet.",
      });
      await loadDashboard();
    } catch {
      setBanner({ type: "error", text: "Failed to update purchase" });
    } finally {
      setBusyId(null);
    }
  }

  if (loading || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="text-4xl animate-bounce">🚀</div>
          <p className="text-slate-300 font-medium">Loading your quests...</p>
        </div>
      </div>
    );
  }

  const {
    household,
    profile,
    isBonusMuted,
    wallet,
    quests,
    rewards,
    redemptions,
    bonusRequests,
    questRequests,
    rewardRequests,
    messagePeers,
    recentLogs,
  } = data;

  const shownCredits =
    displayedCredits !== null
      ? displayedCredits
      : (wallet.saved_credits ?? wallet.available_credits);
  const shownMoneyMinor = previewCashMinor(
    Math.max(0, shownCredits),
    household.rate_credits,
    household.rate_money_minor
  );

  const nowMinutesOfDay = getLocalMinutesOfDay(household.timezone);
  const habitsRaw = quests.filter((q) => q.category === "HABIT");
  const choresRaw = quests.filter((q) => q.category === "CHORE");
  const habits = sortAndFilterQuests(
    habitsRaw,
    questSort,
    questStatusFilter,
    nowMinutesOfDay
  );
  const chores = sortAndFilterQuests(
    choresRaw,
    questSort,
    questStatusFilter,
    nowMinutesOfDay
  );
  const todoQuestCount = quests.filter((q) => q.can_complete).length;
  const doneQuestCount = quests.filter((q) => !q.can_complete).length;
  const dailyQuests = quests.filter((q) => q.cadence === "DAILY");
  const dailyCompletedAny = dailyQuests.some(
    (q) => q.completed_count > 0 || q.pending_count > 0
  );
  const allDailyDone =
    dailyQuests.length > 0 &&
    dailyQuests.every(
      (q) => !q.can_complete && q.completed_count >= q.max_per_period
    );
  const allDailyAccountedFor =
    dailyQuests.length > 0 &&
    !allDailyDone &&
    dailyQuests.every(
      (q) =>
        !q.can_complete &&
        q.completed_count + q.pending_count >= q.max_per_period
    );
  const localClockHHMM = getLocalClockHHMM(household.timezone);
  const isStreakAtRisk =
    !data.activePause &&
    wallet.streak_days >= 1 &&
    !dailyCompletedAny &&
    localClockHHMM >= "18:00";
  const activeRedemptions = redemptions.filter(
    (r) => r.status === "REQUESTED" || r.status === "PARENT_DELIVERED"
  );
  const pendingBonuses = bonusRequests.filter((b) => b.status === "PENDING");
  const pendingRewardReqs = rewardRequests.filter(
    (rr) => rr.status === "PENDING"
  );

  return (
    <div
      className={`min-h-screen overflow-x-clip ${
        isPhone
          ? "pt-[calc(4.1rem+env(safe-area-inset-top))] pb-28"
          : "pb-20"
      }`}
    >
      <header
        className={`${
          isPhone
            ? "fixed top-0 inset-x-0 bg-[var(--theme-chrome)] [backface-visibility:hidden]"
            : "sticky top-0 bg-slate-950/85 backdrop-blur-xl"
        } z-30 border-b border-white/10 pt-[env(safe-area-inset-top)]`}
      >
        <div className="max-w-5xl mx-auto px-3.5 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => {
              const pref = readDeviceThemePreference();
              setCustomIcon(profile.avatar_emoji);
              setDraftTheme(pref?.themeId ?? resolveThemeId(profile.color_theme));
              setDraftParticle(
                pref?.particleChoice ?? resolveParticleChoice(profile.particle_theme)
              );
              setDraftBankSkin(resolveBankSkinId(profile.bank_skin));
              setDraftBankMotion(resolveBankMotionId(profile.bank_motion));
              setDraftBankGlow(resolveBankGlowId(profile.bank_glow));
              setIconModalOpen(true);
            }}
            className="flex items-center gap-2.5 sm:gap-3 min-w-0 group text-left rounded-2xl p-1 -m-1 hover:bg-white/5 transition"
            title="Click to customize your icon & theme"
            aria-label="Customize your profile icon and theme"
          >
            <div className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-br from-indigo-500/25 to-amber-500/20 border border-white/15 flex items-center justify-center text-2xl shrink-0 group-hover:scale-105 transition">
              {profile.avatar_emoji}
              <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-slate-900 border border-white/20 flex items-center justify-center">
                <Pencil className="w-2.5 h-2.5 text-amber-300" />
              </span>
            </div>
            <div className="min-w-0">
              <div className="font-bold text-white leading-tight truncate flex items-center gap-1.5">
                <span className="truncate">Hi, {profile.name}!</span>
              </div>
              <div className="text-xs text-slate-400 truncate">
                {household.icon || "🏆"} {household.name}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <SoundToggle compact={isPhone} />
            <button
              type="button"
              onClick={handleSwitchProfile}
              aria-label="Switch profile"
              title="Switch profile"
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/15 bg-slate-900/70 hover:bg-slate-800 text-xs font-semibold text-slate-200 transition"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span className={isPhone ? "" : "hidden sm:inline"}>
                {isPhone ? "Switch" : "Switch Profile"}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Scroll-up pill when new credits or spend-break animation is waiting off-screen */}
      {!isHeroVisible && (pendingDrop > 0 || pendingSpend > 0) && (
        <div className="fixed top-[calc(4.4rem+env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-1.5rem)] animate-fade-slide-up">
          <button
            type="button"
            onClick={() => {
              playSound("loginSwoosh");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className={`inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-full text-slate-950 text-xs font-extrabold shadow-xl text-center leading-tight transition ${
              pendingSpend > 0
                ? "bg-rose-400 hover:bg-rose-300 shadow-rose-500/30"
                : "bg-amber-400 hover:bg-amber-300 shadow-amber-500/30"
            }`}
          >
            <ArrowUp className="w-3.5 h-3.5 animate-bounce shrink-0" />
            <span className="truncate max-w-[78vw] sm:max-w-none">
              {pendingSpend > 0
                ? shownCredits >= 500 && wallet.available_credits < 500
                  ? `-${pendingSpend} Credits Spent! Vault Break Ready — Scroll up`
                  : `-${pendingSpend} Credits Spent! Scroll up`
                : shownCredits < 500 && wallet.available_credits >= 500
                  ? `+${pendingDrop} Credits! Vault Unlock Ready — Scroll up`
                  : `+${pendingDrop} Credits Ready! Scroll up`}
            </span>
          </button>
        </div>
      )}

      <main className="max-w-5xl mx-auto px-3.5 sm:px-4 pt-4 sm:pt-6 space-y-4 sm:space-y-6">
        {/* Wallet Hero + Right-Anchored 3D Piggy Bank / 3D Infinite Vault */}
        <section
          id="credits-hero"
          ref={heroRef}
          className={`relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900/95 via-indigo-950/90 to-slate-900/95 border border-white/15 shadow-2xl shadow-black/50 backdrop-blur-xl ${
            isPhone ? "p-4 space-y-4" : "p-5 sm:p-7"
          }`}
        >
          <div
            className={
              isPhone
                ? "space-y-4"
                : "grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] items-center gap-6"
            }
          >
            <div className={isPhone ? "flex items-center justify-between gap-2" : "space-y-5 min-w-0"}>
              <div className={`space-y-1 ${isPhone ? "min-w-0 flex-1 text-left" : "text-center md:text-left"}`}>
                <div
                  className={`text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-indigo-200 flex items-center gap-1.5 ${
                    isPhone ? "justify-start" : "justify-center md:justify-start"
                  }`}
                >
                  <Coins className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-yellow-300 shrink-0" />
                  {wallet.locked_credits > 0 ? "Total Saved Credits" : "Available Credits"}
                </div>
                <div
                  className={`${
                    isPhone ? "text-4xl" : "text-5xl sm:text-6xl"
                  } font-extrabold tracking-tight tabular-nums text-yellow-300 drop-shadow-[0_0_18px_rgba(253,224,71,0.25)]`}
                >
                  {shownCredits}
                </div>
                {wallet.locked_credits > 0 && (
                  <div className="text-[11px] sm:text-xs font-semibold text-indigo-200 tabular-nums">
                    Spendable: <strong className="text-white">{wallet.available_credits} cr</strong>
                  </div>
                )}
                <div className="text-xs sm:text-sm text-slate-300 tabular-nums">
                  Worth{" "}
                  <strong className="text-white inline-block min-w-[3.5rem] sm:min-w-[4.5rem] tabular-nums">
                    {formatMoney(shownMoneyMinor, household.currency_symbol)}
                  </strong>
                  {!isPhone && (
                    <span className="text-slate-400">
                      {" "}
                      ({household.rate_credits} ={" "}
                      {formatMoney(
                        household.rate_money_minor,
                        household.currency_symbol
                      )}
                      )
                    </span>
                  )}
                </div>
                {isPhone && (
                  <div className="text-[10px] text-slate-400 tabular-nums">
                    {household.rate_credits} cr ={" "}
                    {formatMoney(
                      household.rate_money_minor,
                      household.currency_symbol
                    )}
                  </div>
                )}
                {(wallet.saved_credits ?? wallet.available_credits) < 0 && (
                  <div className="inline-flex items-center gap-1.5 mt-1.5 bg-rose-500/20 border border-rose-400/35 rounded-xl px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-rose-200">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Credit Debt: Earn {Math.abs(wallet.saved_credits ?? wallet.available_credits)} credits back!
                  </div>
                )}
              </div>

              {isPhone && (
                <div className="flex items-center justify-end shrink-0">
                  <PiggyBank
                    credits={shownCredits}
                    moneyMinor={shownMoneyMinor}
                    currencySymbol={household.currency_symbol}
                    skin={
                      iconModalOpen
                        ? draftBankSkin
                        : resolveBankSkinId(profile.bank_skin)
                    }
                    motion={
                      iconModalOpen
                        ? draftBankMotion
                        : resolveBankMotionId(profile.bank_motion)
                    }
                    glow={
                      iconModalOpen
                        ? draftBankGlow
                        : resolveBankGlowId(profile.bank_glow)
                    }
                    dropTrigger={dropTrigger}
                    droppedAmount={droppedAmount}
                    breakTrigger={breakTrigger}
                    breakFromCredits={breakFromCredits}
                    breakToCredits={breakToCredits}
                    upgradeTrigger={upgradeTrigger}
                    upgradeFromCredits={upgradeFromCredits}
                    upgradeToCredits={upgradeToCredits}
                  />
                </div>
              )}
            </div>

            {!isPhone && (
              <div className="flex items-center justify-center md:justify-end shrink-0">
                <PiggyBank
                  credits={shownCredits}
                  moneyMinor={shownMoneyMinor}
                  currencySymbol={household.currency_symbol}
                  skin={
                    iconModalOpen
                      ? draftBankSkin
                      : resolveBankSkinId(profile.bank_skin)
                  }
                  motion={
                    iconModalOpen
                      ? draftBankMotion
                      : resolveBankMotionId(profile.bank_motion)
                  }
                  glow={
                    iconModalOpen
                      ? draftBankGlow
                      : resolveBankGlowId(profile.bank_glow)
                  }
                  dropTrigger={dropTrigger}
                  droppedAmount={droppedAmount}
                  breakTrigger={breakTrigger}
                  breakFromCredits={breakFromCredits}
                  breakToCredits={breakToCredits}
                  upgradeTrigger={upgradeTrigger}
                  upgradeFromCredits={upgradeFromCredits}
                  upgradeToCredits={upgradeToCredits}
                />
              </div>
            )}
          </div>
          <div className="mt-4 space-y-2.5">
            {Boolean(household.investment_bonus_enabled) &&
              (wallet.saved_credits ?? wallet.available_credits) > 0 && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-500/15 border border-sky-400/30 text-[11px] font-bold text-sky-200 max-w-full tabular-nums">
                  <span>📈</span>
                  <span className="truncate">
                    {Math.round(household.investment_bonus_bps ?? 200) / 100}%
                    Bonus: +
                    {Math.floor(
                      (Math.trunc(
                        wallet.saved_credits ?? wallet.available_credits
                      ) *
                        Math.trunc(household.investment_bonus_bps ?? 200) +
                        9999) /
                        10000
                    )}{" "}
                    cr{" "}
                    {(household.investment_bonus_interval_days ?? 1) === 1
                      ? "daily"
                      : `every ${household.investment_bonus_interval_days}d`}
                  </span>
                </div>
              )}
            {data.activePause && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-500/20 border border-sky-300/35 text-xs font-bold text-sky-100 max-w-full">
                <Snowflake className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span className="truncate">
                  Streak Frozen ·{" "}
                  {PAUSE_REASON_LABELS[data.activePause.reason] ?? "Paused"} until{" "}
                  {data.activePause.end_day_key}
                </span>
              </div>
            )}
            <SavingsLockControl
              spendableCredits={wallet.available_credits}
              lockedCredits={wallet.locked_credits}
              fullSafeLocked={Boolean(wallet.full_safe_locked)}
              onUpdated={loadDashboard}
              onSuccess={(text) => setBanner({ type: "success", text })}
              onError={(text) => setBanner({ type: "error", text })}
            />
            {(() => {
              const pinnedReward = profile.pinned_reward_id
                ? rewards.find((r) => r.id === profile.pinned_reward_id)
                : null;
              if (!pinnedReward) return null;
              const goalPace =
                (data.creditGoals || []).find((g) => g.avg_daily_credits > 0)
                  ?.avg_daily_credits ??
                (data.weeklyDigest ? data.weeklyDigest.earned_7d / 7 : 0);
              return (
                <PinnedRewardCard
                  reward={pinnedReward}
                  savedCredits={wallet.saved_credits ?? wallet.available_credits}
                  availableCredits={wallet.available_credits}
                  avgDailyCredits={goalPace}
                  buying={busyId === `buy-${pinnedReward.id}`}
                  unpinning={pinBusy}
                  onBuyNow={handleBuyReward}
                  onUnpin={() => handleTogglePinReward(null)}
                />
              );
            })()}
          </div>
        </section>

        <StatusWidgets
          goals={data.creditGoals || []}
          streakDays={wallet.streak_days}
          todayCompletedCount={
            wallet.today_completed_count ??
            dailyQuests.reduce((sum, q) => sum + q.completed_count, 0)
          }
          todayPendingCount={
            wallet.today_pending_count ??
            dailyQuests.reduce((sum, q) => sum + q.pending_count, 0)
          }
          allDailyDone={wallet.today_daily_all_done ?? allDailyDone}
          activePause={data.activePause}
          onGoalClick={() => {
            setGoalsExpanded(true);
            requestAnimationFrame(() => {
              document
                .getElementById("credit-goals-card")
                ?.scrollIntoView({ behavior: "smooth", block: "center" });
            });
          }}
        />

        <CreditGoalsCard
          goals={data.creditGoals || []}
          expanded={goalsExpanded}
          onToggleExpand={setGoalsExpanded}
          onRefresh={loadDashboard}
          onSuccess={(text) => setBanner({ type: "success", text })}
          onError={(text) => setBanner({ type: "error", text })}
        />

        <NotificationManager
          profileId={profile.id}
          profileName={profile.name}
          primaryProfile={data.primaryProfile}
          canSetMain={data.primaryProfile?.role !== "PARENT"}
          onSetMainDevice={handleSetMainDevice}
          popups={popups}
          onDismissPopup={dismissPopup}
          onDismissAllPopups={dismissAllPopups}
        />

        {isBonusMuted && (
          <div className="rounded-2xl bg-amber-500/15 border border-amber-400/30 px-4 py-3 text-xs sm:text-sm text-amber-100 flex items-center gap-2.5">
            <VolumeX className="w-4 h-4 text-amber-300 shrink-0" />
            <span>
              <strong>Bonus requests are paused for 24h</strong> by a parent
              {profile.bonus_muted_until
                ? ` (until ${new Date(profile.bonus_muted_until).toLocaleString()})`
                : ""}
              . Regular daily quests and messaging still work!
            </span>
          </div>
        )}

        {banner && (
          <div
            className={`rounded-2xl px-4 py-3 text-sm font-medium flex items-center justify-between gap-2 border animate-fade-slide-up ${
              banner.type === "success"
                ? "bg-emerald-500/15 border-emerald-400/30 text-emerald-200"
                : "bg-rose-500/15 border-rose-400/30 text-rose-200"
            }`}
          >
            <span>{banner.text}</span>
            <button
              onClick={() => {
                playSound("modalClose");
                setBanner(null);
              }}
              className="text-xs underline opacity-75 hover:opacity-100 shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Prominent Pending Receipt Confirmation Strip */}
        {activeRedemptions.length > 0 && tab !== "purchases" && (
          <section className="rounded-3xl bg-amber-500/10 border border-amber-400/35 p-4 sm:p-5 space-y-3 shadow-xs animate-fade-slide-up">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-amber-200 flex items-center gap-2 text-sm sm:text-base">
                <Gift className="w-5 h-5 text-amber-400" />
                Rewards Waiting for Confirmation ({activeRedemptions.length})
              </h2>
              <span className="text-xs font-medium text-amber-200/80">
                Tick &ldquo;I Got It!&rdquo; after you receive the item
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {activeRedemptions.map((r) => (
                <div
                  key={r.id}
                  className="bg-slate-900/85 rounded-2xl border border-amber-400/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="text-3xl shrink-0">{r.icon_snapshot}</div>
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">
                        {r.title_snapshot}
                      </div>
                      <div className="text-xs text-slate-300">
                        {r.credit_cost_snapshot} credits held
                        {r.cash_value_snapshot !== null && (
                          <>
                            {" "}
                            (
                            {formatMoney(
                              r.cash_value_snapshot,
                              household.currency_symbol
                            )}
                            )
                          </>
                        )}
                      </div>
                      <span
                        className={`inline-block mt-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                          r.status === "PARENT_DELIVERED"
                            ? "bg-emerald-500/20 text-emerald-200"
                            : "bg-amber-500/20 text-amber-200"
                        }`}
                      >
                        {r.status === "PARENT_DELIVERED"
                          ? "Parent handed it over — tick to finalize!"
                          : "Waiting for parent"}
                      </span>
                    </div>
                  </div>
                  <div className="flex sm:flex-col gap-1.5 shrink-0">
                    <button
                      onClick={() =>
                        handleRedemptionAction(r.id, "CONFIRM_RECEIVED")
                      }
                      disabled={busyId === `red-${r.id}`}
                      className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold shadow-xs transition active:scale-95"
                    >
                      ✓ I Got It!
                    </button>
                    {r.status === "REQUESTED" && (
                      <button
                        onClick={() => handleRedemptionAction(r.id, "CANCEL")}
                        disabled={busyId === `red-${r.id}`}
                        className="px-3 py-1.5 rounded-xl border border-white/15 hover:bg-white/5 text-slate-300 text-[11px] font-semibold"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Navigation Tabs + Action Shortcuts (Tabs move to bottom dock on phone) */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          {!isPhone && (
            <div className="flex gap-1.5 bg-slate-900/80 p-1.5 rounded-2xl border border-white/10 shadow-xs overflow-x-auto max-w-full no-scrollbar">
              <button
                onClick={() => {
                  playSound("tap");
                  setTab("quests");
                }}
                className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                  tab === "quests"
                    ? "bg-indigo-500 text-white shadow-sm"
                    : "text-slate-300 hover:bg-white/5"
                }`}
              >
                <Sparkles className="w-4 h-4" />
                Quests & Habits
              </button>
              <button
                onClick={() => {
                  playSound("tap");
                  setTab("stats");
                }}
                className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                  tab === "stats"
                    ? "bg-indigo-500 text-white shadow-sm"
                    : "text-slate-300 hover:bg-white/5"
                }`}
              >
                <BarChart3 className="w-4 h-4" />
                Analytics
              </button>
              <button
                onClick={() => {
                  playSound("tap");
                  setTab("shop");
                }}
                className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                  tab === "shop"
                    ? "bg-indigo-500 text-white shadow-sm"
                    : "text-slate-300 hover:bg-white/5"
                }`}
              >
                <ShoppingBag className="w-4 h-4" />
                Reward Shop
              </button>
              <button
                onClick={() => {
                  playSound("tap");
                  setTab("messages");
                }}
                className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                  tab === "messages"
                    ? "bg-indigo-500 text-white shadow-sm"
                    : "text-slate-300 hover:bg-white/5"
                }`}
              >
                <MessageCircle className="w-4 h-4" />
                <span>Messages</span>
                {unreadSummary.total > 0 && (
                  <span
                    aria-label={`${unreadSummary.total} unread messages`}
                    className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[11px] font-extrabold inline-flex items-center justify-center shadow-sm shadow-rose-500/40 animate-badge-pop"
                  >
                    {unreadSummary.total > 99 ? "99+" : unreadSummary.total}
                  </span>
                )}
              </button>
              <button
                onClick={() => {
                  playSound("tap");
                  setTab("purchases");
                }}
                className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                  tab === "purchases"
                    ? "bg-indigo-500 text-white shadow-sm"
                    : "text-slate-300 hover:bg-white/5"
                }`}
              >
                <History className="w-4 h-4" />
                History
              </button>
            </div>
          )}

          <div className={`${isPhone ? `grid ${isBonusMuted ? "grid-cols-3" : "grid-cols-4"} w-full gap-1.5` : "flex flex-wrap w-full sm:w-auto gap-2"}`}>
            <button
              onClick={() => {
                playSound("tap");
                setReminderModalOpen(true);
              }}
              className={`${
                isPhone
                  ? "min-h-[46px] flex-col gap-0.5 px-1.5 py-1.5 text-[10px]"
                  : "min-h-[40px] px-3 py-2 text-xs gap-1.5"
              } rounded-2xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 text-amber-200 font-bold shadow-xs transition flex items-center justify-center`}
            >
              <AlarmClock className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {isPhone ? "Remind" : "Set Reminder"}
                {(data.reminders || []).length > 0 ? ` (${(data.reminders || []).length})` : ""}
              </span>
            </button>
            <button
              onClick={() => setSuggestOpen(true)}
              className={`${
                isPhone
                  ? "min-h-[46px] flex-col gap-0.5 px-1.5 py-1.5 text-[10px]"
                  : "min-h-[40px] px-3 py-2 text-xs gap-1.5"
              } rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold shadow-xs transition flex items-center justify-center`}
            >
              <Lightbulb className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {isPhone ? "Suggest" : "Suggest Quest"}
              </span>
            </button>
            <button
              onClick={() => setRewardReqOpen(true)}
              className={`${
                isPhone
                  ? "min-h-[46px] flex-col gap-0.5 px-1.5 py-1.5 text-[10px]"
                  : "min-h-[40px] px-3 py-2 text-xs gap-1.5"
              } rounded-2xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/35 text-indigo-100 font-bold shadow-xs transition flex items-center justify-center`}
            >
              <Gift className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {isPhone ? "Wish" : "Request Reward"}
                {pendingRewardReqs.length > 0 ? ` (${pendingRewardReqs.length})` : ""}
              </span>
            </button>
            {!isBonusMuted && (
              <button
                onClick={() => setBonusOpen(true)}
                className={`${
                  isPhone
                    ? "min-h-[46px] flex-col gap-0.5 px-1.5 py-1.5 text-[10px]"
                    : "min-h-[40px] px-3.5 py-2 text-xs gap-1.5"
                } rounded-2xl bg-gradient-to-r from-amber-400 to-yellow-300 hover:from-amber-300 hover:to-yellow-200 text-slate-950 font-bold shadow-xs transition flex items-center justify-center`}
              >
                <HandHeart className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {isPhone ? "Bonus" : "Ask Bonus"}
                  {pendingBonuses.length > 0 ? ` (${pendingBonuses.length})` : ""}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Tab 1: Quests & Habits */}
        {tab === "quests" && (
          <div className="space-y-8 animate-fade-slide-up">
            {allDailyDone && (
              <section className="rounded-3xl border border-amber-300/45 bg-gradient-to-r from-amber-500/20 via-emerald-500/15 to-amber-500/20 p-4 sm:p-5 shadow-lg shadow-amber-500/10 flex items-center gap-3.5">
                <div className="text-3xl shrink-0">🎉</div>
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-extrabold text-amber-200">
                    Daily Sweep Complete!
                  </h2>
                  <p className="text-xs sm:text-sm text-emerald-100/90">
                    Every daily habit and chore is checked off today — awesome consistency!
                  </p>
                </div>
              </section>
            )}

            {allDailyAccountedFor && (
              <section className="rounded-3xl border border-indigo-400/35 bg-indigo-500/12 p-4 sm:p-5 shadow-lg flex items-center gap-3.5">
                <div className="text-2xl shrink-0">⏳</div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-indigo-100">
                    All daily quests submitted!
                  </h2>
                  <p className="text-xs text-slate-300">
                    Waiting on a parent to check in your remaining submissions.
                  </p>
                </div>
              </section>
            )}

            {isStreakAtRisk && (
              <section className="rounded-3xl border border-orange-400/40 bg-orange-500/15 p-4 shadow-lg flex items-center gap-3">
                <Flame className="w-6 h-6 text-orange-400 shrink-0" />
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold text-orange-200">
                    Keep your {wallet.streak_days}-day streak alive!
                  </h2>
                  <p className="text-xs text-orange-100/90">
                    Complete at least 1 daily habit before midnight to protect your streak.
                  </p>
                </div>
              </section>
            )}

            {(data.reminders || []).length > 0 && (
              <section className="rounded-3xl border border-amber-400/25 bg-slate-900/75 backdrop-blur-md p-4 sm:p-5 space-y-3 shadow-lg">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                    <BellRing className="w-4 h-4 text-amber-300" />
                    My Upcoming Reminders ({(data.reminders || []).length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      playSound("tap");
                      setReminderModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 text-xs font-bold text-amber-200 transition"
                  >
                    <AlarmClock className="w-3.5 h-3.5" />
                    + Add Reminder
                  </button>
                </div>
                <ActiveRemindersList
                  reminders={data.reminders || []}
                  busyId={dismissingRemId}
                  onDismiss={handleDismissReminder}
                />
              </section>
            )}
            {/* Quest Sort & Status Filter Toolbar */}
            {quests.length > 0 && (
              <div className="rounded-2xl bg-slate-900/75 border border-white/10 p-2.5 sm:px-3.5 flex flex-wrap items-center justify-between gap-2.5 shadow-sm">
                <div
                  role="group"
                  aria-label="Filter quests by status"
                  className="inline-flex items-center gap-1 bg-slate-950/70 p-1 rounded-xl border border-white/10"
                >
                  {(
                    [
                      { id: "all", label: `All (${quests.length})` },
                      { id: "todo", label: `To Do (${todoQuestCount})` },
                      { id: "done", label: `Done (${doneQuestCount})` },
                    ] as const
                  ).map((opt) => {
                    const active = questStatusFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          playSound("tap");
                          setQuestStatusFilter(opt.id);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap ${
                          active
                            ? "bg-indigo-500 text-white shadow-xs"
                            : "text-slate-300 hover:bg-white/5"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-300">
                  <ArrowUpDown className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span className="hidden sm:inline">Sort:</span>
                  <select
                    aria-label="Sort quests"
                    value={questSort}
                    onChange={(e) => {
                      const next = e.target.value as QuestSortOption;
                      playSound("tap");
                      setQuestSort(next);
                      try {
                        window.localStorage.setItem(QUEST_SORT_STORAGE_KEY, next);
                      } catch {
                        // ignore storage errors
                      }
                    }}
                    className="rounded-xl bg-slate-950 border border-white/15 px-2.5 py-1.5 text-xs font-bold text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  >
                    {QUEST_SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <QuestSection
              title="Daily Habits"
              subtitle="Personal routines you do every day"
              quests={habits}
              busyId={busyId}
              onComplete={openCheckInModal}
              emptyText={
                questStatusFilter === "todo"
                  ? "All daily habits are done!"
                  : questStatusFilter === "done"
                    ? "No completed habits yet today."
                    : undefined
              }
            />
            <QuestSection
              title="Household Chores"
              subtitle="Help out at home to earn bonus credits"
              quests={chores}
              busyId={busyId}
              onComplete={openCheckInModal}
              emptyText={
                questStatusFilter === "todo"
                  ? "All household chores are done!"
                  : questStatusFilter === "done"
                    ? "No completed chores yet today."
                    : undefined
              }
            />
          </div>
        )}

        {/* Tab 2: Stats */}
        {tab === "stats" && (
          <div className="space-y-4 animate-fade-slide-up">
            <EarningsChart
              currencySymbol={household.currency_symbol}
              fixedKidId={profile.id}
              title="My Analytics & Earnings"
              rateCredits={household.rate_credits}
              rateMoneyMinor={household.rate_money_minor}
              investmentEnabled={Boolean(household.investment_bonus_enabled)}
              investmentBps={household.investment_bonus_bps ?? 200}
              investmentIntervalDays={household.investment_bonus_interval_days ?? 1}
              timezone={household.timezone}
            />

            <ActivityHeatmapAndRecords
              fixedKidId={profile.id}
              refreshKey={
                (wallet.today_completed_count ?? 0) * 1000 +
                (wallet.saved_credits ?? wallet.available_credits)
              }
              timezone={household.timezone}
            />

            <section className="rounded-2xl border border-indigo-400/20 bg-slate-900/80 p-3.5 sm:p-5 space-y-3 shadow-lg">
              <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-indigo-300" />
                My Statistics
              </h2>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="rounded-2xl bg-slate-950/65 p-3 border border-amber-400/20">
                  <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
                    <Trophy className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    All-Time Earned
                  </div>
                  <div className="text-xl sm:text-2xl font-extrabold mt-1 tabular-nums text-amber-300">
                    {wallet.lifetime_earned}
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-950/65 p-3 border border-white/10">
                  <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    Held for Rewards
                  </div>
                  <div className="text-xl sm:text-2xl font-extrabold mt-1 tabular-nums text-white">
                    {wallet.escrow_credits}
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-950/65 p-3 border border-white/10">
                  <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    Approved Today
                  </div>
                  <div className="text-xl sm:text-2xl font-extrabold mt-1 tabular-nums text-white">
                    {wallet.today_completed_count ??
                      dailyQuests.reduce((sum, q) => sum + q.completed_count, 0)}
                  </div>
                  {(wallet.today_pending_count ??
                    dailyQuests.reduce((sum, q) => sum + q.pending_count, 0)) >
                    0 && (
                    <div className="text-[10px] font-semibold text-amber-300 mt-0.5 tabular-nums">
                      +
                      {wallet.today_pending_count ??
                        dailyQuests.reduce((sum, q) => sum + q.pending_count, 0)}{" "}
                      pending approval
                    </div>
                  )}
                </div>

                <div className="rounded-2xl bg-slate-950/65 p-3 border border-white/10">
                  <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                    Goals Reached
                  </div>
                  <div className="text-xl sm:text-2xl font-extrabold mt-1 tabular-nums text-indigo-200">
                    {(data.creditGoals || []).filter((g) => g.is_completed).length} /{" "}
                    {(data.creditGoals || []).length}
                  </div>
                </div>
              </div>
            </section>

            {data.weeklyDigest && (
              <KidWeeklyDigestCard digest={data.weeklyDigest} />
            )}
          </div>
        )}

        {/* Tab 2: Reward Shop */}
        {tab === "shop" && (
          <div className="space-y-4 animate-fade-slide-up">
            {wallet.locked_credits > 0 && (
              <div className="rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-2.5 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2">
                <span>
                  🔒 <strong>{wallet.locked_credits} cr</strong> locked in savings ·{" "}
                  <strong>{wallet.available_credits} cr</strong> spendable here
                </span>
                <span className="text-[11px] text-amber-200/80">
                  Tap 🔒 5× on top card to unlock
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 items-start gap-4">
              {rewards.map((reward, rIdx) => {
              const isCash = reward.type === "CASH_OUT";
              const minCash = household.min_cashout_credits || 100;
              const rawCash = cashCreditsMap[reward.id] ?? String(minCash);
              const parsedCash = Number(rawCash);
              const chosenCredits = isCash ? parsedCash : reward.credit_cost;
              const cashValid =
                !isCash ||
                (Number.isInteger(parsedCash) && parsedCash >= minCash);
              const cashPreviewMinor = isCash
                ? previewCashMinor(
                    Math.max(0, chosenCredits || 0),
                    household.rate_credits,
                    household.rate_money_minor
                  )
                : null;
              const outOfStock = reward.stock !== null && reward.stock <= 0;
              const canAfford =
                cashValid &&
                wallet.available_credits >= chosenCredits &&
                !outOfStock;

              return (
                <div
                  key={reward.id}
                  className="animate-card-enter bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-5 flex flex-col justify-between gap-4 shadow-lg hover:border-white/25 hover:-translate-y-0.5 transition duration-200"
                  style={{ "--stagger": rIdx } as React.CSSProperties}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-4xl">{reward.icon}</span>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {!isCash && (
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/30 tabular-nums">
                              {reward.credit_cost} cr
                            </span>
                            <button
                              type="button"
                              disabled={pinBusy}
                              onClick={() => {
                                playSound("tap");
                                handleTogglePinReward(
                                  profile.pinned_reward_id === reward.id
                                    ? null
                                    : reward.id
                                );
                              }}
                              title={
                                profile.pinned_reward_id === reward.id
                                  ? "Unpin from home screen"
                                  : "Save for this (pin to home screen)"
                              }
                              aria-label={
                                profile.pinned_reward_id === reward.id
                                  ? `Unpin ${reward.title}`
                                  : `Pin ${reward.title} as target`
                              }
                              className={`p-1.5 rounded-full border transition disabled:opacity-50 ${
                                profile.pinned_reward_id === reward.id
                                  ? "bg-amber-400/25 border-amber-400/60 text-amber-200"
                                  : "bg-slate-950/60 border-white/10 text-slate-400 hover:text-white hover:border-white/30"
                              }`}
                            >
                              {profile.pinned_reward_id === reward.id ? (
                                <PinOff className="w-3.5 h-3.5" />
                              ) : (
                                <Pin className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        )}
                        {reward.stock !== null && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white/10 text-slate-300">
                            {reward.stock} left
                          </span>
                        )}
                      </div>
                    </div>
                    <h3 className="text-lg font-bold text-white">
                      {reward.title}
                    </h3>
                    {reward.description && (
                      <p className="text-xs text-slate-400">
                        {reward.description}
                      </p>
                    )}

                    {isCash && (
                      <div className="pt-2 space-y-1.5">
                        <label className="block text-xs font-semibold text-slate-300">
                          Credits to convert (min {minCash}):
                        </label>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={minCash}
                          step={10}
                          value={rawCash}
                          onChange={(e) =>
                            setCashCreditsMap({
                              ...cashCreditsMap,
                              [reward.id]: e.target.value,
                            })
                          }
                          className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm font-semibold text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                        />
                        <div className="text-xs font-bold text-emerald-300">
                          ={" "}
                          {formatMoney(
                            cashPreviewMinor || 0,
                            household.currency_symbol
                          )}{" "}
                          real money
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    onClick={() => handleBuyReward(reward)}
                    disabled={!canAfford || busyId === `buy-${reward.id}`}
                    className={`w-full py-3 px-4 rounded-2xl font-bold text-sm transition flex items-center justify-center gap-2 active:scale-[0.98] tabular-nums ${
                      canAfford
                        ? "bg-indigo-500 hover:bg-indigo-400 text-white shadow-sm"
                        : "bg-slate-800/90 text-slate-300/80 cursor-not-allowed border border-white/10"
                    }`}
                  >
                    {outOfStock
                      ? "Out of Stock"
                      : !cashValid
                        ? `Minimum ${minCash} credits`
                        : canAfford
                          ? `Buy for ${chosenCredits} cr`
                          : `${chosenCredits} cr · Need ${Math.max(0, chosenCredits - wallet.available_credits)} more`}
                  </button>
                </div>
              );
            })}
            </div>
          </div>
        )}

        {/* Tab 3: Messages */}
        {tab === "messages" && (
          <div className="min-w-0 w-full">
            <FamilyMessages
              currentProfile={profile}
              peers={messagePeers}
              unreadSummary={unreadSummary}
              onUnreadChange={setUnreadSummary}
            />
          </div>
        )}

        {/* Tab 4: History */}
        {tab === "purchases" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 items-start gap-6 animate-fade-slide-up">
            <div className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-5 space-y-4">
              <h3 className="font-bold text-white">All Purchases</h3>
              {redemptions.length === 0 ? (
                <div className="rounded-2xl bg-slate-950/45 border border-white/10 p-5 text-center space-y-1">
                  <div className="text-2xl">🎁</div>
                  <p className="text-sm font-semibold text-slate-200">
                    No rewards bought yet
                  </p>
                  <p className="text-xs text-slate-400">
                    Save up credits and visit the Reward Shop anytime!
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {redemptions.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-950/60 border border-white/10"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-2xl shrink-0">{r.icon_snapshot}</span>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white truncate">
                            {r.title_snapshot}
                          </div>
                          <div className="text-xs text-slate-400">
                            {r.credit_cost_snapshot} credits
                            {r.cash_value_snapshot !== null &&
                              ` (${formatMoney(r.cash_value_snapshot, household.currency_symbol)})`}
                          </div>
                          {r.created_at && (
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {formatCompletedDateTime(r.created_at, household.timezone)}
                            </div>
                          )}
                        </div>
                      </div>
                      <StatusBadge status={r.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-5 space-y-4">
              <h3 className="font-bold text-white">
                My Suggested Habits & Chores
              </h3>
              {questRequests.length === 0 ? (
                <p className="text-sm text-slate-400">
                  No suggested quests yet. Tap &ldquo;Suggest Quest&rdquo; to pitch one!
                </p>
              ) : (
                <div className="space-y-2.5">
                  {questRequests.map((qr) => (
                    <div
                      key={qr.id}
                      className="p-3 rounded-2xl bg-slate-950/60 border border-white/10 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-white">
                          {qr.icon} {qr.title}
                        </span>
                        {qr.status === "APPROVED" && (
                          <span className="text-xs font-bold text-emerald-300 bg-emerald-500/20 px-2.5 py-0.5 rounded-full shrink-0">
                            Added!
                          </span>
                        )}
                        {qr.status === "PENDING" && (
                          <span className="text-xs font-bold text-amber-300 bg-amber-500/20 px-2.5 py-0.5 rounded-full shrink-0">
                            Parent Setting Price
                          </span>
                        )}
                        {qr.status === "REJECTED" && (
                          <span className="text-xs font-bold text-rose-300 bg-rose-500/20 px-2.5 py-0.5 rounded-full shrink-0">
                            Declined
                          </span>
                        )}
                      </div>
                      {qr.created_at && (
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {formatCompletedDateTime(qr.created_at, household.timezone)}
                        </div>
                      )}
                      {qr.parent_note && (
                        <p className="text-xs text-slate-400">
                          Parent note: {qr.parent_note}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-5 space-y-4">
              <h3 className="font-bold text-white">
                My Requested Rewards
              </h3>
              {rewardRequests.length === 0 ? (
                <p className="text-sm text-slate-400">
                  No reward requests yet. Tap &ldquo;Request Reward&rdquo; to pitch a new prize!
                </p>
              ) : (
                <div className="space-y-2.5">
                  {rewardRequests.map((rr) => (
                    <div
                      key={rr.id}
                      className="p-3 rounded-2xl bg-slate-950/60 border border-white/10 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-white">
                          {rr.icon} {rr.title}
                        </span>
                        {rr.status === "APPROVED" && (
                          <span className="text-xs font-bold text-emerald-300 bg-emerald-500/20 px-2.5 py-0.5 rounded-full shrink-0">
                            Added to Shop!
                          </span>
                        )}
                        {rr.status === "PENDING" && (
                          <span className="text-xs font-bold text-amber-300 bg-amber-500/20 px-2.5 py-0.5 rounded-full shrink-0">
                            Parent Reviewing
                          </span>
                        )}
                        {rr.status === "REJECTED" && (
                          <span className="text-xs font-bold text-rose-300 bg-rose-500/20 px-2.5 py-0.5 rounded-full shrink-0">
                            Declined
                          </span>
                        )}
                      </div>
                      {rr.suggested_credits && (
                        <div className="text-xs text-slate-400">
                          Suggested price: {rr.suggested_credits} credits
                        </div>
                      )}
                      {rr.created_at && (
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {formatCompletedDateTime(rr.created_at, household.timezone)}
                        </div>
                      )}
                      {rr.parent_note && (
                        <p className="text-xs text-slate-400">
                          Parent note: {rr.parent_note}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-5 space-y-4">
              <h3 className="font-bold text-white">Bonus Credit Requests</h3>
              {bonusRequests.length === 0 ? (
                <p className="text-sm text-slate-400">
                  No bonus credit requests sent yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {bonusRequests.map((b) => (
                    <div
                      key={b.id}
                      className="p-3 rounded-2xl bg-slate-950/60 border border-white/10 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-white">
                          {b.title}
                        </span>
                        {b.status === "APPROVED" && (
                          <span className="text-xs font-bold text-emerald-300 bg-emerald-500/20 px-2.5 py-0.5 rounded-full shrink-0 tabular-nums">
                            Approved +{b.approved_credits}
                          </span>
                        )}
                        {b.status === "PENDING" && (
                          <span className="text-xs font-bold text-amber-300 bg-amber-500/20 px-2.5 py-0.5 rounded-full shrink-0 tabular-nums">
                            Pending +{b.requested_credits}
                          </span>
                        )}
                        {b.status === "REJECTED" && (
                          <span className="text-xs font-bold text-rose-300 bg-rose-500/20 px-2.5 py-0.5 rounded-full shrink-0">
                            Declined
                          </span>
                        )}
                      </div>
                      {b.created_at && (
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {formatCompletedDateTime(b.created_at, household.timezone)}
                        </div>
                      )}
                      {b.parent_note && (
                        <p className="text-xs text-slate-400">
                          Parent note: {b.parent_note}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-2 bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-5 space-y-4">
              <h3 className="font-bold text-white">Recent Quest Log</h3>
              {recentLogs.length === 0 ? (
                <p className="text-sm text-slate-400">No quests logged yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {recentLogs.slice(0, 12).map((l) => {
                    const logPhotos = parseQuestPhotos(l.photos_json);
                    const isDatePeriod = /^\d{4}-\d{2}-\d{2}$/.test(l.period_key);
                    return (
                      <div
                        key={l.id}
                        className="flex items-start justify-between gap-3 p-3 rounded-2xl bg-slate-950/60 border border-white/10"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="text-xl shrink-0">{l.quest_icon}</span>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate">
                              {l.quest_title}
                            </div>
                            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-2">
                              {!isDatePeriod && (
                                <>
                                  <span>{l.period_key}</span>
                                  <span>•</span>
                                </>
                              )}
                              <span>
                                Completed{" "}
                                {formatCompletedDateTime(
                                  l.completed_at || l.logged_at,
                                  household.timezone
                                )}
                              </span>
                            </div>
                            {l.note && (
                              <p className="mt-1 text-xs text-slate-200 italic break-words">
                                &ldquo;{l.note}&rdquo;
                              </p>
                            )}
                            {l.parent_note && (
                              <p className="mt-1 text-xs text-rose-200 bg-rose-500/10 border border-rose-400/20 rounded-lg px-2 py-1 break-words">
                                Parent note: {l.parent_note}
                              </p>
                            )}
                            <PhotoAttachments
                              photos={logPhotos}
                              label={l.quest_title}
                              compact
                            />
                          </div>
                        </div>
                        <div className="shrink-0">
                          {l.status === "CREDITED" && (
                            <span
                              className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                                l.quest_credit_reward &&
                                l.credits_awarded < l.quest_credit_reward
                                  ? "text-amber-200 bg-amber-500/20 border border-amber-400/30"
                                  : "text-emerald-300 bg-emerald-500/20"
                              }`}
                            >
                              {l.quest_credit_reward &&
                              l.credits_awarded < l.quest_credit_reward
                                ? `Partial +${l.credits_awarded}/${l.quest_credit_reward}`
                                : `+${l.credits_awarded}`}
                            </span>
                          )}
                          {l.status === "PENDING_APPROVAL" && (
                            <span className="text-xs font-bold text-amber-300 bg-amber-500/20 px-2.5 py-1 rounded-full">
                              Pending
                            </span>
                          )}
                          {l.status === "REJECTED" && (
                            <span className="text-xs font-bold text-rose-300 bg-rose-500/20 px-2.5 py-1 rounded-full">
                              Rejected
                            </span>
                          )}
                          {l.status === "REVOKED" && (
                            <span className="text-xs font-bold text-rose-300 bg-rose-500/20 px-2.5 py-1 rounded-full">
                              Revoked
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Customize Profile Icon & Theme Modal */}
      <Modal
        open={iconModalOpen}
        onClose={closeCustomizeModal}
        maxWidthClass="max-w-lg"
        title="Customize Profile & Theme"
      >
        <form onSubmit={handleSaveCustomIcon} className="space-y-4">
          <CustomIconPicker
            label="Profile Icon"
            value={customIcon}
            onChange={setCustomIcon}
            presets={KID_AVATARS}
          />
          <ThemePicker
            themeId={draftTheme}
            onThemeChange={(nextTheme) => {
              setDraftTheme(nextTheme);
              applyThemeToDocument(nextTheme, draftParticle, false);
            }}
            particleChoice={draftParticle}
            onParticleChange={(nextParticle) => {
              setDraftParticle(nextParticle);
              applyThemeToDocument(draftTheme, nextParticle, false);
            }}
          />

          <div className="space-y-3.5 pt-2 border-t border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  3D Bank Skin
                </span>
                <span className="text-[11px] font-semibold text-amber-300 truncate">
                  {BANK_SKINS.find((s) => s.id === draftBankSkin)?.name ?? "None (Classic)"}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    playSound("tap");
                    setDraftBankSkin("none");
                    setDraftBankMotion("none");
                    setDraftBankGlow("none");
                  }}
                  className="px-2 py-1 rounded-full bg-slate-900 hover:bg-white/10 border border-white/15 text-[10px] font-bold text-slate-200 transition"
                >
                  Reset Classic
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playSound("tap");
                    setDraftBankSkin(getSkinIdForTheme(draftTheme));
                  }}
                  className="px-2.5 py-1 rounded-full bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-[10px] font-bold text-indigo-100 transition"
                >
                  Match Theme
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90 flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                <span>Color-Shifting Skins</span>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {BANK_SKINS.filter((s) => s.id === "none" || s.animation !== "none").map((skin) => {
                  const selected = draftBankSkin === skin.id;
                  return (
                    <button
                      key={skin.id}
                      type="button"
                      onClick={() => {
                        playSound("tap");
                        setDraftBankSkin(skin.id);
                      }}
                      title={skin.name}
                      aria-label={`${skin.name} skin`}
                      aria-pressed={selected}
                      className={`relative flex flex-col items-center gap-1 p-1.5 rounded-xl border transition ${
                        selected
                          ? "border-amber-300 bg-white/10 ring-1 ring-amber-300/60"
                          : "border-white/10 bg-slate-950/60 hover:border-white/25"
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full border-2 shadow-inner ${
                          skin.animation !== "none" ? "animate-[spin_6s_linear_infinite]" : ""
                        }`}
                        style={{
                          background: skin.swatchCss,
                          borderColor: selected ? "#fef08a" : "rgba(255,255,255,0.28)",
                        }}
                      />
                      <span className="text-[9px] font-bold text-white truncate w-full text-center">
                        {skin.shortName}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Theme-Matched Skins
              </div>
              <div className="grid grid-cols-4 gap-2">
                {BANK_SKINS.filter((s) => s.id !== "none" && s.animation === "none").map((skin) => {
                  const selected = draftBankSkin === skin.id;
                  const isThemeMatch = skin.matchesTheme === draftTheme;
                  return (
                    <button
                      key={skin.id}
                      type="button"
                      onClick={() => {
                        playSound("tap");
                        setDraftBankSkin(skin.id);
                      }}
                      title={skin.name}
                      aria-label={`${skin.name} skin`}
                      aria-pressed={selected}
                      className={`relative flex flex-col items-center gap-1 p-1.5 rounded-xl border transition ${
                        selected
                          ? "border-amber-300 bg-white/10 ring-1 ring-amber-300/60"
                          : "border-white/10 bg-slate-950/60 hover:border-white/25"
                      }`}
                    >
                      {isThemeMatch && (
                        <span className="absolute -top-1.5 right-1 px-1 py-0 rounded-full bg-indigo-500 text-[8px] font-extrabold text-white leading-tight">
                          Match
                        </span>
                      )}
                      <span
                        className="w-6 h-6 rounded-full border-2 shadow-inner"
                        style={{
                          background: skin.swatchCss,
                          borderColor: selected ? "#fef08a" : "rgba(255,255,255,0.22)",
                        }}
                      />
                      <span className="text-[9px] font-bold text-slate-200 truncate w-full text-center">
                        {skin.shortName}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-300">
                Movement Effect
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {BANK_MOTIONS.map((m) => {
                  const selected = draftBankMotion === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        playSound("tap");
                        setDraftBankMotion(m.id);
                      }}
                      title={m.desc}
                      aria-label={`${m.name} movement`}
                      aria-pressed={selected}
                      className={`py-1.5 px-1 rounded-xl border text-[10px] font-bold transition ${
                        selected
                          ? "border-amber-300 bg-amber-400/20 text-amber-100"
                          : "border-white/10 bg-slate-950/60 text-slate-300 hover:border-white/25"
                      }`}
                    >
                      {m.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-300">
                Glow Effect
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {BANK_GLOWS.map((g) => {
                  const selected = draftBankGlow === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        playSound("tap");
                        setDraftBankGlow(g.id);
                      }}
                      title={g.desc}
                      aria-label={`${g.name} glow`}
                      aria-pressed={selected}
                      className={`py-1.5 px-2 rounded-xl border text-[10px] font-bold transition ${
                        selected
                          ? "border-amber-300 bg-amber-400/20 text-amber-100"
                          : "border-white/10 bg-slate-950/60 text-slate-300 hover:border-white/25"
                      }`}
                    >
                      {g.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={closeCustomizeModal}
              className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === "save-icon" || !customIcon.trim()}
              className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-sm font-bold text-white"
            >
              Save Profile
            </button>
          </div>
        </form>
      </Modal>

      {/* Ask for Bonus Credits Modal */}
      <Modal
        open={bonusOpen}
        onClose={() => setBonusOpen(false)}
        title={
          <>
            <HandHeart className="w-5 h-5 text-amber-400" />
            Ask for Bonus Credits
          </>
        }
      >
        <p className="text-xs text-slate-400">
          Tell your parent about an extra helpful chore or good habit you did!
        </p>
        <form onSubmit={handleSubmitBonus} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              What did you do?
            </label>
            <input
              type="text"
              required
              value={bonusTitle}
              onChange={(e) => setBonusTitle(e.target.value)}
              placeholder="e.g. Helped fold all towels neatly"
              className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              How many bonus credits?
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={5000}
              required
              value={bonusCredits}
              onChange={(e) => setBonusCredits(e.target.value)}
              className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm font-semibold text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Details (optional)
            </label>
            <textarea
              rows={2}
              value={bonusReason}
              onChange={(e) => setBonusReason(e.target.value)}
              placeholder="Add any extra note for your parent..."
              className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => setBonusOpen(false)}
              className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === "bonus-submit"}
              className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-sm font-bold text-white"
            >
              {busyId === "bonus-submit" ? "Sending..." : "Send Request"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Timed Event Reminder Modal */}
      <Modal
        open={reminderModalOpen}
        onClose={() => setReminderModalOpen(false)}
        title={
          <>
            <AlarmClock className="w-5 h-5 text-amber-400" />
            Set a Reminder
          </>
        }
      >
        <p className="text-xs text-slate-400">
          Schedule a reminder ahead of class, practice, or anything important so you get alerted right on time.
        </p>
        {reminderModalOpen && (
          <ReminderComposerForm
            fixedKidId={profile.id}
            onCancel={() => setReminderModalOpen(false)}
            onCreated={async (rem) => {
              setReminderModalOpen(false);
              setTab("quests");
              setBanner({
                type: "success",
                text: `⏰ Reminder set for "${rem.title}" at ${formatReminderDateTime(rem.remind_at)}!`,
              });
              await loadDashboard();
            }}
          />
        )}
      </Modal>

      {/* Suggest New Habit / Chore Modal */}
      <Modal
        open={suggestOpen}
        onClose={() => setSuggestOpen(false)}
        title={
          <>
            <Lightbulb className="w-5 h-5 text-emerald-400" />
            Suggest a Habit or Chore
          </>
        }
      >
        <p className="text-xs text-slate-400">
          Pitch a new daily habit or household chore! Your parent will review it and set the credit reward price.
        </p>
        <form onSubmit={handleSubmitQuestSuggestion} className="space-y-3.5">
          <CustomIconPicker
            label="Icon"
            value={suggestIcon}
            onChange={setSuggestIcon}
            presets={SUGGEST_ICONS}
          />
          <input
            type="text"
            required
            value={suggestTitle}
            onChange={(e) => setSuggestTitle(e.target.value)}
            placeholder="e.g. Practice reading 20 mins"
            className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-400 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
          />
          <input
            type="text"
            value={suggestDesc}
            onChange={(e) => setSuggestDesc(e.target.value)}
            placeholder="Description (optional)"
            className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2 text-sm text-white placeholder:text-slate-400 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Type
              </label>
              <select
                value={suggestCategory}
                onChange={(e) =>
                  setSuggestCategory(e.target.value as "HABIT" | "CHORE")
                }
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-2.5 py-2 text-xs text-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              >
                <option value="HABIT">Daily Habit</option>
                <option value="CHORE">Chore</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Schedule
              </label>
              <select
                value={suggestCadence}
                onChange={(e) =>
                  setSuggestCadence(
                    e.target.value as "DAILY" | "WEEKLY" | "ONE_TIME"
                  )
                }
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-2.5 py-2 text-xs text-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              >
                <option value="DAILY">Daily</option>
                <option value="WEEKLY">Weekly</option>
                <option value="ONE_TIME">One-Time</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Who
              </label>
              <select
                value={suggestScope}
                onChange={(e) =>
                  setSuggestScope(
                    e.target.value as "PERSONAL" | "HOUSEHOLD_SHARED"
                  )
                }
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-2.5 py-2 text-xs text-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              >
                <option value="PERSONAL">Personal</option>
                <option value="HOUSEHOLD_SHARED">Shared</option>
              </select>
            </div>
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => setSuggestOpen(false)}
              className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === "suggest-submit"}
              className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-sm font-bold text-slate-950"
            >
              {busyId === "suggest-submit" ? "Sending..." : "Send Suggestion"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Request New Reward Modal */}
      <Modal
        open={rewardReqOpen}
        onClose={() => setRewardReqOpen(false)}
        title={
          <>
            <Gift className="w-5 h-5 text-indigo-400" />
            Request a New Reward
          </>
        }
      >
        <p className="text-xs text-slate-400">
          Ask your parent to add a new prize, treat, or privilege to the Reward Shop!
        </p>
        <form onSubmit={handleSubmitRewardRequest} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Icon
            </label>
            <CustomIconPicker
              value={rewardReqIcon}
              onChange={setRewardReqIcon}
              presets={REWARD_REQUEST_ICONS}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Reward Name
            </label>
            <input
              type="text"
              required
              placeholder="e.g., Extra 30 mins gaming or Ice cream outing"
              value={rewardReqTitle}
              onChange={(e) => setRewardReqTitle(e.target.value)}
              className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Details / Why You Want It (Optional)
            </label>
            <textarea
              rows={2}
              placeholder="Tell your parent a bit more..."
              value={rewardReqDesc}
              onChange={(e) => setRewardReqDesc(e.target.value)}
              className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Suggested Credit Cost (Optional — Parent Sets Final Price)
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              placeholder="e.g., 150"
              value={rewardReqCredits}
              onChange={(e) => setRewardReqCredits(e.target.value)}
              className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => setRewardReqOpen(false)}
              className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === "reward-req-submit"}
              className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-sm font-bold text-white"
            >
              {busyId === "reward-req-submit" ? "Sending..." : "Send Request"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quest Check-In Modal (Photo Proof + Optional Comment) */}
      <Modal
        open={checkInQuest !== null}
        onClose={() => {
          if (!busyId?.startsWith("quest-")) {
            setCheckInQuest(null);
          }
        }}
        title={
          checkInQuest ? (
            <span className="flex items-center gap-2">
              <span className="text-2xl">{checkInQuest.icon}</span>
              <span className="truncate">{checkInQuest.title}</span>
            </span>
          ) : (
            "Complete Quest"
          )
        }
      >
        {checkInQuest && (
          <form onSubmit={handleSubmitCheckIn} className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/25">
                +{checkInQuest.credit_reward} Credits
              </span>
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded-full inline-flex items-center gap-1 ${
                  checkInQuest.verification_mode === "PARENT_APPROVAL"
                    ? "bg-indigo-500/25 text-indigo-200 border border-indigo-400/30"
                    : "bg-emerald-500/20 text-emerald-300 border border-emerald-400/25"
                }`}
              >
                {checkInQuest.verification_mode === "PARENT_APPROVAL" ? (
                  <>
                    <Camera className="w-3.5 h-3.5" />
                    Parent Check-In (Photo Required)
                  </>
                ) : (
                  "Instant Credits"
                )}
              </span>
            </div>

            {checkInError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-3 py-2 text-xs font-semibold text-rose-200">
                {checkInError}
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-200">
                  {checkInQuest.verification_mode === "PARENT_APPROVAL"
                    ? "Check-In Photo Proof (Required)"
                    : "Attach Photo (Optional)"}
                </label>
                <span className="text-[11px] text-slate-400">
                  {checkInPhotos.length}/3 photos
                </span>
              </div>

              {checkInPhotos.length > 0 && (
                <div className="grid grid-cols-3 gap-2.5">
                  {checkInPhotos.map((src, idx) => (
                    <div
                      key={`${idx}-${src.slice(0, 24)}`}
                      className="relative aspect-square rounded-2xl overflow-hidden border border-white/15 bg-slate-950"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={src}
                        alt={`Selected check-in photo ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          playSound("modalClose");
                          setCheckInPhotos((prev) =>
                            prev.filter((_, i) => i !== idx)
                          );
                        }}
                        aria-label={`Remove photo ${idx + 1}`}
                        className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-950/85 hover:bg-rose-500 text-white flex items-center justify-center border border-white/20 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {checkInPhotos.length < 3 && (
                isPhone ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    <label
                      className={`min-h-[76px] flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed px-3 py-3 cursor-pointer transition text-center ${
                        checkInQuest.verification_mode === "PARENT_APPROVAL" &&
                        checkInPhotos.length === 0
                          ? "border-amber-400/50 bg-amber-500/10 hover:bg-amber-500/15 text-amber-100"
                          : "border-white/15 bg-slate-950/60 hover:border-indigo-400/50 text-slate-300"
                      }`}
                    >
                      <Camera className="w-5 h-5 text-amber-300" />
                      <span className="text-xs font-bold">
                        {compressingPhotos ? "Processing..." : "Take Photo"}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        disabled={compressingPhotos}
                        onChange={handleSelectCheckInFiles}
                        className="sr-only"
                      />
                    </label>
                    <label className="min-h-[76px] flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-white/15 bg-slate-950/60 hover:border-indigo-400/50 text-slate-300 px-3 py-3 cursor-pointer transition text-center">
                      <ImagePlus className="w-5 h-5 text-indigo-300" />
                      <span className="text-xs font-bold">
                        {compressingPhotos ? "Processing..." : "Photo Library"}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        disabled={compressingPhotos}
                        onChange={handleSelectCheckInFiles}
                        className="sr-only"
                      />
                    </label>
                  </div>
                ) : (
                  <label
                    className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed px-4 py-4 cursor-pointer transition text-center ${
                      checkInQuest.verification_mode === "PARENT_APPROVAL" &&
                      checkInPhotos.length === 0
                        ? "border-amber-400/50 bg-amber-500/10 hover:bg-amber-500/15 text-amber-100"
                        : "border-white/15 bg-slate-950/60 hover:border-indigo-400/50 text-slate-300"
                    }`}
                  >
                    <ImagePlus className="w-6 h-6 text-amber-300" />
                    <span className="text-xs font-bold">
                      {compressingPhotos
                        ? "Processing photo..."
                        : checkInPhotos.length === 0
                          ? "Choose Image(s)"
                          : "Add Another Photo"}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      JPG, PNG, or WebP (up to 3 photos)
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={compressingPhotos}
                      onChange={handleSelectCheckInFiles}
                      className="sr-only"
                    />
                  </label>
                )
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-semibold text-slate-300">
                  Have Your Say / Comment (Optional)
                </label>
                <span className="text-[11px] text-slate-400">
                  {checkInComment.length}/500
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={500}
                placeholder="Tell your parent how it went or leave a note..."
                value={checkInComment}
                onChange={(e) => setCheckInComment(e.target.value)}
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={busyId === `quest-${checkInQuest.id}`}
                onClick={() => setCheckInQuest(null)}
                className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  compressingPhotos ||
                  busyId === `quest-${checkInQuest.id}` ||
                  (checkInQuest.verification_mode === "PARENT_APPROVAL" &&
                    checkInPhotos.length === 0)
                }
                className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 disabled:cursor-not-allowed text-sm font-bold text-slate-950 transition"
              >
                {busyId === `quest-${checkInQuest.id}`
                  ? "Submitting..."
                  : checkInQuest.verification_mode === "PARENT_APPROVAL"
                    ? "Submit Photo Check-In"
                    : `Claim +${checkInQuest.credit_reward} Credits!`}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Phone Bottom Thumb Navigation Dock */}
      {isPhone && (
        <nav
          aria-label="Kid navigation"
          className="fixed bottom-0 inset-x-0 z-40 bg-[var(--theme-chrome)] [backface-visibility:hidden] border-t border-white/15 px-1.5 pt-1.5 pb-[calc(0.45rem+env(safe-area-inset-bottom))] grid grid-cols-5 gap-1 shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
        >
          {(
            [
              { id: "quests", label: "Quests", Icon: Sparkles, badge: 0 },
              { id: "stats", label: "Stats", Icon: BarChart3, badge: 0 },
              { id: "shop", label: "Shop", Icon: ShoppingBag, badge: 0 },
              {
                id: "messages",
                label: "Chat",
                Icon: MessageCircle,
                badge: unreadSummary.total,
              },
              { id: "purchases", label: "History", Icon: History, badge: 0 },
            ] as const
          ).map(({ id, label, Icon, badge }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  playSound("tap");
                  setTab(id);
                }}
                className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-bold ${
                  active
                    ? "bg-indigo-500/25 text-indigo-200 border border-indigo-400/35"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? "text-amber-300" : ""}`} />
                <span>{label}</span>
                {badge > 0 && (
                  <span
                    aria-label={`${badge} unread messages`}
                    className="absolute top-1 right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center shadow-sm shadow-rose-500/40 animate-badge-pop"
                  >
                    {badge > 99 ? "99+" : badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}

function QuestSection({
  title,
  subtitle,
  quests,
  busyId,
  onComplete,
  emptyText,
}: {
  title: string;
  subtitle: string;
  quests: QuestWithProgress[];
  busyId: string | null;
  onComplete: (q: QuestWithProgress) => void;
  emptyText?: string;
}) {
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-bold text-white">{title}</h2>
        <p className="text-xs text-slate-400">{subtitle}</p>
      </div>
      {quests.length === 0 ? (
        <div className="bg-slate-900/75 rounded-2xl border border-white/10 p-6 text-center space-y-1.5">
          <div className="text-2xl">✨</div>
          <p className="text-sm font-semibold text-slate-200">
            {emptyText ?? "No quests here yet"}
          </p>
          {!emptyText && (
            <p className="text-xs text-slate-400">
              Ask a parent to add one or tap &ldquo;Suggest Quest&rdquo; to pitch your own!
            </p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 items-start gap-4">
          {quests.map((q, qIdx) => {
            const totalUsed = q.completed_count + q.pending_count;
            const progressPct = Math.min(
              100,
              Math.round((totalUsed / Math.max(1, q.max_per_period)) * 100)
            );
            const isDescLong = Boolean(q.description && q.description.length > 90);
            const isDescExpanded = Boolean(expandedIds[q.id]);
            return (
              <div
                key={q.id}
                style={{ "--stagger": qIdx } as React.CSSProperties}
                className={`animate-card-enter rounded-3xl border p-4 sm:p-5 flex items-center justify-between gap-3 sm:gap-4 transition duration-200 backdrop-blur-md ${
                  q.can_complete
                    ? "bg-slate-900/75 border-white/10 shadow-lg hover:border-indigo-400/50 hover:bg-slate-900/90 hover:-translate-y-0.5"
                    : q.pending_count > 0
                      ? "bg-slate-950/75 border-amber-400/20 opacity-85"
                      : "bg-slate-950/65 border-white/5 opacity-65"
                }`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="w-11 h-11 rounded-2xl bg-indigo-500/15 border border-indigo-400/20 flex items-center justify-center text-2xl shrink-0">
                    {q.icon}
                  </div>
                  <div className="min-w-0 space-y-1 flex-1">
                    <div
                      className={`font-bold leading-snug ${
                        q.can_complete ? "text-white" : "text-slate-300"
                      }`}
                    >
                      {q.title}
                    </div>
                    {q.description && (
                      <div className="space-y-0.5">
                        <p
                          className={`text-xs text-slate-400 ${
                            isDescExpanded ? "" : "line-clamp-2"
                          }`}
                        >
                          {q.description}
                        </p>
                        {isDescLong && (
                          <button
                            type="button"
                            onClick={() => {
                              playSound("tap");
                              setExpandedIds((prev) => ({
                                ...prev,
                                [q.id]: !prev[q.id],
                              }));
                            }}
                            className="text-[10.5px] font-semibold text-indigo-300 hover:text-indigo-200"
                          >
                            {isDescExpanded ? "Show less" : "Show more"}
                          </button>
                        )}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/25 whitespace-nowrap">
                        +{q.credit_reward} cr
                      </span>
                      {q.early_bird_cutoff && q.early_bird_bonus > 0 && (
                        <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-200 border border-sky-400/30 inline-flex items-center gap-1 whitespace-nowrap">
                          <Sunrise className="w-3 h-3 text-amber-300" />
                          +{q.early_bird_bonus} by {q.early_bird_cutoff}
                        </span>
                      )}
                      <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-white/10 text-slate-300 whitespace-nowrap">
                        {totalUsed}/{q.max_per_period} {q.cadence.toLowerCase()}
                      </span>
                      <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 inline-flex items-center gap-1 whitespace-nowrap">
                        {q.verification_mode === "AUTO_TRUST" ? (
                          "Instant"
                        ) : (
                          <>
                            <Camera className="w-3 h-3" />
                            Photo
                          </>
                        )}
                      </span>
                      {q.scope === "HOUSEHOLD_SHARED" && (
                        <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 whitespace-nowrap">
                          Shared
                        </span>
                      )}
                      {q.avg_time_label && (
                        <span
                          title={
                            q.avg_time_slots && q.avg_time_slots.length >= 2
                              ? "Average times you complete this quest (1st & 2nd, etc.)"
                              : "Average time you complete this quest"
                          }
                          className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-slate-800/90 text-slate-300 border border-white/10 inline-flex items-center gap-1 tabular-nums whitespace-nowrap"
                        >
                          <Clock className="w-3 h-3 text-slate-400" />
                          {q.avg_time_slots && q.avg_time_slots.length >= 2
                            ? q.avg_time_slots
                                .map((s) => `~${s.avg_time_label}`)
                                .join(" & ")
                            : `~${q.avg_time_label}`}
                        </span>
                      )}
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-800/90 overflow-hidden border border-white/10 mt-1.5">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ease-out ${
                          progressPct >= 100
                            ? "bg-gradient-to-r from-emerald-400 to-teal-300"
                            : "bg-gradient-to-r from-indigo-400 via-amber-400 to-yellow-300"
                        }`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="shrink-0 min-w-[84px] flex flex-col items-end justify-center">
                  {q.can_complete ? (
                    <button
                      onClick={() => onComplete(q)}
                      disabled={busyId === `quest-${q.id}`}
                      className="ui-press min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold shadow-xs flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {busyId === `quest-${q.id}`
                        ? "..."
                        : q.verification_mode === "PARENT_APPROVAL"
                          ? "Check In"
                          : "Complete"}
                    </button>
                  ) : (
                    <div className="text-right text-xs font-semibold text-slate-300 max-w-[110px] leading-snug">
                      {q.pending_count > 0 && (
                        <Clock className="w-4 h-4 text-amber-400 ml-auto mb-0.5" />
                      )}
                      {q.blocked_reason || "Completed"}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function StatusBadge({ status }: { status: string }) {
  if (status === "RECEIVED_SETTLED") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5" /> Received
      </span>
    );
  }
  if (status === "CANCELLED") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-white/10 text-slate-300 shrink-0">
        <XCircle className="w-3.5 h-3.5" /> Cancelled
      </span>
    );
  }
  if (status === "PARENT_DELIVERED") {
    return (
      <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-500/20 text-indigo-200 shrink-0">
        Given — Tick Received
      </span>
    );
  }
  return (
    <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 shrink-0">
      Pending
    </span>
  );
}
