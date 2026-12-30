"use client";

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import {
  AlarmClock,
  ArrowLeftRight,
  BarChart3,
  BellRing,
  Check,
  Clock,
  Coins,
  Fingerprint,
  Gift,
  HandHeart,
  Lightbulb,
  ListChecks,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  Settings,
  Shield,
  ShieldCheck,
  Snowflake,
  Sunrise,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import ActivityHeatmapAndRecords from "@/components/ActivityHeatmapAndRecords";
import ConnectedAppsCard from "@/components/ConnectedAppsCard";
import CustomIconPicker from "@/components/CustomIconPicker";
import EarningsChart from "@/components/EarningsChart";
import FamilyMessages from "@/components/FamilyMessages";
import Modal from "@/components/Modal";
import NotificationManager, {
  type InAppPopupAlert,
} from "@/components/NotificationManager";
import PhotoAttachments from "@/components/PhotoAttachments";
import {
  ActiveRemindersList,
  ReminderComposerForm,
} from "@/components/ReminderScheduler";
import SoundToggle from "@/components/SoundToggle";
import { getStreakVisualState } from "@/components/StatusWidgets";
import ThemePicker from "@/components/ThemePicker";
import StreakPauseModal, {
  formatPauseReason,
} from "@/components/StreakPauseModal";
import {
  applyPreferredTheme,
  applyThemeToDocument,
  readDeviceThemePreference,
  resolveParticleChoice,
  resolveThemeId,
  type ParticleChoice,
  type ThemeId,
} from "@/lib/themes";
import { ParentWeeklyDigestCard } from "@/components/WeeklyDigestCard";
import {
  clearClientCaches,
  readCachedDashboard,
  writeCachedDashboard,
} from "@/lib/client-cache";
import {
  formatCompletedDateTime,
  formatMoney,
  parseQuestPhotos,
  type ParentDashboardData,
} from "@/lib/client-types";
import { useDeviceProfile } from "@/lib/device";
import { playSound } from "@/lib/sounds";
import { useAdaptivePoll } from "@/lib/use-adaptive-poll";
import {
  isWebAuthnSupported,
  runPasskeyAuthentication,
  runPasskeyRegistration,
  type BiometricMode,
} from "@/lib/webauthn-client";

const emptySubscribe = () => () => {};
import type {
  PublicProfile,
  Quest,
  Reward,
  UnreadMessageSummary,
} from "@/db/types";

type ParentTab = "queue" | "stats" | "quests" | "rewards" | "messages" | "kids";

const FAMILY_ICONS = ["🏆", "🏡", "🦁", "🚀", "🌟", "💎", "🏰", "🌈"];
const QUEST_ICONS = ["🦷", "🛁", "🎒", "💧", "🪴", "👕", "📚", "🧹", "🛏️", "⭐"];
const REWARD_ICONS = ["🎮", "🍕", "🎁", "💵", "🍦", "🚲", "🎬", "🎨"];
const KID_AVATARS = ["🦊", "🐼", "🦁", "🦄", "🐸", "🚀", "🌟", "🦖"];
const PARENT_AVATARS = ["👑", "👩", "👨", "🧔", "👵", "👴", "🦸"];

const INPUT_CLS =
  "w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none";

export default function ParentDashboard() {
  const router = useRouter();
  const { isPhone } = useDeviceProfile();
  const [data, setData] = useState<ParentDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ParentTab>("queue");
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [unreadSummary, setUnreadSummary] = useState<UnreadMessageSummary>({
    total: 0,
    group: 0,
    directByPeerId: {},
  });
  const [popups, setPopups] = useState<InAppPopupAlert[]>([]);
  const tabRef = useRef<ParentTab>(tab);
  const settingsInitializedRef = useRef(false);
  const dashboardVersionRef = useRef<string | null>(null);
  const prevSnapshotRef = useRef<{
    unreadTotal: number;
    pendingLogIds: Set<number>;
    bonusIds: Set<number>;
    questReqIds: Set<number>;
    rewardReqIds: Set<number>;
    redemptionIds: Set<number>;
    overdueTotal: number;
  } | null>(null);

  useEffect(() => {
    tabRef.current = tab;
  }, [tab]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab");
    if (
      t === "queue" ||
      t === "stats" ||
      t === "quests" ||
      t === "rewards" ||
      t === "messages" ||
      t === "kids"
    ) {
      queueMicrotask(() => {
        if (active) setTab(t);
      });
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

  const [selfIconOpen, setSelfIconOpen] = useState(false);
  const [selfIcon, setSelfIcon] = useState("👑");
  const [selfTheme, setSelfTheme] = useState<ThemeId>("indigo");
  const [selfParticle, setSelfParticle] = useState<ParticleChoice>("sync");

  useEffect(() => {
    if (!data?.profile || selfIconOpen) return;
    applyPreferredTheme(data.profile.color_theme, data.profile.particle_theme);
  }, [data?.profile, selfIconOpen]);

  const [qTitle, setQTitle] = useState("");
  const [qDesc, setQDesc] = useState("");
  const [qIcon, setQIcon] = useState("⭐");
  const [qCategory, setQCategory] = useState<"HABIT" | "CHORE">("CHORE");
  const [qCredits, setQCredits] = useState("20");
  const [qVerify, setQVerify] = useState<"AUTO_TRUST" | "PARENT_APPROVAL">(
    "PARENT_APPROVAL"
  );
  const [qScope, setQScope] = useState<"PERSONAL" | "HOUSEHOLD_SHARED">(
    "HOUSEHOLD_SHARED"
  );
  const [qCadence, setQCadence] = useState<"DAILY" | "WEEKLY" | "ONE_TIME">(
    "DAILY"
  );
  const [qMax, setQMax] = useState("1");
  const [qAssignedKid, setQAssignedKid] = useState<string>("");
  const [qEarlyCutoff, setQEarlyCutoff] = useState("");
  const [qEarlyBonus, setQEarlyBonus] = useState("");

  const [editingQuest, setEditingQuest] = useState<Quest | null>(null);

  const [rTitle, setRTitle] = useState("");
  const [rDesc, setRDesc] = useState("");
  const [rIcon, setRIcon] = useState("🎁");
  const [rType, setRType] = useState<"ITEM_OR_PRIVILEGE" | "CASH_OUT">(
    "ITEM_OR_PRIVILEGE"
  );
  const [rCost, setRCost] = useState("100");
  const [rStock, setRStock] = useState<string>("");

  const [editingReward, setEditingReward] = useState<Reward | null>(null);
  const [editRewardStock, setEditRewardStock] = useState<string>("");

  const [bonusAwardMap, setBonusAwardMap] = useState<Record<number, number>>({});
  const [partialLogId, setPartialLogId] = useState<number | null>(null);
  const [partialCreditsInput, setPartialCreditsInput] = useState<string>("");
  const [rejectLogId, setRejectLogId] = useState<number | null>(null);
  const [rejectNoteInput, setRejectNoteInput] = useState<string>("");
  const [suggestPriceMap, setSuggestPriceMap] = useState<Record<number, number>>(
    {}
  );
  const [suggestVerifyMap, setSuggestVerifyMap] = useState<
    Record<number, "AUTO_TRUST" | "PARENT_APPROVAL">
  >({});
  const [rewardReqPriceMap, setRewardReqPriceMap] = useState<
    Record<number, number>
  >({});
  const [rewardReqStockMap, setRewardReqStockMap] = useState<
    Record<number, string>
  >({});

  const [familyName, setFamilyName] = useState("");
  const [familyIcon, setFamilyIcon] = useState("🏆");
  const [rateCredits, setRateCredits] = useState("100");
  const [rateMajor, setRateMajor] = useState("50");
  const [currencySymbol, setCurrencySymbol] = useState("₹");
  const [currencyCode, setCurrencyCode] = useState("INR");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [minCashoutCredits, setMinCashoutCredits] = useState("100");
  const [investEnabled, setInvestEnabled] = useState(false);
  const [investPercent, setInvestPercent] = useState("2");
  const [investIntervalDays, setInvestIntervalDays] = useState("1");
  const [newFamilyPin, setNewFamilyPin] = useState("");

  const [newParentName, setNewParentName] = useState("");
  const [newParentAvatar, setNewParentAvatar] = useState("👨");
  const [newKidName, setNewKidName] = useState("");
  const [newKidAvatar, setNewKidAvatar] = useState("🦁");
  const [editingProfile, setEditingProfile] = useState<PublicProfile | null>(
    null
  );

  const [adjKidId, setAdjKidId] = useState<number>(0);
  const [adjDelta, setAdjDelta] = useState<string>("10");
  const [adjReason, setAdjReason] = useState("");
  const [scheduleKidId, setScheduleKidId] = useState<number | null>(null);
  const [pauseModalTarget, setPauseModalTarget] = useState<number | "ALL" | null>(
    null
  );
  const [dismissingRemId, setDismissingRemId] = useState<number | null>(null);
  const [faceIdVerified, setFaceIdVerified] = useState(false);
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const passkeySupported = isClient && isWebAuthnSupported();

  const applyHouseholdSettingsState = useCallback(
    (typed: ParentDashboardData, force = false) => {
      if (!force && settingsInitializedRef.current) return;
      settingsInitializedRef.current = true;
      setFamilyName(typed.household.name);
      setFamilyIcon(typed.household.icon || "🏆");
      setRateCredits(String(typed.household.rate_credits));
      setRateMajor(String(typed.household.rate_money_minor / 100));
      setCurrencySymbol(typed.household.currency_symbol);
      setCurrencyCode(typed.household.currency_code);
      setTimezone(typed.household.timezone);
      setMinCashoutCredits(String(typed.household.min_cashout_credits || 100));
      setInvestEnabled(Boolean(typed.household.investment_bonus_enabled));
      setInvestPercent(
        String(Math.round(typed.household.investment_bonus_bps ?? 200) / 100)
      );
      setInvestIntervalDays(
        String(typed.household.investment_bonus_interval_days || 1)
      );
    },
    []
  );

  const applyParentSnapshot = useCallback(
    (typed: ParentDashboardData) => {
      const nextUnread = typed.unreadMessages ?? {
        total: 0,
        group: 0,
        directByPeerId: {},
      };
      setUnreadSummary(nextUnread);

      const nextPendingLogIds = new Set(typed.pendingLogs.map((l) => l.id));
      const nextBonusIds = new Set(
        typed.bonusRequests.filter((b) => b.status === "PENDING").map((b) => b.id)
      );
      const nextQuestReqIds = new Set(
        typed.questRequests.filter((q) => q.status === "PENDING").map((q) => q.id)
      );
      const nextRewardReqIds = new Set(
        typed.rewardRequests.filter((r) => r.status === "PENDING").map((r) => r.id)
      );
      const nextRedemptionIds = new Set(
        typed.redemptions.filter((r) => r.status === "REQUESTED").map((r) => r.id)
      );

      const prev = prevSnapshotRef.current;
      if (prev) {
        const newLog = typed.pendingLogs.find(
          (l) => !prev.pendingLogIds.has(l.id)
        );
        if (newLog) {
          pushPopup({
            title: `📸 Check-In from ${newLog.kid_name}`,
            body: `${newLog.quest_icon} ${newLog.quest_title}${
              newLog.note ? ` — "${newLog.note.slice(0, 60)}"` : ""
            }`,
            actionLabel: "Review",
            onAction: () => setTab("queue"),
          });
        }

        if (nextUnread.total > prev.unreadTotal && tabRef.current !== "messages") {
          pushPopup({
            title: "💬 New Family Message",
            body: `You have ${nextUnread.total} unread message${nextUnread.total === 1 ? "" : "s"}.`,
            actionLabel: "Open Chat",
            onAction: () => setTab("messages"),
          });
        }

        const newBonus = typed.bonusRequests.find(
          (b) => b.status === "PENDING" && !prev.bonusIds.has(b.id)
        );
        const newQuestReq = typed.questRequests.find(
          (q) => q.status === "PENDING" && !prev.questReqIds.has(q.id)
        );
        const newRewardReq = typed.rewardRequests.find(
          (r) => r.status === "PENDING" && !prev.rewardReqIds.has(r.id)
        );
        const newPurchase = typed.redemptions.find(
          (r) => r.status === "REQUESTED" && !prev.redemptionIds.has(r.id)
        );
        if (newBonus || newQuestReq || newRewardReq || newPurchase) {
          const title = newPurchase
            ? `🛍️ ${newPurchase.kid_name} Bought a Reward`
            : newBonus
              ? `🌟 Bonus Request from ${newBonus.kid_name}`
              : newQuestReq
                ? `💡 Quest Idea from ${newQuestReq.kid_name}`
                : `🎁 Reward Idea from ${newRewardReq!.kid_name}`;
          const body = newPurchase
            ? `${newPurchase.icon_snapshot} ${newPurchase.title_snapshot}`
            : newBonus
              ? newBonus.title
              : newQuestReq
                ? newQuestReq.title
                : newRewardReq!.title;
          pushPopup({
            title,
            body,
            actionLabel: "Open Queue",
            onAction: () => setTab("queue"),
          });
        }
        if (
          typed.overdueReviews &&
          typed.overdueReviews.total > 0 &&
          typed.overdueReviews.total > prev.overdueTotal
        ) {
          pushPopup({
            title: `⏰ ${typed.overdueReviews.total} ${
              typed.overdueReviews.total === 1 ? "item" : "items"
            } waiting 5h+ for review`,
            body: typed.overdueReviews.summaryText.slice(0, 140),
            actionLabel: "Review Now",
            onAction: () => setTab("queue"),
          });
        }
      }

      prevSnapshotRef.current = {
        unreadTotal: nextUnread.total,
        pendingLogIds: nextPendingLogIds,
        bonusIds: nextBonusIds,
        questReqIds: nextQuestReqIds,
        rewardReqIds: nextRewardReqIds,
        redemptionIds: nextRedemptionIds,
        overdueTotal: typed.overdueReviews?.total ?? 0,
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
        if (json.role !== "PARENT") {
          clearClientCaches();
          router.replace("/kid");
          return;
        }
        const typed = json as ParentDashboardData;
        dashboardVersionRef.current = typed.version ?? null;
        writeCachedDashboard("PARENT", typed);
        setData(typed);
        applyHouseholdSettingsState(typed);
        applyParentSnapshot(typed);
        if (typed.kids.length > 0) {
          setAdjKidId((prev) => (prev === 0 ? typed.kids[0].id : prev));
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setBanner({ type: "error", text: "Network error loading dashboard" });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [router, applyHouseholdSettingsState, applyParentSnapshot]
  );

  useEffect(() => {
    const ctrl = new AbortController();
    const cached = readCachedDashboard<ParentDashboardData>("PARENT");
    if (cached) {
      dashboardVersionRef.current = cached.version;
      queueMicrotask(() => {
        if (ctrl.signal.aborted) return;
        setData(cached.data);
        applyHouseholdSettingsState(cached.data, true);
        applyParentSnapshot(cached.data);
        if (cached.data.kids.length > 0) {
          setAdjKidId((prev) => (prev === 0 ? cached.data.kids[0].id : prev));
        }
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
        if (json.role !== "PARENT") {
          clearClientCaches();
          router.replace("/kid");
          return;
        }
        const typed = json as ParentDashboardData;
        dashboardVersionRef.current = typed.version ?? null;
        writeCachedDashboard("PARENT", typed);
        setData(typed);
        applyHouseholdSettingsState(typed, true);
        applyParentSnapshot(typed);
        if (typed.kids.length > 0) {
          setAdjKidId((prev) => (prev === 0 ? typed.kids[0].id : prev));
        }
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
  }, [router, applyHouseholdSettingsState, applyParentSnapshot]);

  // Adaptive foreground poll (30s active / 90s idle / paused after 15m unattended)
  useAdaptivePoll(
    () => {
      void loadDashboard(undefined, true);
    },
    { activeMs: 30000, idleMs: 90000 }
  );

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
        text: `This device is now set mainly for ${profile.name}. Next open will ask for Family PIN before signing in.`,
      });
      await loadDashboard();
    }
  }

  async function handleRegisterPasskey(mode: BiometricMode = "face") {
    if (!isWebAuthnSupported()) {
      playSound("pinError");
      setBanner({
        type: "error",
        text: "Face ID / Touch ID is not supported in this browser.",
      });
      return;
    }
    playSound("tap");
    setBusy(true);
    setBanner(null);
    try {
      const optRes = await fetch("/api/webauthn/register/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const optJson = await optRes.json();
      if (!optRes.ok) {
        playSound("pinError");
        setBanner({
          type: "error",
          text: optJson.error || "Could not start biometric setup",
        });
        return;
      }

      const payload = await runPasskeyRegistration(optJson.options, mode);
      const verRes = await fetch("/api/webauthn/register/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const verJson = await verRes.json();
      if (!verRes.ok) {
        playSound("pinError");
        setBanner({
          type: "error",
          text: verJson.error || "Could not save passkey",
        });
        return;
      }

      playSound("celebrate");
      setBanner({
        type: "success",
        text:
          mode === "touch"
            ? `Touch ID / fallback enabled (${verJson.credential.device_label})!`
            : `Face ID / Passkey enabled (${verJson.credential.device_label})! Tap "Verify Face ID Works" to test it.`,
      });
      await loadDashboard();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Biometric setup cancelled";
      if (mode === "touch" && /already set up/i.test(msg)) {
        playSound("pinSuccess");
        setBanner({
          type: "success",
          text: "Touch ID / Passcode fallback is already active via this device's passkey! Open ChoreQuest on another Touch ID device (iPad/Mac) to add a separate key.",
        });
      } else {
        playSound("pinError");
        setBanner({
          type: "error",
          text: msg,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyPasskeyTest() {
    if (!data?.profile || !isWebAuthnSupported()) return;
    playSound("tap");
    setBusy(true);
    setBanner(null);
    try {
      const optRes = await fetch("/api/webauthn/auth/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId: data.profile.id }),
      });
      const optJson = await optRes.json();
      if (!optRes.ok) {
        playSound("pinError");
        setBanner({
          type: "error",
          text: optJson.error || "Enable Face ID first before verifying",
        });
        return;
      }
      const assertion = await runPasskeyAuthentication(optJson.options);
      const verRes = await fetch("/api/webauthn/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: data.profile.id,
          makePrimary: false,
          assertion,
        }),
      });
      const verJson = await verRes.json();
      if (!verRes.ok) {
        playSound("pinError");
        setBanner({
          type: "error",
          text: verJson.error || "Face ID test failed",
        });
        return;
      }
      setFaceIdVerified(true);
      playSound("celebrate");
      setBanner({
        type: "success",
        text: "Face ID verified & working! You can also add Touch ID fallback below if needed.",
      });
      await loadDashboard();
    } catch (err) {
      playSound("pinError");
      setBanner({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Biometric verification cancelled",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePasskey(credId: string) {
    await runAction(
      "/api/webauthn/credentials",
      "DELETE",
      { id: credId },
      "Removed passkey from this account"
    );
  }

  async function handleSendReminder(kidId: number, kidName: string) {
    playSound("tap");
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/profiles/${kidId}/remind`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setBanner({ type: "error", text: json.error || "Reminder failed" });
        return;
      }
      playSound("questSubmit");
      setBanner({
        type: "success",
        text: `Sent gentle push reminder to ${kidName}!`,
      });
    } catch {
      playSound("pinError");
      setBanner({ type: "error", text: "Network error sending reminder" });
    } finally {
      setBusy(false);
    }
  }

  async function handleDismissReminder(
    remId: number,
    mode: "dismiss" | "next" = "dismiss"
  ) {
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
          text: json.error || "Could not remove reminder",
        });
        return;
      }
      setBanner({
        type: "success",
        text:
          mode === "next"
            ? "Skipped to next recurring date"
            : "Reminder removed",
      });
      await loadDashboard();
    } catch {
      setBanner({ type: "error", text: "Network error removing reminder" });
    } finally {
      setDismissingRemId(null);
    }
  }

  async function runAction(
    url: string,
    method: string,
    body: unknown,
    successText: string
  ) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setBanner({ type: "error", text: json.error || "Operation failed" });
        return false;
      }
      const actionType =
        typeof (body as { action?: unknown } | undefined)?.action === "string"
          ? String((body as { action: string }).action)
          : "";
      if (actionType === "REJECT" || actionType === "REVOKE" || method === "DELETE") {
        playSound("pinError");
      } else if (actionType === "MARK_DELIVERED") {
        playSound("rewardBuy");
      } else if (url.includes("/api/ledger/adjust")) {
        playSound("coinDrop");
      } else if (url.includes("/review")) {
        playSound("questClaim");
      } else {
        playSound("celebrate");
      }
      setBanner({ type: "success", text: successText });
      await loadDashboard();
      return true;
    } catch {
      playSound("pinError");
      setBanner({ type: "error", text: "Network error" });
      return false;
    } finally {
      setBusy(false);
    }
  }

  function closeSelfCustomizeModal() {
    if (data?.profile) {
      applyPreferredTheme(data.profile.color_theme, data.profile.particle_theme);
    }
    setSelfIconOpen(false);
  }

  async function handleSaveSelfIcon(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = selfIcon.trim();
    if (!cleaned) return;
    const ok = await runAction(
      "/api/profiles/me",
      "PATCH",
      {
        avatar_emoji: cleaned,
        color_theme: selfTheme,
        particle_theme: selfParticle,
      },
      "Saved your profile icon & theme!"
    );
    if (ok) {
      applyThemeToDocument(selfTheme, selfParticle);
      setSelfIconOpen(false);
    }
  }

  async function handleCreateQuest(e: React.FormEvent) {
    e.preventDefault();
    const ok = await runAction(
      "/api/quests",
      "POST",
      {
        title: qTitle,
        description: qDesc,
        icon: qIcon.trim() || "⭐",
        category: qCategory,
        credit_reward: Number(qCredits),
        verification_mode: qVerify,
        scope: qScope,
        cadence: qCadence,
        max_per_period: Number(qMax),
        assigned_kid_id: qAssignedKid ? Number(qAssignedKid) : null,
        early_bird_cutoff: qEarlyCutoff.trim() || null,
        early_bird_bonus: qEarlyBonus.trim() ? Number(qEarlyBonus) : 0,
      },
      `Created quest "${qTitle}"`
    );
    if (ok) {
      setQTitle("");
      setQDesc("");
      setQEarlyCutoff("");
      setQEarlyBonus("");
    }
  }

  async function handleUpdateQuest(e: React.FormEvent) {
    e.preventDefault();
    if (!editingQuest) return;
    const ok = await runAction(
      `/api/quests/${editingQuest.id}`,
      "PATCH",
      {
        title: editingQuest.title,
        description: editingQuest.description,
        icon: editingQuest.icon.trim() || "⭐",
        category: editingQuest.category,
        credit_reward: Number(editingQuest.credit_reward),
        verification_mode: editingQuest.verification_mode,
        scope: editingQuest.scope,
        cadence: editingQuest.cadence,
        max_per_period: Number(editingQuest.max_per_period),
        assigned_kid_id: editingQuest.assigned_kid_id,
        early_bird_cutoff: editingQuest.early_bird_cutoff || null,
        early_bird_bonus: editingQuest.early_bird_bonus || 0,
      },
      `Updated quest "${editingQuest.title}"`
    );
    if (ok) setEditingQuest(null);
  }

  async function handleCreateReward(e: React.FormEvent) {
    e.preventDefault();
    const ok = await runAction(
      "/api/rewards",
      "POST",
      {
        title: rTitle,
        description: rDesc,
        icon: rIcon.trim() || "🎁",
        type: rType,
        credit_cost: Number(rCost),
        stock: rStock.trim() === "" ? null : Number(rStock),
      },
      `Added reward "${rTitle}"`
    );
    if (ok) {
      setRTitle("");
      setRDesc("");
      setRStock("");
    }
  }

  async function handleUpdateReward(e: React.FormEvent) {
    e.preventDefault();
    if (!editingReward) return;
    const ok = await runAction(
      `/api/rewards/${editingReward.id}`,
      "PATCH",
      {
        title: editingReward.title,
        description: editingReward.description,
        icon: editingReward.icon.trim() || "🎁",
        type: editingReward.type,
        credit_cost: Number(editingReward.credit_cost),
        stock: editRewardStock.trim() === "" ? null : Number(editRewardStock),
      },
      `Updated reward "${editingReward.title}"`
    );
    if (ok) setEditingReward(null);
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    const ok = await runAction(
      "/api/household",
      "PATCH",
      {
        name: familyName,
        icon: familyIcon.trim() || "🏆",
        rateCredits: Number(rateCredits),
        rateMoneyMinor: Math.round(Number(rateMajor) * 100),
        currencySymbol,
        currencyCode,
        timezone,
        minCashoutCredits: Number(minCashoutCredits),
        investmentBonusEnabled: investEnabled,
        investmentBonusPercent: Number(investPercent),
        investmentBonusIntervalDays: Number(investIntervalDays),
        newFamilyPin: newFamilyPin.trim() || undefined,
      },
      "Updated family identity, money rate & settings"
    );
    if (ok) setNewFamilyPin("");
  }

  async function handleAddParent(e: React.FormEvent) {
    e.preventDefault();
    const ok = await runAction(
      "/api/profiles",
      "POST",
      {
        role: "PARENT",
        name: newParentName,
        avatar_emoji: newParentAvatar.trim() || "👑",
      },
      `Added parent profile "${newParentName}" (uses Family PIN)`
    );
    if (ok) setNewParentName("");
  }

  async function handleAddKid(e: React.FormEvent) {
    e.preventDefault();
    const ok = await runAction(
      "/api/profiles",
      "POST",
      {
        role: "KID",
        name: newKidName,
        avatar_emoji: newKidAvatar.trim() || "🦊",
      },
      `Added kid profile "${newKidName}"`
    );
    if (ok) setNewKidName("");
  }

  async function handleUpdateProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProfile) return;
    const ok = await runAction(
      `/api/profiles/${editingProfile.id}`,
      "PATCH",
      {
        name: editingProfile.name,
        avatar_emoji: editingProfile.avatar_emoji.trim() || "⭐",
        color_theme: resolveThemeId(editingProfile.color_theme),
      },
      `Updated profile "${editingProfile.name}"`
    );
    if (ok) setEditingProfile(null);
  }

  async function handleManualAdjust(e: React.FormEvent) {
    e.preventDefault();
    const ok = await runAction(
      "/api/ledger/adjust",
      "POST",
      {
        kidId: adjKidId,
        delta: Number(adjDelta),
        description: adjReason,
      },
      "Adjusted kid credits"
    );
    if (ok) setAdjReason("");
  }

  if (loading || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="text-4xl animate-bounce">👑</div>
          <p className="text-slate-300 font-medium">
            Loading Parent Command Center...
          </p>
        </div>
      </div>
    );
  }

  const {
    household,
    profile,
    parents,
    kids,
    quests,
    pendingLogs,
    bonusRequests,
    questRequests,
    rewardRequests,
    messagePeers,
    recentLogs,
    rewards,
    redemptions,
    ledger,
  } = data;

  const pendingDeliveries = redemptions.filter(
    (r) => r.status === "REQUESTED" || r.status === "PARENT_DELIVERED"
  );
  const pendingBonusRequests = bonusRequests.filter(
    (b) => b.status === "PENDING"
  );
  const pendingQuestRequests = questRequests.filter(
    (q) => q.status === "PENDING"
  );
  const pendingRewardRequests = rewardRequests.filter(
    (rr) => rr.status === "PENDING"
  );
  const totalQueueCount =
    pendingDeliveries.length +
    pendingLogs.length +
    pendingBonusRequests.length +
    pendingQuestRequests.length +
    pendingRewardRequests.length;
  const overdueReviews = data.overdueReviews;
  const overdueLogHours = new Map(
    (overdueReviews?.questCheckIns ?? []).map((i) => [i.id, i.hours_waiting])
  );
  const overdueBonusHours = new Map(
    (overdueReviews?.bonusRequests ?? []).map((i) => [i.id, i.hours_waiting])
  );
  const overdueQuestIdeaHours = new Map(
    (overdueReviews?.questIdeas ?? []).map((i) => [i.id, i.hours_waiting])
  );
  const overdueRewardIdeaHours = new Map(
    (overdueReviews?.rewardIdeas ?? []).map((i) => [i.id, i.hours_waiting])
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
        } z-30 text-white border-b border-white/10 pt-[env(safe-area-inset-top)]`}
      >
        <div className="max-w-6xl mx-auto px-3.5 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                const pref = readDeviceThemePreference();
                setSelfIcon(profile.avatar_emoji);
                setSelfTheme(pref?.themeId ?? resolveThemeId(profile.color_theme));
                setSelfParticle(
                  pref?.particleChoice ?? resolveParticleChoice(profile.particle_theme)
                );
                setSelfIconOpen(true);
              }}
              className="relative w-10 h-10 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-xl shrink-0 hover:scale-105 transition"
              title="Click to customize your profile icon & theme"
              aria-label="Customize your profile icon and theme"
            >
              {profile.avatar_emoji}
              <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-slate-900 border border-white/20 flex items-center justify-center">
                <Pencil className="w-2.5 h-2.5 text-amber-300" />
              </span>
            </button>
            <div className="min-w-0">
              <div className="font-bold flex items-center gap-1.5 sm:gap-2 truncate">
                <span className="truncate">
                  {household.icon || "🏆"} {household.name}
                </span>
                <span className="hidden sm:inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0">
                  {profile.name} (Parent)
                </span>
              </div>
              <div className="text-[11px] sm:text-xs text-slate-400 truncate">
                {isPhone ? (
                  <span className="font-mono text-amber-300">
                    {household.family_code}
                  </span>
                ) : (
                  <>
                    Code:{" "}
                    <span className="font-mono text-amber-300">
                      {household.family_code}
                    </span>{" "}
                    • {household.rate_credits} Credits ={" "}
                    {formatMoney(
                      household.rate_money_minor,
                      household.currency_symbol
                    )}{" "}
                    • {household.timezone}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <SoundToggle compact={isPhone} />
            <button
              type="button"
              onClick={handleSwitchProfile}
              aria-label="Switch profile"
              title="Switch profile"
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-semibold text-white shrink-0 transition"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span className={isPhone ? "" : "hidden sm:inline"}>
                {isPhone ? "Switch" : "Switch Profile"}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3.5 sm:px-4 pt-3.5 sm:pt-5 space-y-4 sm:space-y-5">
        <NotificationManager
          profileId={profile.id}
          profileName={profile.name}
          primaryProfile={data.primaryProfile}
          canSetMain
          onSetMainDevice={handleSetMainDevice}
          popups={popups}
          onDismissPopup={dismissPopup}
          onDismissAllPopups={dismissAllPopups}
        />

        {passkeySupported && (data.passkeys || []).length === 0 && (
          <div className="rounded-2xl bg-indigo-500/15 border border-indigo-400/35 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0 text-xs text-indigo-100">
              <Fingerprint className="w-4 h-4 text-amber-300 shrink-0" />
              <span>
                Unlock <strong className="text-white">{profile.name}</strong> faster with{" "}
                <strong className="text-amber-200">Face ID</strong> or{" "}
                <strong className="text-amber-200">Touch ID</strong> fallback.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRegisterPasskey("face")}
                className="ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 text-xs font-extrabold shadow-sm"
              >
                <Fingerprint className="w-3.5 h-3.5" />
                Enable Face ID
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRegisterPasskey("touch")}
                className="ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 disabled:opacity-50 text-slate-200 text-xs font-bold"
              >
                <Fingerprint className="w-3.5 h-3.5 text-indigo-300" />
                Enable Touch ID
              </button>
            </div>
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
              className="text-xs underline opacity-75 shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Navigation (Top bar on laptop, fixed bottom thumb dock on phone) */}
        {!isPhone && (
          <div className="flex gap-1.5 bg-slate-900/80 p-1.5 rounded-2xl border border-white/10 shadow-xs overflow-x-auto max-w-full w-fit no-scrollbar">
            <TabBtn
              active={tab === "queue"}
              onClick={() => setTab("queue")}
              icon={<ShieldCheck className="w-4 h-4" />}
              label={`Queue (${totalQueueCount})`}
            />
            <TabBtn
              active={tab === "stats"}
              onClick={() => setTab("stats")}
              icon={<BarChart3 className="w-4 h-4" />}
              label="Analytics"
            />
            <TabBtn
              active={tab === "quests"}
              onClick={() => setTab("quests")}
              icon={<ListChecks className="w-4 h-4" />}
              label={`Quests (${quests.length})`}
            />
            <TabBtn
              active={tab === "rewards"}
              onClick={() => setTab("rewards")}
              icon={<Gift className="w-4 h-4" />}
              label="Shop"
            />
            <TabBtn
              active={tab === "messages"}
              onClick={() => setTab("messages")}
              icon={<MessageCircle className="w-4 h-4" />}
              label="Chat"
              badge={unreadSummary.total}
            />
            <TabBtn
              active={tab === "kids"}
              onClick={() => setTab("kids")}
              icon={<Users className="w-4 h-4" />}
              label="Family"
            />
          </div>
        )}

        {/* Tab 1: Action Queue (Quest Approvals first, zero-count sections hidden) */}
        {tab === "queue" && (
          <div className="flex flex-col gap-4 sm:gap-5 animate-fade-slide-up">
            {totalQueueCount === 0 && (
              <section className="rounded-2xl border border-white/10 bg-slate-900/75 p-8 text-center space-y-2 shadow-lg">
                <div className="text-3xl">✨</div>
                <h2 className="text-base sm:text-lg font-bold text-white">
                  All caught up!
                </h2>
                <p className="text-xs sm:text-sm text-slate-400">
                  Nothing waiting for review or delivery right now.
                </p>
              </section>
            )}

            {overdueReviews && overdueReviews.total > 0 && (
              <section className="order-0 rounded-2xl border border-amber-400/40 bg-amber-500/12 p-3.5 sm:p-4 space-y-1.5 shadow-lg">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm sm:text-base font-extrabold text-amber-200 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-300 shrink-0" />
                    5h+ Overdue Review Reminder ({overdueReviews.total})
                  </h2>
                </div>
                <p className="text-xs sm:text-sm text-amber-50/90 leading-relaxed">
                  {overdueReviews.summaryText}
                </p>
              </section>
            )}

            <div className="contents">
              <section className={`order-2 bg-slate-900/75 backdrop-blur-md rounded-2xl border border-white/10 p-4 sm:p-5 space-y-3 shadow-lg ${pendingDeliveries.length === 0 ? "hidden" : ""}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                    <Gift className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-400" />
                    Bought Rewards ({pendingDeliveries.length})
                  </h2>
                </div>

                {pendingDeliveries.length === 0 ? (
                  <div className="rounded-2xl bg-slate-950/45 border border-white/10 p-5 text-center space-y-1">
                    <div className="text-2xl">🛍️</div>
                    <p className="text-sm font-semibold text-slate-200">
                      All caught up on deliveries!
                    </p>
                    <p className="text-xs text-slate-400">
                      Purchased rewards will show up here for handoff.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pendingDeliveries.map((r, idx) => (
                      <div
                        key={r.id}
                        style={{ "--stagger": idx } as React.CSSProperties}
                        className="animate-card-enter rounded-2xl border border-white/10 hover:border-white/20 p-4 space-y-3 bg-slate-950/60 transition"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-3xl shrink-0">
                              {r.icon_snapshot}
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-white truncate">
                                {r.title_snapshot}
                              </div>
                              <div className="text-xs text-slate-300">
                                Bought by{" "}
                                <strong>
                                  {r.kid_avatar} {r.kid_name}
                                </strong>{" "}
                                • {r.credit_cost_snapshot} credits
                                {r.cash_value_snapshot !== null && (
                                  <span className="font-semibold text-emerald-300">
                                    {" "}
                                    (Pay{" "}
                                    {formatMoney(
                                      r.cash_value_snapshot,
                                      household.currency_symbol
                                    )}
                                    )
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 ${
                              r.status === "PARENT_DELIVERED"
                                ? "bg-indigo-500/20 text-indigo-200"
                                : "bg-amber-500/20 text-amber-200"
                            }`}
                          >
                            {r.status === "PARENT_DELIVERED"
                              ? "Given (Awaiting Tick)"
                              : "Needs Delivery"}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {r.status === "REQUESTED" && (
                            <button
                              disabled={busy}
                              onClick={() =>
                                runAction(
                                  `/api/redemptions/${r.id}/action`,
                                  "POST",
                                  { action: "MARK_DELIVERED" },
                                  `Marked "${r.title_snapshot}" as given to ${r.kid_name}`
                                )
                              }
                              className="px-3 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold transition"
                            >
                              Mark Given
                            </button>
                          )}
                          <button
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/api/redemptions/${r.id}/action`,
                                "POST",
                                { action: "FORCE_SETTLE" },
                                `Force-settled "${r.title_snapshot}"`
                              )
                            }
                            className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition"
                          >
                            Force Settle
                          </button>
                          <button
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/api/redemptions/${r.id}/action`,
                                "POST",
                                { action: "CANCEL" },
                                `Cancelled "${r.title_snapshot}" and refunded credits`
                              )
                            }
                            className="px-3 py-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-xs font-bold transition"
                          >
                            Cancel & Refund
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className={`order-1 bg-slate-900/75 backdrop-blur-md rounded-2xl border border-white/10 p-4 sm:p-5 space-y-3 shadow-lg ${pendingLogs.length === 0 ? "hidden" : ""}`}>
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <ListChecks className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400" />
                  Quest Approvals ({pendingLogs.length})
                </h2>

                {pendingLogs.length === 0 ? (
                  <div className="rounded-2xl bg-slate-950/45 border border-white/10 p-5 text-center space-y-1">
                    <div className="text-2xl">✨</div>
                    <p className="text-sm font-semibold text-slate-200">
                      Zero chores waiting for approval!
                    </p>
                    <p className="text-xs text-slate-400">
                      New photo check-ins will appear here right away.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pendingLogs.map((l, idx) => {
                      const photos = parseQuestPhotos(l.photos_json);
                      const earlyBonus = l.early_bird_awarded || 0;
                      const maxAward = l.quest_credit_reward + earlyBonus;
                      const isPartialOpen = partialLogId === l.id;
                      const isRejectOpen = rejectLogId === l.id;
                      const parsedPartial = Math.trunc(Number(partialCreditsInput));
                      const validPartial =
                        Number.isFinite(parsedPartial) &&
                        parsedPartial >= 1 &&
                        parsedPartial <= maxAward;
                      const partialPresets = [0.25, 0.5, 0.75]
                        .map((pct) => ({
                          label: `${Math.round(pct * 100)}%`,
                          credits: Math.max(
                            1,
                            Math.min(
                              maxAward - 1,
                              Math.round(maxAward * pct)
                            )
                          ),
                        }))
                        .filter(
                          (item, i, arr) =>
                            item.credits >= 1 &&
                            item.credits < maxAward &&
                            arr.findIndex((x) => x.credits === item.credits) === i
                        );

                      return (
                        <div
                          key={l.id}
                          style={{ "--stagger": idx } as React.CSSProperties}
                          className="animate-card-enter rounded-2xl border border-white/10 hover:border-white/20 p-4 space-y-3 bg-slate-950/60 transition"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0">
                              <span className="text-2xl shrink-0">
                                {l.quest_icon}
                              </span>
                              <div className="min-w-0">
                                <div className="font-bold text-white flex flex-wrap items-center gap-1.5">
                                  <span>{l.quest_title}</span>
                                  {overdueLogHours.has(l.id) && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 inline-flex items-center gap-1 whitespace-nowrap">
                                      <Clock className="w-2.5 h-2.5 shrink-0" />
                                      {overdueLogHours.get(l.id)}h+ overdue
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-300">
                                  {l.kid_avatar} {l.kid_name} •{" "}
                                  <strong className="text-amber-300">
                                    +{maxAward} credits
                                  </strong>
                                  {earlyBonus > 0 && (
                                    <span className="text-sky-300 font-semibold">
                                      {" "}
                                      (🌅 +{earlyBonus} Early Bird)
                                    </span>
                                  )}{" "}
                                  • {l.period_key}
                                </div>
                                <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-200/90 bg-emerald-500/10 border border-emerald-400/20 px-2 py-0.5 rounded-full whitespace-nowrap">
                                  <Clock className="w-3 h-3 text-emerald-300 shrink-0" />
                                  Completed{" "}
                                  {formatCompletedDateTime(
                                    l.completed_at || l.logged_at,
                                    household.timezone
                                  )}
                                </div>
                                {l.note && (
                                  <p className="mt-1.5 rounded-xl bg-slate-900/90 border border-white/10 px-2.5 py-1.5 text-xs text-slate-200 italic break-words">
                                    &ldquo;{l.note}&rdquo;
                                  </p>
                                )}
                                <PhotoAttachments
                                  photos={photos}
                                  label={`${l.kid_name} — ${l.quest_title}`}
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap justify-end gap-1.5 shrink-0">
                              <button
                                disabled={busy}
                                onClick={() => {
                                  setPartialLogId(null);
                                  setRejectLogId(null);
                                  void runAction(
                                    `/api/quest-logs/${l.id}/review`,
                                    "POST",
                                    { action: "APPROVE" },
                                    `Approved "${l.quest_title}" (+${maxAward} credits)`
                                  );
                                }}
                                className="ui-press min-w-[40px] min-h-[40px] p-2 flex items-center justify-center rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition"
                                title="Approve full reward"
                                aria-label="Approve quest"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              {maxAward >= 2 && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    playSound("tap");
                                    if (isPartialOpen) {
                                      setPartialLogId(null);
                                    } else {
                                      setRejectLogId(null);
                                      setPartialLogId(l.id);
                                      setPartialCreditsInput(
                                        String(
                                          Math.max(
                                            1,
                                            Math.round(maxAward / 2)
                                          )
                                        )
                                      );
                                    }
                                  }}
                                  className={`ui-press min-h-[40px] px-2.5 py-2 flex items-center justify-center rounded-xl text-xs font-extrabold border transition ${
                                    isPartialOpen
                                      ? "bg-amber-400 border-amber-300 text-slate-950"
                                      : "bg-amber-400/15 hover:bg-amber-400/25 border-amber-400/40 text-amber-200"
                                  }`}
                                  title="Give partial credit reward"
                                  aria-label={`Partial reward for ${l.quest_title}`}
                                >
                                  Partial
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  playSound("tap");
                                  setPartialLogId(null);
                                  if (isRejectOpen) {
                                    setRejectLogId(null);
                                  } else {
                                    setRejectLogId(l.id);
                                    setRejectNoteInput("");
                                  }
                                }}
                                className={`ui-press min-w-[40px] min-h-[40px] p-2 flex items-center justify-center rounded-xl transition ${
                                  isRejectOpen
                                    ? "bg-rose-500 text-white"
                                    : "bg-rose-500/20 hover:bg-rose-500/30 text-rose-200"
                                }`}
                                title="Reject with optional note"
                                aria-label="Reject quest"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {isPartialOpen && (
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                if (!validPartial) return;
                                const ok = await runAction(
                                  `/api/quest-logs/${l.id}/review`,
                                  "POST",
                                  {
                                    action: "APPROVE",
                                    creditsAwarded: parsedPartial,
                                  },
                                  `Gave partial reward for "${l.quest_title}" (+${parsedPartial}/${maxAward} credits)`
                                );
                                if (ok) {
                                  setPartialLogId(null);
                                  setPartialCreditsInput("");
                                }
                              }}
                              className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2 animate-fade-slide-up"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-bold text-amber-200 mr-1">
                                  Partial credits:
                                </span>
                                {partialPresets.map((p) => (
                                  <button
                                    key={p.label}
                                    type="button"
                                    onClick={() => {
                                      playSound("tap");
                                      setPartialCreditsInput(String(p.credits));
                                    }}
                                    className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
                                      parsedPartial === p.credits
                                        ? "bg-amber-400 border-amber-300 text-slate-950"
                                        : "bg-slate-950/80 border-white/15 text-slate-300 hover:border-amber-400/50"
                                    }`}
                                  >
                                    {p.label} ({p.credits})
                                  </button>
                                ))}
                              </div>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min={1}
                                  max={maxAward}
                                  required
                                  aria-label={`Partial credits for ${l.quest_title}`}
                                  value={partialCreditsInput}
                                  onChange={(e) =>
                                    setPartialCreditsInput(e.target.value)
                                  }
                                  className="w-20 rounded-xl border border-white/15 bg-slate-950 px-2.5 py-1.5 text-xs font-bold text-white focus:ring-2 focus:ring-amber-400 focus:outline-none"
                                />
                                <button
                                  type="submit"
                                  disabled={busy || !validPartial}
                                  className="ui-press px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 text-xs font-extrabold"
                                >
                                  Award +{validPartial ? parsedPartial : 0}
                                </button>
                              </div>
                            </form>
                          )}

                          {isRejectOpen && (
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                const trimmedNote = rejectNoteInput.trim();
                                const ok = await runAction(
                                  `/api/quest-logs/${l.id}/review`,
                                  "POST",
                                  {
                                    action: "REJECT",
                                    parentNote: trimmedNote || undefined,
                                  },
                                  trimmedNote
                                    ? `Rejected "${l.quest_title}" (${trimmedNote})`
                                    : `Rejected "${l.quest_title}"`
                                );
                                if (ok) {
                                  setRejectLogId(null);
                                  setRejectNoteInput("");
                                }
                              }}
                              className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 space-y-2.5 animate-fade-slide-up"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="text-[11px] font-bold text-rose-200">
                                  Optional reason for rejecting:
                                </span>
                                <div className="flex flex-wrap gap-1">
                                  {["Photo unclear", "Please re-do", "Not finished"].map(
                                    (chip) => (
                                      <button
                                        key={chip}
                                        type="button"
                                        onClick={() => {
                                          playSound("tap");
                                          setRejectNoteInput(chip);
                                        }}
                                        className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-rose-100 transition"
                                      >
                                        {chip}
                                      </button>
                                    )
                                  )}
                                </div>
                              </div>
                              <input
                                type="text"
                                maxLength={180}
                                aria-label={`Rejection reason for ${l.quest_title}`}
                                placeholder="e.g. Photo was blurry, please send a clearer one"
                                value={rejectNoteInput}
                                onChange={(e) => setRejectNoteInput(e.target.value)}
                                className="w-full rounded-xl bg-slate-950 border border-rose-400/30 px-3 py-2 text-xs text-white placeholder:text-slate-400 focus:ring-2 focus:ring-rose-400 focus:outline-none"
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectLogId(null);
                                    setRejectNoteInput("");
                                  }}
                                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-slate-200 transition"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  disabled={busy}
                                  className="px-3.5 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-xs font-bold text-white transition"
                                >
                                  Confirm Reject
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* Kid Quest Suggestions */}
            <section className={`order-4 bg-slate-900/75 backdrop-blur-md rounded-2xl border border-white/10 p-4 sm:p-5 space-y-3 shadow-lg ${pendingQuestRequests.length === 0 ? "hidden" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <Lightbulb className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400" />
                  Quest Suggestions ({pendingQuestRequests.length})
                </h2>
              </div>

              {pendingQuestRequests.length === 0 ? (
                <p className="text-sm text-slate-400 py-2">
                  No new habit or chore suggestions from kids.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {pendingQuestRequests.map((qr) => {
                    const priceVal = suggestPriceMap[qr.id] ?? 20;
                    const verifyVal =
                      suggestVerifyMap[qr.id] ?? "PARENT_APPROVAL";

                    return (
                      <div
                        key={qr.id}
                        className="rounded-2xl border border-emerald-400/25 bg-emerald-500/10 p-4 space-y-3"
                      >
                        <div className="flex items-start gap-3">
                          <span className="text-2xl shrink-0">{qr.icon}</span>
                          <div className="min-w-0">
                            <div className="font-bold text-white flex flex-wrap items-center gap-1.5">
                              <span>{qr.title}</span>
                              {overdueQuestIdeaHours.has(qr.id) && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 inline-flex items-center gap-1">
                                  <Clock className="w-2.5 h-2.5" />
                                  {overdueQuestIdeaHours.get(qr.id)}h+ overdue
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-300">
                              Suggested by {qr.kid_avatar}{" "}
                              <strong>{qr.kid_name}</strong> • {qr.category} •{" "}
                              {qr.suggested_cadence} •{" "}
                              {qr.suggested_scope === "HOUSEHOLD_SHARED"
                                ? "Shared"
                                : "Personal"}
                            </div>
                            {qr.description && (
                              <p className="text-xs text-slate-400 mt-1">
                                {qr.description}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-xs font-semibold text-slate-300">
                            Price (Credits):
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={priceVal}
                            onChange={(e) =>
                              setSuggestPriceMap({
                                ...suggestPriceMap,
                                [qr.id]: Number(e.target.value),
                              })
                            }
                            className="w-20 rounded-xl border border-white/15 bg-slate-950 px-2.5 py-1.5 text-xs font-bold text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                          />
                          <select
                            value={verifyVal}
                            onChange={(e) =>
                              setSuggestVerifyMap({
                                ...suggestVerifyMap,
                                [qr.id]: e.target.value as
                                  | "AUTO_TRUST"
                                  | "PARENT_APPROVAL",
                              })
                            }
                            className="rounded-xl border border-white/15 bg-slate-950 px-2 py-1.5 text-xs text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                          >
                            <option value="PARENT_APPROVAL">
                              Parent Check-In (Photo)
                            </option>
                            <option value="AUTO_TRUST">Instant</option>
                          </select>
                          <button
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/api/quest-requests/${qr.id}/review`,
                                "POST",
                                {
                                  action: "APPROVE",
                                  credit_reward: priceVal,
                                  verification_mode: verifyVal,
                                },
                                `Added "${qr.title}" at +${priceVal} credits!`
                              )
                            }
                            className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                          >
                            Approve & Add
                          </button>
                          <button
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/api/quest-requests/${qr.id}/review`,
                                "POST",
                                { action: "REJECT" },
                                `Declined "${qr.title}"`
                              )
                            }
                            className="px-3 py-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-xs font-bold"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Kid Reward Requests */}
            <section className={`order-5 bg-slate-900/75 backdrop-blur-md rounded-2xl border border-white/10 p-4 sm:p-5 space-y-3 shadow-lg ${pendingRewardRequests.length === 0 ? "hidden" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <Gift className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-400" />
                  Reward Requests ({pendingRewardRequests.length})
                </h2>
              </div>

              {pendingRewardRequests.length === 0 ? (
                <p className="text-sm text-slate-400 py-2">
                  No new reward requests from kids.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {pendingRewardRequests.map((rr) => {
                    const priceVal =
                      rewardReqPriceMap[rr.id] ?? rr.suggested_credits ?? 100;
                    const stockVal = rewardReqStockMap[rr.id] ?? "";

                    return (
                      <div
                        key={rr.id}
                        className="rounded-2xl border border-indigo-400/25 bg-indigo-500/10 p-4 space-y-3"
                      >
                        <div className="flex items-start gap-3">
                          <span className="text-2xl shrink-0">{rr.icon}</span>
                          <div className="min-w-0">
                            <div className="font-bold text-white flex flex-wrap items-center gap-1.5">
                              <span>{rr.title}</span>
                              {overdueRewardIdeaHours.has(rr.id) && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 inline-flex items-center gap-1">
                                  <Clock className="w-2.5 h-2.5" />
                                  {overdueRewardIdeaHours.get(rr.id)}h+ overdue
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-300">
                              Requested by {rr.kid_avatar}{" "}
                              <strong>{rr.kid_name}</strong>
                              {rr.suggested_credits
                                ? ` • Suggested ${rr.suggested_credits} credits`
                                : ""}
                            </div>
                            {rr.description && (
                              <p className="text-xs text-slate-400 mt-1">
                                {rr.description}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-xs font-semibold text-slate-300">
                            Price:
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={priceVal}
                            onChange={(e) =>
                              setRewardReqPriceMap({
                                ...rewardReqPriceMap,
                                [rr.id]: Number(e.target.value),
                              })
                            }
                            className="w-20 rounded-xl border border-white/15 bg-slate-950 px-2.5 py-1.5 text-xs font-bold text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                          />
                          <label className="text-xs font-semibold text-slate-300">
                            Stock (opt):
                          </label>
                          <input
                            type="number"
                            min={1}
                            placeholder="∞"
                            value={stockVal}
                            onChange={(e) =>
                              setRewardReqStockMap({
                                ...rewardReqStockMap,
                                [rr.id]: e.target.value,
                              })
                            }
                            className="w-16 rounded-xl border border-white/15 bg-slate-950 px-2.5 py-1.5 text-xs font-bold text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                          />
                          <button
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/api/reward-requests/${rr.id}/review`,
                                "POST",
                                {
                                  action: "APPROVE",
                                  credit_cost: priceVal,
                                  stock: stockVal.trim()
                                    ? Number(stockVal)
                                    : null,
                                },
                                `Added reward "${rr.title}" for ${priceVal} credits!`
                              )
                            }
                            className="px-3 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold"
                          >
                            Approve & Add
                          </button>
                          <button
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/api/reward-requests/${rr.id}/review`,
                                "POST",
                                { action: "REJECT" },
                                `Declined reward "${rr.title}"`
                              )
                            }
                            className="px-3 py-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-xs font-bold"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Bonus Credit Requests */}
            <section className={`order-3 bg-slate-900/75 backdrop-blur-md rounded-2xl border border-white/10 p-4 sm:p-5 space-y-3 shadow-lg ${pendingBonusRequests.length === 0 ? "hidden" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <HandHeart className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400" />
                  Bonus Requests ({pendingBonusRequests.length})
                </h2>
              </div>

              {pendingBonusRequests.length === 0 ? (
                <p className="text-sm text-slate-400 py-2">
                  No bonus credit requests waiting.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {pendingBonusRequests.map((br) => {
                    const awardVal =
                      bonusAwardMap[br.id] ?? br.requested_credits;
                    const kidObj = kids.find((k) => k.id === br.kid_id);
                    const muted = kidObj?.is_bonus_muted ?? false;

                    return (
                      <div
                        key={br.id}
                        className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-white flex flex-wrap items-center gap-1.5">
                              <span>{br.title}</span>
                              {overdueBonusHours.has(br.id) && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 inline-flex items-center gap-1">
                                  <Clock className="w-2.5 h-2.5" />
                                  {overdueBonusHours.get(br.id)}h+ overdue
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-300 mt-0.5">
                              {br.kid_avatar} <strong>{br.kid_name}</strong>{" "}
                              asked for{" "}
                              <strong className="text-amber-300">
                                +{br.requested_credits} credits
                              </strong>
                            </div>
                            {br.reason && (
                              <p className="text-xs text-slate-400 mt-1 italic">
                                &ldquo;{br.reason}&rdquo;
                              </p>
                            )}
                          </div>

                          <button
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/api/profiles/${br.kid_id}/mute`,
                                "POST",
                                { mute: !muted },
                                muted
                                  ? `Unmuted ${br.kid_name}'s bonus requests`
                                  : `Muted ${br.kid_name} from asking for bonuses for 24 hours`
                              )
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold border shrink-0 transition ${
                              muted
                                ? "bg-amber-400 border-amber-300 text-slate-950"
                                : "bg-slate-900 border-white/15 hover:bg-rose-500/20 hover:text-rose-200 text-slate-300"
                            }`}
                          >
                            {muted ? (
                              <>
                                <Volume2 className="w-3 h-3" /> Unmute
                              </>
                            ) : (
                              <>
                                <VolumeX className="w-3 h-3" /> Mute 24h
                              </>
                            )}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-xs font-semibold text-slate-300">
                            Award:
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={awardVal}
                            onChange={(e) =>
                              setBonusAwardMap({
                                ...bonusAwardMap,
                                [br.id]: Number(e.target.value),
                              })
                            }
                            className="w-20 rounded-xl border border-white/15 bg-slate-950 px-2.5 py-1.5 text-xs font-bold text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                          />
                          <button
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/api/bonus-requests/${br.id}/review`,
                                "POST",
                                { action: "APPROVE", approvedCredits: awardVal },
                                `Approved +${awardVal} bonus credits for ${br.kid_name}`
                              )
                            }
                            className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                          >
                            Approve
                          </button>
                          <button
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/api/bonus-requests/${br.id}/review`,
                                "POST",
                                { action: "REJECT" },
                                `Declined ${br.kid_name}'s bonus request`
                              )
                            }
                            className="px-3 py-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-xs font-bold"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

          </div>
        )}

        {/* Tab: Stats */}
        {tab === "stats" && (
          <div className="space-y-4 sm:space-y-5 animate-fade-slide-up">
            <EarningsChart
              currencySymbol={household.currency_symbol}
              kids={kids}
              title="Family & Child Analytics"
              rateCredits={household.rate_credits}
              rateMoneyMinor={household.rate_money_minor}
              investmentEnabled={Boolean(household.investment_bonus_enabled)}
              investmentBps={household.investment_bonus_bps ?? 200}
              investmentIntervalDays={household.investment_bonus_interval_days ?? 1}
              timezone={household.timezone}
            />
            <ActivityHeatmapAndRecords
              kids={kids}
              timezone={household.timezone}
            />
            {data.weeklyDigest && (
              <ParentWeeklyDigestCard digest={data.weeklyDigest} />
            )}
          </div>
        )}

        {/* Tab 2: Quests */}
        {tab === "quests" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fade-slide-up">
            <form
              onSubmit={handleCreateQuest}
              className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-6 space-y-4 shadow-lg h-fit"
            >
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Plus className="w-5 h-5 text-indigo-400" />
                New Quest or Habit
              </h2>

              <CustomIconPicker
                label="Icon"
                value={qIcon}
                onChange={setQIcon}
                presets={QUEST_ICONS}
              />

              <input
                type="text"
                required
                placeholder="Quest title (e.g. Tidy desk)"
                value={qTitle}
                onChange={(e) => setQTitle(e.target.value)}
                className={INPUT_CLS}
              />

              <input
                type="text"
                placeholder="Short instructions (optional)"
                value={qDesc}
                onChange={(e) => setQDesc(e.target.value)}
                className={INPUT_CLS}
              />

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Category
                  </label>
                  <select
                    value={qCategory}
                    onChange={(e) =>
                      setQCategory(e.target.value as "HABIT" | "CHORE")
                    }
                    className={INPUT_CLS}
                  >
                    <option value="HABIT">Personal Habit</option>
                    <option value="CHORE">Household Chore</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Credits Reward
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={qCredits}
                    onChange={(e) => setQCredits(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Verification
                  </label>
                  <select
                    value={qVerify}
                    onChange={(e) =>
                      setQVerify(
                        e.target.value as "AUTO_TRUST" | "PARENT_APPROVAL"
                      )
                    }
                    className={INPUT_CLS}
                  >
                    <option value="AUTO_TRUST">Instant (Auto-Award)</option>
                    <option value="PARENT_APPROVAL">Parent Check-In (Photo Required)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Scope
                  </label>
                  <select
                    value={qScope}
                    onChange={(e) =>
                      setQScope(
                        e.target.value as "PERSONAL" | "HOUSEHOLD_SHARED"
                      )
                    }
                    className={INPUT_CLS}
                  >
                    <option value="PERSONAL">Each Kid (Personal)</option>
                    <option value="HOUSEHOLD_SHARED">Shared (1st Claims)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Reset Cadence
                  </label>
                  <select
                    value={qCadence}
                    onChange={(e) =>
                      setQCadence(
                        e.target.value as "DAILY" | "WEEKLY" | "ONE_TIME"
                      )
                    }
                    className={INPUT_CLS}
                  >
                    <option value="DAILY">Daily</option>
                    <option value="WEEKLY">Weekly</option>
                    <option value="ONE_TIME">One-Time</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Max / Period
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    required
                    value={qMax}
                    onChange={(e) => setQMax(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Assign To
                </label>
                <select
                  value={qAssignedKid}
                  onChange={(e) => setQAssignedKid(e.target.value)}
                  className={INPUT_CLS}
                >
                  <option value="">All Kids</option>
                  {kids.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.avatar_emoji} {k.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-3 space-y-2">
                <div className="text-[11px] font-bold text-sky-200 flex items-center gap-1.5">
                  <Sunrise className="w-3.5 h-3.5 text-amber-300" />
                  Early Bird Bonus (Optional)
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">
                      Before time
                    </label>
                    <input
                      type="time"
                      aria-label="Early Bird cutoff time"
                      value={qEarlyCutoff}
                      onChange={(e) => setQEarlyCutoff(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">
                      Extra credits
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      placeholder="e.g. 5"
                      aria-label="Early Bird extra credits"
                      value={qEarlyBonus}
                      onChange={(e) => setQEarlyBonus(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-bold transition"
              >
                Create Quest
              </button>
            </form>

            <div className="lg:col-span-2 bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-6 space-y-4 shadow-lg">
              <h2 className="text-lg font-bold text-white">
                Active Quests & Habits ({quests.length})
              </h2>
              <div className="space-y-2.5">
                {quests.map((q) => (
                  <div
                    key={q.id}
                    className="flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-white/10 bg-slate-950/60 hover:border-white/20 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-2xl shrink-0">{q.icon}</span>
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {q.title}
                        </div>
                        <div className="text-xs text-slate-400">
                          {q.category} • +{q.credit_reward} credits •{" "}
                          {q.max_per_period}/{q.cadence.toLowerCase()} •{" "}
                          {q.verification_mode === "AUTO_TRUST"
                            ? "Instant"
                            : "Parent Approval"}{" "}
                          • {q.scope === "HOUSEHOLD_SHARED" ? "Shared" : "Personal"}
                          {q.assigned_kid_name ? ` • Only ${q.assigned_kid_name}` : ""}
                          {q.early_bird_cutoff && q.early_bird_bonus > 0
                            ? ` • 🌅 +${q.early_bird_bonus} before ${q.early_bird_cutoff}`
                            : ""}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingQuest(q)}
                        className="p-2 rounded-xl text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/15 transition"
                        title="Edit quest"
                        aria-label={`Edit ${q.title}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            `/api/quests/${q.id}`,
                            "DELETE",
                            undefined,
                            `Archived "${q.title}"`
                          )
                        }
                        className="p-2 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 transition"
                        title="Archive quest"
                        aria-label={`Archive ${q.title}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Rewards & Family Settings */}
        {tab === "rewards" && (
          <div className="space-y-6 animate-fade-slide-up">
            <form
              onSubmit={handleSaveSettings}
              className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-6 space-y-5 shadow-lg"
            >
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Settings className="w-5 h-5 text-amber-400" />
                Family Settings (Editable by Any Parent)
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Family Name
                  </label>
                  <input
                    type="text"
                    required
                    value={familyName}
                    onChange={(e) => setFamilyName(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                <CustomIconPicker
                  label="Family Icon (pick or type custom emoji)"
                  value={familyIcon}
                  onChange={setFamilyIcon}
                  presets={FAMILY_ICONS}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Credits
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={rateCredits}
                    onChange={(e) => setRateCredits(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Equals ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="0.5"
                    value={rateMajor}
                    onChange={(e) => setRateMajor(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Min Cash Out
                  </label>
                  <input
                    type="number"
                    min={1}
                    step={10}
                    value={minCashoutCredits}
                    onChange={(e) => setMinCashoutCredits(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Currency Symbol
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    value={currencySymbol}
                    onChange={(e) => setCurrencySymbol(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Timezone
                  </label>
                  <input
                    type="text"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    New Family PIN (opt)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="••••"
                    value={newFamilyPin}
                    onChange={(e) =>
                      setNewFamilyPin(
                        e.target.value.replace(/\D/g, "").slice(0, 4)
                      )
                    }
                    className={`${INPUT_CLS} font-mono`}
                  />
                </div>
              </div>

              {/* Investment Bonus (Parent Approval Required) */}
              <div className="rounded-2xl bg-slate-950/65 border border-sky-400/25 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white flex items-center gap-1.5">
                      <span>📈</span>
                      <span>Investment Bonus Settings</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Only active when approved by a parent. Kids earn this % on total savings (spendable + locked).
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={investEnabled}
                    onClick={() => {
                      playSound("tap");
                      setInvestEnabled((prev) => !prev);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition shrink-0 ${
                      investEnabled
                        ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                        : "bg-slate-800 border-white/15 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    {investEnabled ? "Active (Approved)" : "Off (Needs Approval)"}
                  </button>
                </div>

                <div
                  className={`grid grid-cols-1 sm:grid-cols-2 gap-3 transition ${
                    investEnabled ? "opacity-100" : "opacity-60"
                  }`}
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Percent Increase (%)
                    </label>
                    <div className="flex flex-wrap gap-1 mb-1.5">
                      {[0.1, 0.5, 1, 2, 5, 10].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => {
                            playSound("tap");
                            setInvestPercent(String(pct));
                          }}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                            Number(investPercent) === pct
                              ? "bg-sky-400 border-sky-300 text-slate-950"
                              : "bg-slate-900 border-white/10 text-slate-300 hover:bg-white/5"
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                    <input
                      type="number"
                      min="0.1"
                      max="100"
                      step="0.1"
                      aria-label="Investment bonus percent"
                      value={investPercent}
                      onChange={(e) => setInvestPercent(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Time Period (Days Between Payouts)
                    </label>
                    <div className="flex flex-wrap gap-1 mb-1.5">
                      {[
                        { d: 1, label: "Daily (1d)" },
                        { d: 3, label: "3d" },
                        { d: 7, label: "Weekly (7d)" },
                        { d: 30, label: "Monthly (30d)" },
                      ].map((opt) => (
                        <button
                          key={opt.d}
                          type="button"
                          onClick={() => {
                            playSound("tap");
                            setInvestIntervalDays(String(opt.d));
                          }}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                            Number(investIntervalDays) === opt.d
                              ? "bg-sky-400 border-sky-300 text-slate-950"
                              : "bg-slate-900 border-white/10 text-slate-300 hover:bg-white/5"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      step={1}
                      aria-label="Investment bonus time period days"
                      value={investIntervalDays}
                      onChange={(e) => setInvestIntervalDays(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                <div className="text-[11px] text-slate-300 bg-slate-900/70 border border-white/5 rounded-xl px-3 py-2 tabular-nums">
                  {investEnabled ? (
                    <>
                      Preview: <strong className="text-white">100 cr</strong>{" "}
                      savings →{" "}
                      <strong className="text-sky-300">
                        +
                        {Math.floor(
                          (100 *
                            Math.max(
                              0,
                              Math.round(Number(investPercent || 0) * 100)
                            ) +
                            9999) /
                            10000
                        )}{" "}
                        cr
                      </strong>{" "}
                      every{" "}
                      <strong className="text-white">
                        {Math.max(1, Math.trunc(Number(investIntervalDays || 1)))}
                      </strong>{" "}
                      day
                      {Math.max(1, Math.trunc(Number(investIntervalDays || 1))) ===
                      1
                        ? ""
                        : "s"}{" "}
                      (rounded up).
                    </>
                  ) : (
                    <span>
                      Currently <strong className="text-slate-200">off</strong>{" "}
                      — turn on the toggle above and click Save to enable.
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-slate-400">
                  Both parents can update the Family Name, Family Icon, money rate, and unified Family PIN.
                </p>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-bold transition"
                >
                  Save Family Settings
                </button>
              </div>
            </form>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form
                onSubmit={handleCreateReward}
                className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-6 space-y-4 shadow-lg h-fit"
              >
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Plus className="w-5 h-5 text-indigo-400" />
                  Add Reward
                </h2>
                <CustomIconPicker
                  label="Icon"
                  value={rIcon}
                  onChange={setRIcon}
                  presets={REWARD_ICONS}
                />
                <input
                  type="text"
                  required
                  placeholder="Reward title"
                  value={rTitle}
                  onChange={(e) => setRTitle(e.target.value)}
                  className={INPUT_CLS}
                />
                <input
                  type="text"
                  placeholder="Description (optional)"
                  value={rDesc}
                  onChange={(e) => setRDesc(e.target.value)}
                  className={INPUT_CLS}
                />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Type
                    </label>
                    <select
                      value={rType}
                      onChange={(e) =>
                        setRType(
                          e.target.value as "ITEM_OR_PRIVILEGE" | "CASH_OUT"
                        )
                      }
                      className={INPUT_CLS}
                    >
                      <option value="ITEM_OR_PRIVILEGE">Item/Privilege</option>
                      <option value="CASH_OUT">Cash Out</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Price (Credits)
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={rCost}
                      onChange={(e) => setRCost(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Stock (opt)
                    </label>
                    <input
                      type="number"
                      min={0}
                      placeholder="∞"
                      value={rStock}
                      onChange={(e) => setRStock(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-bold"
                >
                  Add to Reward Shop
                </button>
              </form>

              <div className="lg:col-span-2 bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-6 space-y-4 shadow-lg">
                <h2 className="text-lg font-bold text-white">
                  Reward Catalog ({rewards.length})
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {rewards.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-white/10 bg-slate-950/60 hover:border-white/20 transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-3xl shrink-0">{r.icon}</span>
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {r.title}
                          </div>
                          <div className="text-xs text-slate-400">
                            {r.credit_cost} credits{" "}
                            {r.type === "CASH_OUT" ? "(Cash Out)" : ""}
                            {r.stock !== null ? ` • Stock: ${r.stock}` : ""}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingReward(r);
                            setEditRewardStock(
                              r.stock === null ? "" : String(r.stock)
                            );
                          }}
                          className="p-2 rounded-xl text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/15 transition"
                          title="Edit reward"
                          aria-label={`Edit ${r.title}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            runAction(
                              `/api/rewards/${r.id}`,
                              "DELETE",
                              undefined,
                              `Removed reward "${r.title}"`
                            )
                          }
                          className="p-2 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 transition"
                          title="Remove reward"
                          aria-label={`Remove ${r.title}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: Messages */}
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

        {/* Tab 5: Family & Audit */}
        {tab === "kids" && (
          <div className="space-y-6 animate-fade-slide-up">
            <ConnectedAppsCard familyCode={household.family_code} />
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-6 space-y-4 shadow-lg">
                <h3 className="font-bold text-white flex items-center gap-2">
                  <Shield className="w-5 h-5 text-indigo-400" />
                  Parents ({parents.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {parents.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-white/10 bg-slate-950/60"
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-3xl">{p.avatar_emoji}</span>
                        <div>
                          <div className="font-bold text-white flex items-center gap-1.5">
                            {p.name}
                            {p.id === profile.id && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-400">
                            Uses unified Family PIN
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setEditingProfile(p)}
                          className="p-2 rounded-xl text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/15"
                          title="Edit parent"
                          aria-label={`Edit ${p.name}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {parents.length > 1 && p.id !== profile.id && (
                          <button
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/api/profiles/${p.id}`,
                                "DELETE",
                                undefined,
                                `Removed parent "${p.name}"`
                              )
                            }
                            className="p-2 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/15"
                            title="Remove parent"
                            aria-label={`Remove ${p.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Face ID & Touch ID Quick Unlock Section */}
                <div className="pt-3 border-t border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
                        <Fingerprint className="w-4 h-4 text-amber-300" />
                        Face ID & Touch ID Quick Unlock
                      </h4>
                      <p className="text-xs text-slate-400">
                        Unlock {profile.name} with Face ID, or Touch ID if Face ID is unavailable (Family PIN always remains as backup).
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRegisterPasskey("face")}
                        className="ui-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-bold shadow-sm"
                      >
                        <Fingerprint className="w-3.5 h-3.5" />
                        Enable Face ID / Passkey
                      </button>
                      {(data.passkeys || []).length > 0 && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleVerifyPasskeyTest()}
                            className="ui-press inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 disabled:opacity-50 text-emerald-200 text-xs font-bold"
                          >
                            <Check className="w-3.5 h-3.5" />
                            {faceIdVerified ? "Face ID Verified ✓" : "Verify Face ID Works"}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRegisterPasskey("touch")}
                            className="ui-press inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-white/15 disabled:opacity-50 text-amber-200 text-xs font-bold"
                          >
                            <Fingerprint className="w-3.5 h-3.5 text-amber-300" />
                            Add Touch ID Fallback
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {(data.passkeys || []).length > 0 && (
                    <div className="space-y-2">
                      {data.passkeys.map((pk) => (
                        <div
                          key={pk.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/70 border border-white/10 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-emerald-200">
                              🔐 {pk.device_label}
                            </span>
                            <span className="text-slate-400 ml-2 text-[11px]">
                              {pk.last_used_at
                                ? `Used ${pk.last_used_at.slice(0, 10)}`
                                : `Added ${pk.created_at.slice(0, 10)}`}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDeletePasskey(pk.id)}
                            aria-label={`Remove ${pk.device_label}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/15"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <form
                onSubmit={handleAddParent}
                className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-6 space-y-3 shadow-lg"
              >
                <h3 className="font-bold text-white flex items-center gap-2">
                  <Plus className="w-5 h-5 text-indigo-400" />
                  Add Another Parent
                </h3>
                <CustomIconPicker
                  label="Custom Icon"
                  value={newParentAvatar}
                  onChange={setNewParentAvatar}
                  presets={PARENT_AVATARS}
                />
                <input
                  type="text"
                  required
                  placeholder="Parent name (e.g. Dad)"
                  value={newParentName}
                  onChange={(e) => setNewParentName(e.target.value)}
                  className={INPUT_CLS}
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold"
                >
                  Add Parent Account
                </button>
              </form>
            </div>

            {/* Sick Day / Vacation Pause Bar */}
            <div className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-sky-400/25 p-4 sm:p-5 space-y-3 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-white flex items-center gap-2 text-sm sm:text-base">
                    <Snowflake className="w-4 h-4 text-sky-300" />
                    Sick Day / Vacation Pause &amp; Streak Freeze
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Freeze streaks during illness, exams, or trips so kids don&rsquo;t
                    lose progress. Daily free streak credits pause while frozen.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy || kids.length === 0}
                  onClick={() => {
                    playSound("tap");
                    setPauseModalTarget("ALL");
                  }}
                  className="ui-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-300/40 text-xs font-bold text-sky-100 disabled:opacity-45"
                >
                  <Snowflake className="w-3.5 h-3.5 text-sky-300" />
                  Pause All Kids
                </button>
              </div>

              {(data.streakPauses || []).length > 0 && (
                <div className="space-y-2 pt-1">
                  {(data.streakPauses || []).map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-950/65 border border-sky-400/20 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-lg shrink-0">{p.kid_avatar}</span>
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {p.kid_name}{" "}
                            <span className="text-sky-200 font-semibold">
                              · {formatPauseReason(p.reason)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {p.start_day_key === p.end_day_key
                              ? p.start_day_key
                              : `${p.start_day_key} → ${p.end_day_key}`}
                            {p.note ? ` · ${p.note}` : ""}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            `/api/pauses/${p.id}`,
                            "DELETE",
                            undefined,
                            `Resumed ${p.kid_name}'s streak!`
                          )
                        }
                        className="ui-press px-2.5 py-1 rounded-xl bg-white/10 hover:bg-rose-500/20 hover:text-rose-200 text-slate-200 text-[11px] font-bold transition shrink-0"
                      >
                        Resume / Cancel
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Kids Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {kids.map((k) => (
                <div
                  key={k.id}
                  className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-5 space-y-3 shadow-lg"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-3xl shrink-0">{k.avatar_emoji}</span>
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {k.name}
                        </div>
                        <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5">
                          {(() => {
                            const s = getStreakVisualState({
                              todayCompletedCount: k.wallet.today_completed_count,
                              todayPendingCount: k.wallet.today_pending_count,
                              allDailyDone: k.wallet.today_daily_all_done,
                              isFrozen: Boolean(k.activePause),
                            });
                            return (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${s.pillClass}`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    s.tone === "GREY"
                                      ? "bg-slate-500"
                                      : s.tone === "RED"
                                        ? "bg-rose-400"
                                        : "bg-amber-300"
                                  }`}
                                />
                                {k.wallet.streak_days}d · {s.label}
                              </span>
                            );
                          })()}
                          {k.activePause && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-300/35 text-[10px] font-bold text-sky-100">
                              <Snowflake className="w-2.5 h-2.5 text-sky-300" />
                              Frozen
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xl font-extrabold text-amber-300">
                        {k.wallet.available_credits}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Escrow: {k.wallet.escrow_credits}
                      </div>
                    </div>
                  </div>
                  <div className="text-xs text-slate-300 bg-slate-950/60 rounded-xl px-3 py-2 flex justify-between border border-white/5">
                    <span>Cash value:</span>
                    <strong className="text-white">
                      {formatMoney(
                        k.wallet.available_money_minor,
                        household.currency_symbol
                      )}
                    </strong>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        disabled={busy}
                        onClick={() => handleSendReminder(k.id, k.name)}
                        className="ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-indigo-400/35 bg-indigo-500/15 hover:bg-indigo-500/30 text-indigo-100"
                        title={`Send 1-tap quest reminder to ${k.name}`}
                      >
                        <BellRing className="w-3.5 h-3.5 text-amber-300" />
                        Remind
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          playSound("tap");
                          setScheduleKidId(k.id);
                        }}
                        className="ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-amber-400/35 bg-amber-500/15 hover:bg-amber-500/30 text-amber-100"
                        title={`Schedule timed reminder (e.g. before class) for ${k.name}`}
                      >
                        <AlarmClock className="w-3.5 h-3.5 text-amber-300" />
                        Schedule
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          playSound("tap");
                          if (k.activePause) {
                            runAction(
                              `/api/pauses/${k.activePause.id}`,
                              "DELETE",
                              undefined,
                              `Resumed ${k.name}'s streak!`
                            );
                          } else {
                            setPauseModalTarget(k.id);
                          }
                        }}
                        className={`ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                          k.activePause
                            ? "bg-sky-400 border-sky-300 text-slate-950"
                            : "border-sky-400/35 bg-sky-500/15 hover:bg-sky-500/30 text-sky-100"
                        }`}
                        title={
                          k.activePause
                            ? `Resume ${k.name}'s frozen streak`
                            : `Pause / freeze streak for ${k.name}`
                        }
                      >
                        <Snowflake className="w-3.5 h-3.5" />
                        {k.activePause ? "Resume" : "Pause / Freeze"}
                      </button>
                      <button
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            `/api/profiles/${k.id}/mute`,
                            "POST",
                            { mute: !k.is_bonus_muted },
                            k.is_bonus_muted
                              ? `Unmuted ${k.name}`
                              : `Muted ${k.name}'s bonus requests for 24h`
                          )
                        }
                        className={`ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                          k.is_bonus_muted
                            ? "bg-amber-400 border-amber-300 text-slate-950"
                            : "bg-slate-950 border-white/15 hover:bg-rose-500/20 hover:text-rose-200 text-slate-300"
                        }`}
                      >
                        {k.is_bonus_muted ? (
                          <>
                            <Volume2 className="w-3.5 h-3.5" /> Unmute Bonus
                          </>
                        ) : (
                          <>
                            <VolumeX className="w-3.5 h-3.5" /> Mute Bonus 24h
                          </>
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingProfile(k)}
                      className="p-2 rounded-xl text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/15"
                      title="Edit kid"
                      aria-label={`Edit ${k.name}`}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="bg-slate-900/75 backdrop-blur-md rounded-2xl border border-white/10 p-4 sm:p-5 space-y-3 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-white flex items-center gap-2 text-sm sm:text-base">
                  <BellRing className="w-4 h-4 text-indigo-400" />
                  Active Kid Reminders ({(data.reminders || []).length})
                </h3>
                {kids.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      playSound("tap");
                      setScheduleKidId(kids[0].id);
                    }}
                    className="ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-xs font-bold text-amber-200"
                  >
                    <AlarmClock className="w-3.5 h-3.5" />+ Schedule
                  </button>
                )}
              </div>
              <div className="max-h-96 overflow-y-auto pr-1">
                <ActiveRemindersList
                  reminders={data.reminders || []}
                  showKidBadge
                  busyId={dismissingRemId}
                  onDismiss={handleDismissReminder}
                  emptyText="No active reminders scheduled for your kids yet."
                />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleManualAdjust}
                className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-6 space-y-3 shadow-lg"
              >
                <h3 className="font-bold text-white flex items-center gap-2">
                  <Coins className="w-5 h-5 text-amber-400" />
                  Manual Bonus or Deduction
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={adjKidId}
                    onChange={(e) => setAdjKidId(Number(e.target.value))}
                    className={INPUT_CLS}
                  >
                    {kids.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.avatar_emoji} {k.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    required
                    value={adjDelta}
                    onChange={(e) => setAdjDelta(e.target.value)}
                    placeholder="+10 or -10"
                    className={INPUT_CLS}
                  />
                </div>
                <input
                  type="text"
                  required
                  placeholder="Reason (e.g. Helped carry groceries)"
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  className={INPUT_CLS}
                />
                <button
                  type="submit"
                  disabled={busy || kids.length === 0}
                  className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold"
                >
                  Apply Adjustment
                </button>
              </form>

              <form
                onSubmit={handleAddKid}
                className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-6 space-y-3 shadow-lg"
              >
                <h3 className="font-bold text-white flex items-center gap-2">
                  <Plus className="w-5 h-5 text-emerald-400" />
                  Add Kid Profile
                </h3>
                <CustomIconPicker
                  label="Custom Icon"
                  value={newKidAvatar}
                  onChange={setNewKidAvatar}
                  presets={KID_AVATARS}
                />
                <input
                  type="text"
                  required
                  placeholder="Kid name"
                  value={newKidName}
                  onChange={(e) => setNewKidName(e.target.value)}
                  className={INPUT_CLS}
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                >
                  Add Kid
                </button>
              </form>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-6 space-y-3 shadow-lg">
                <h3 className="font-bold text-white">
                  Recent Quest Claims (Audit & Revoke)
                </h3>
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {recentLogs.map((l) => {
                    const logPhotos = parseQuestPhotos(l.photos_json);
                    return (
                      <div
                        key={l.id}
                        className="flex items-start justify-between gap-2 p-3 rounded-2xl bg-slate-950/60 border border-white/10"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="text-xl shrink-0">{l.quest_icon}</span>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate">
                              {l.quest_title}
                            </div>
                            <div className="text-xs text-slate-400">
                              {l.kid_avatar} {l.kid_name} • {l.period_key} •{" "}
                              {l.status}
                              {l.status === "CREDITED" && (
                                <span className="text-amber-300 font-semibold">
                                  {" "}
                                  • +{l.credits_awarded}
                                  {l.quest_credit_reward &&
                                  l.credits_awarded < l.quest_credit_reward
                                    ? `/${l.quest_credit_reward} (Partial)`
                                    : ""}{" "}
                                  cr
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-300/90 mt-0.5 flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                              Completed{" "}
                              {formatCompletedDateTime(
                                l.completed_at || l.logged_at,
                                household.timezone
                              )}
                            </div>
                            {l.note && (
                              <p className="mt-1 text-xs text-slate-200 italic break-words">
                                &ldquo;{l.note}&rdquo;
                              </p>
                            )}
                            {l.parent_note && (
                              <p className="mt-1 text-xs text-rose-200 bg-rose-500/10 border border-rose-400/20 rounded-lg px-2 py-1 break-words">
                                Rejection note: {l.parent_note}
                              </p>
                            )}
                            <PhotoAttachments
                              photos={logPhotos}
                              label={`${l.kid_name} — ${l.quest_title}`}
                              compact
                            />
                          </div>
                        </div>
                        {l.status === "CREDITED" && (
                          <button
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/api/quest-logs/${l.id}/review`,
                                "POST",
                                { action: "REVOKE" },
                                `Revoked "${l.quest_title}" (-${l.credits_awarded} credits)`
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-rose-400/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-xs font-bold shrink-0"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Revoke
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-6 space-y-3 shadow-lg">
                <h3 className="font-bold text-white">Credit Ledger</h3>
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {ledger.map((e) => (
                    <div
                      key={e.id}
                      className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-slate-950/60 border border-white/10 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          {e.kid_avatar} {e.kid_name} — {e.description}
                        </div>
                        <div className="text-slate-400">{e.entry_type}</div>
                      </div>
                      <div className="text-right font-mono font-bold shrink-0">
                        {e.available_delta !== 0 && (
                          <div
                            className={
                              e.available_delta > 0
                                ? "text-emerald-300"
                                : "text-rose-300"
                            }
                          >
                            Avail: {e.available_delta > 0 ? "+" : ""}
                            {e.available_delta}
                          </div>
                        )}
                        {e.escrow_delta !== 0 && (
                          <div className="text-amber-300">
                            Escrow: {e.escrow_delta > 0 ? "+" : ""}
                            {e.escrow_delta}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Self Custom Icon & Theme Modal */}
      <Modal
        open={selfIconOpen}
        onClose={closeSelfCustomizeModal}
        maxWidthClass="max-w-lg"
        title="Customize Profile & Theme"
      >
        <form onSubmit={handleSaveSelfIcon} className="space-y-4">
          <CustomIconPicker
            label="Profile Icon"
            value={selfIcon}
            onChange={setSelfIcon}
            presets={PARENT_AVATARS}
          />
          <ThemePicker
            themeId={selfTheme}
            onThemeChange={(nextTheme) => {
              setSelfTheme(nextTheme);
              applyThemeToDocument(nextTheme, selfParticle, false);
            }}
            particleChoice={selfParticle}
            onParticleChange={(nextParticle) => {
              setSelfParticle(nextParticle);
              applyThemeToDocument(selfTheme, nextParticle, false);
            }}
          />
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={closeSelfCustomizeModal}
              className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !selfIcon.trim()}
              className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-sm font-bold text-white"
            >
              Save Profile
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Quest Modal */}
      <Modal
        open={Boolean(editingQuest)}
        onClose={() => setEditingQuest(null)}
        title="Edit Quest"
      >
        {editingQuest && (
          <form onSubmit={handleUpdateQuest} className="space-y-3">
            <CustomIconPicker
              label="Icon"
              value={editingQuest.icon}
              onChange={(ic) =>
                setEditingQuest({ ...editingQuest, icon: ic })
              }
              presets={QUEST_ICONS}
            />

            <input
              type="text"
              required
              value={editingQuest.title}
              onChange={(e) =>
                setEditingQuest({ ...editingQuest, title: e.target.value })
              }
              className={`${INPUT_CLS} font-medium`}
            />

            <input
              type="text"
              placeholder="Description"
              value={editingQuest.description}
              onChange={(e) =>
                setEditingQuest({
                  ...editingQuest,
                  description: e.target.value,
                })
              }
              className={INPUT_CLS}
            />

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Category
                </label>
                <select
                  value={editingQuest.category}
                  onChange={(e) =>
                    setEditingQuest({
                      ...editingQuest,
                      category: e.target.value as "HABIT" | "CHORE",
                    })
                  }
                  className={INPUT_CLS}
                >
                  <option value="HABIT">Personal Habit</option>
                  <option value="CHORE">Household Chore</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Credits Reward
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={editingQuest.credit_reward}
                  onChange={(e) =>
                    setEditingQuest({
                      ...editingQuest,
                      credit_reward: Number(e.target.value),
                    })
                  }
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Verification
                </label>
                <select
                  value={editingQuest.verification_mode}
                  onChange={(e) =>
                    setEditingQuest({
                      ...editingQuest,
                      verification_mode: e.target.value as
                        | "AUTO_TRUST"
                        | "PARENT_APPROVAL",
                    })
                  }
                  className={INPUT_CLS}
                >
                  <option value="AUTO_TRUST">Instant (Auto-Award)</option>
                  <option value="PARENT_APPROVAL">Parent Check-In (Photo Required)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Scope
                </label>
                <select
                  value={editingQuest.scope}
                  onChange={(e) =>
                    setEditingQuest({
                      ...editingQuest,
                      scope: e.target.value as
                        | "PERSONAL"
                        | "HOUSEHOLD_SHARED",
                    })
                  }
                  className={INPUT_CLS}
                >
                  <option value="PERSONAL">Each Kid (Personal)</option>
                  <option value="HOUSEHOLD_SHARED">Shared (1st Claims)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Cadence
                </label>
                <select
                  value={editingQuest.cadence}
                  onChange={(e) =>
                    setEditingQuest({
                      ...editingQuest,
                      cadence: e.target.value as
                        | "DAILY"
                        | "WEEKLY"
                        | "ONE_TIME",
                    })
                  }
                  className={INPUT_CLS}
                >
                  <option value="DAILY">Daily</option>
                  <option value="WEEKLY">Weekly</option>
                  <option value="ONE_TIME">One-Time</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Max / Period
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  required
                  value={editingQuest.max_per_period}
                  onChange={(e) =>
                    setEditingQuest({
                      ...editingQuest,
                      max_per_period: Number(e.target.value),
                    })
                  }
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Assign To
              </label>
              <select
                value={editingQuest.assigned_kid_id ?? ""}
                onChange={(e) =>
                  setEditingQuest({
                    ...editingQuest,
                    assigned_kid_id: e.target.value
                      ? Number(e.target.value)
                      : null,
                  })
                }
                className={INPUT_CLS}
              >
                <option value="">All Kids</option>
                {kids.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.avatar_emoji} {k.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-3 space-y-2">
              <div className="text-[11px] font-bold text-sky-200 flex items-center gap-1.5">
                <Sunrise className="w-3.5 h-3.5 text-amber-300" />
                Early Bird Bonus (Optional)
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">
                    Before time
                  </label>
                  <input
                    type="time"
                    value={editingQuest.early_bird_cutoff ?? ""}
                    onChange={(e) =>
                      setEditingQuest({
                        ...editingQuest,
                        early_bird_cutoff: e.target.value || null,
                      })
                    }
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">
                    Extra credits
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={editingQuest.early_bird_bonus || ""}
                    onChange={(e) =>
                      setEditingQuest({
                        ...editingQuest,
                        early_bird_bonus: Number(e.target.value || 0),
                      })
                    }
                    className={INPUT_CLS}
                  />
                </div>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingQuest(null)}
                className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-sm font-bold text-white"
              >
                Save Changes
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Edit Reward Modal */}
      <Modal
        open={Boolean(editingReward)}
        onClose={() => setEditingReward(null)}
        title="Edit Reward"
      >
        {editingReward && (
          <form onSubmit={handleUpdateReward} className="space-y-3">
            <CustomIconPicker
              label="Icon"
              value={editingReward.icon}
              onChange={(ic) =>
                setEditingReward({ ...editingReward, icon: ic })
              }
              presets={REWARD_ICONS}
            />

            <input
              type="text"
              required
              value={editingReward.title}
              onChange={(e) =>
                setEditingReward({
                  ...editingReward,
                  title: e.target.value,
                })
              }
              className={`${INPUT_CLS} font-medium`}
            />

            <input
              type="text"
              placeholder="Description"
              value={editingReward.description}
              onChange={(e) =>
                setEditingReward({
                  ...editingReward,
                  description: e.target.value,
                })
              }
              className={INPUT_CLS}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Type
                </label>
                <select
                  value={editingReward.type}
                  onChange={(e) =>
                    setEditingReward({
                      ...editingReward,
                      type: e.target.value as
                        | "ITEM_OR_PRIVILEGE"
                        | "CASH_OUT",
                    })
                  }
                  className={INPUT_CLS}
                >
                  <option value="ITEM_OR_PRIVILEGE">Item/Privilege</option>
                  <option value="CASH_OUT">Cash Out</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Price (Credits)
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={editingReward.credit_cost}
                  onChange={(e) =>
                    setEditingReward({
                      ...editingReward,
                      credit_cost: Number(e.target.value),
                    })
                  }
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Stock (opt)
                </label>
                <input
                  type="number"
                  min={0}
                  placeholder="∞"
                  value={editRewardStock}
                  onChange={(e) => setEditRewardStock(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingReward(null)}
                className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-sm font-bold text-white"
              >
                Save Changes
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Edit Profile Modal */}
      <Modal
        open={Boolean(editingProfile)}
        onClose={() => setEditingProfile(null)}
        maxWidthClass="max-w-sm"
        title={
          editingProfile
            ? `Edit ${editingProfile.role === "PARENT" ? "Parent" : "Kid"}`
            : "Edit Profile"
        }
      >
        {editingProfile && (
          <form onSubmit={handleUpdateProfile} className="space-y-3">
            <CustomIconPicker
              label="Custom Icon"
              value={editingProfile.avatar_emoji}
              onChange={(ic) =>
                setEditingProfile({ ...editingProfile, avatar_emoji: ic })
              }
              presets={
                editingProfile.role === "PARENT"
                  ? PARENT_AVATARS
                  : KID_AVATARS
              }
            />
            <input
              type="text"
              required
              value={editingProfile.name}
              onChange={(e) =>
                setEditingProfile({
                  ...editingProfile,
                  name: e.target.value,
                })
              }
              className={`${INPUT_CLS} font-medium`}
            />
            <ThemePicker
              compact
              themeId={resolveThemeId(editingProfile.color_theme)}
              onThemeChange={(nextTheme) =>
                setEditingProfile({
                  ...editingProfile,
                  color_theme: nextTheme,
                })
              }
            />
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingProfile(null)}
                className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-sm font-bold text-white"
              >
                Save Profile
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Schedule Kid Reminder Modal */}
      <Modal
        open={scheduleKidId !== null}
        onClose={() => setScheduleKidId(null)}
        title={
          <>
            <AlarmClock className="w-5 h-5 text-amber-400" />
            Schedule Kid Reminder
          </>
        }
      >
        <p className="text-xs text-slate-400">
          Set an event time and how many minutes beforehand ChoreQuest should alert your child.
        </p>
        {scheduleKidId !== null && (
          <ReminderComposerForm
            key={scheduleKidId}
            kids={kids}
            defaultKidId={scheduleKidId}
            onCancel={() => setScheduleKidId(null)}
            onCreated={async (rem) => {
              setScheduleKidId(null);
              setBanner({
                type: "success",
                text: `Scheduled "${rem.title}" reminder!`,
              });
              await loadDashboard();
            }}
          />
        )}
      </Modal>

      {pauseModalTarget !== null && (
        <StreakPauseModal
          key={String(pauseModalTarget)}
          open
          onClose={() => setPauseModalTarget(null)}
          kids={kids}
          initialTarget={pauseModalTarget}
          onCreated={loadDashboard}
          onSuccess={(text) => setBanner({ type: "success", text })}
        />
      )}

      {/* Phone Bottom Thumb Navigation Dock */}
      {isPhone && (
        <nav
          aria-label="Parent navigation"
          className="fixed bottom-0 inset-x-0 z-40 bg-[var(--theme-chrome)] [backface-visibility:hidden] border-t border-white/15 px-1 pt-1 pb-[calc(0.4rem+env(safe-area-inset-bottom))] grid grid-cols-6 gap-0.5 shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
        >
          {(
            [
              {
                id: "queue",
                label: "Queue",
                Icon: ShieldCheck,
                badge: totalQueueCount,
                badgeColor: "bg-amber-400 text-slate-950",
              },
              {
                id: "stats",
                label: "Stats",
                Icon: BarChart3,
                badge: 0,
                badgeColor: "",
              },
              {
                id: "quests",
                label: "Quests",
                Icon: ListChecks,
                badge: 0,
                badgeColor: "",
              },
              {
                id: "rewards",
                label: "Shop",
                Icon: Gift,
                badge: 0,
                badgeColor: "",
              },
              {
                id: "messages",
                label: "Chat",
                Icon: MessageCircle,
                badge: unreadSummary.total,
                badgeColor: "bg-rose-500 text-white shadow-sm shadow-rose-500/40",
              },
              {
                id: "kids",
                label: "Family",
                Icon: Users,
                badge: 0,
                badgeColor: "",
              },
            ] as const
          ).map(({ id, label, Icon, badge, badgeColor }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  playSound("tap");
                  setTab(id);
                }}
                className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[9.5px] tracking-tight font-bold transition ${
                  active
                    ? "bg-indigo-500/20 text-indigo-100"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {active && (
                  <span className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-amber-300" />
                )}
                <span className="relative inline-flex items-center justify-center">
                  <Icon className={`w-4 h-4 ${active ? "text-amber-300" : ""}`} />
                  {badge > 0 && (
                    <span
                      aria-label={
                        id === "messages"
                          ? `${badge} unread messages`
                          : `${badge} pending queue items`
                      }
                      className={`absolute -top-1.5 -right-2.5 min-w-[15px] h-[15px] px-1 rounded-full text-[9px] font-extrabold flex items-center justify-center animate-badge-pop ${badgeColor}`}
                    >
                      {badge > 99 ? "99+" : badge}
                    </span>
                  )}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}

function TabBtn({
  active,
  onClick,
  icon,
  label,
  badge = 0,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  badge?: number;
}) {
  return (
    <button
      onClick={() => {
        playSound("tap");
        onClick();
      }}
      className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap active:scale-[0.97] ${
        active
          ? "bg-indigo-500 text-white shadow-sm"
          : "text-slate-300 hover:bg-white/5"
      }`}
    >
      {icon}
      <span>{label}</span>
      {badge > 0 && (
        <span
          aria-label={`${badge} unread messages`}
          className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[11px] font-extrabold inline-flex items-center justify-center shadow-sm shadow-rose-500/40 animate-badge-pop"
        >
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </button>
  );
}
