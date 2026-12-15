"use client";

import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Fingerprint,
  KeyRound,
  Laptop,
  Lock,
  LogIn,
  Plus,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import CustomIconPicker from "@/components/CustomIconPicker";
import Modal from "@/components/Modal";
import SoundToggle from "@/components/SoundToggle";
import type { PublicProfile, Role } from "@/db/types";
import {
  clearClientCaches,
  readCachedSession,
  writeCachedSession,
} from "@/lib/client-cache";
import { formatMoney, type SessionResponse } from "@/lib/client-types";
import { useDeviceProfile } from "@/lib/device";
import { playPinKey, playSound } from "@/lib/sounds";
import {
  getBiometricUiLabels,
  isWebAuthnSupported,
  runPasskeyAuthentication,
  runPasskeyRegistration,
  type BiometricMode,
} from "@/lib/webauthn-client";

const SERVER_BIOMETRIC_LABELS = {
  primary: "Face ID / Touch ID",
  unlockBtn: "Unlock with Face ID / Touch ID",
  touchFallbackBtn: "Use Touch ID / Passkey Fallback",
};

const emptySubscribe = () => () => {};

const FAMILY_ICONS = ["🏆", "🏡", "🦁", "🚀", "🌟", "💎", "🏰", "🌈"];
const PARENT_AVATARS = ["👑", "👩", "👨", "🧔", "👵", "👴", "🦸"];
const KID_AVATARS = ["🦊", "🐼", "🦁", "🦄", "🐸", "🚀", "🌟", "🦖"];
const KID_THEMES = [
  { id: "indigo", label: "Indigo" },
  { id: "emerald", label: "Emerald" },
  { id: "amber", label: "Amber" },
  { id: "rose", label: "Rose" },
];

const CURRENCIES = [
  { code: "INR", symbol: "₹", label: "INR (₹)" },
  { code: "USD", symbol: "$", label: "USD ($)" },
  { code: "EUR", symbol: "€", label: "EUR (€)" },
  { code: "GBP", symbol: "£", label: "GBP (£)" },
];

interface DraftParent {
  name: string;
  avatar_emoji: string;
}

interface DraftKid {
  name: string;
  avatar_emoji: string;
  color_theme: string;
}

export default function ProfileLauncher() {
  const router = useRouter();
  const { isPhone } = useDeviceProfile();
  const [data, setData] = useState<SessionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [setupMode, setSetupMode] = useState<"CREATE" | "JOIN">("CREATE");
  const [joinCode, setJoinCode] = useState("");

  const [selectedParent, setSelectedParent] = useState<PublicProfile | null>(
    null
  );
  const [pinInput, setPinInput] = useState("");
  const [makePrimaryOnLogin, setMakePrimaryOnLogin] = useState(false);
  const [showAllProfiles, setShowAllProfiles] = useState(false);
  const [primaryPinTarget, setPrimaryPinTarget] = useState<{
    profile: PublicProfile | null;
  } | null>(null);
  const [primaryPinInput, setPrimaryPinInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [biometricSetupHint, setBiometricSetupHint] = useState<string | null>(
    null
  );
  const [enrollBiometricMode, setEnrollBiometricMode] = useState<
    BiometricMode | "none"
  >("face");
  const mainPinRef = useRef<HTMLInputElement>(null);
  const modalPinRef = useRef<HTMLInputElement>(null);
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const passkeySupported = isClient && isWebAuthnSupported();
  const biometricLabels = useMemo(
    () => (isClient ? getBiometricUiLabels() : SERVER_BIOMETRIC_LABELS),
    [isClient]
  );

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addGatePin, setAddGatePin] = useState("");
  const [addPinVerified, setAddPinVerified] = useState(false);
  const [addRole, setAddRole] = useState<Role>("KID");
  const [addName, setAddName] = useState("");
  const [addAvatar, setAddAvatar] = useState("🦊");
  const [addError, setAddError] = useState<string | null>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [householdName, setHouseholdName] = useState("Our Family");
  const [householdIcon, setHouseholdIcon] = useState("🏆");
  const [familyPin, setFamilyPin] = useState("");
  const [currencyCode, setCurrencyCode] = useState("INR");
  const [rateCredits, setRateCredits] = useState("100");
  const [rateMajorMoney, setRateMajorMoney] = useState("50");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [seedStarter, setSeedStarter] = useState(true);
  const [parents, setParents] = useState<DraftParent[]>([
    { name: "Mom", avatar_emoji: "👩" },
  ]);
  const [kids, setKids] = useState<DraftKid[]>([
    { name: "Aarav", avatar_emoji: "🦊", color_theme: "indigo" },
  ]);

  async function refreshSession() {
    const res = await fetch("/api/session", { cache: "no-store" });
    if (res.status === 204) return;
    const json = (await res.json()) as SessionResponse;
    writeCachedSession(json);
    setData(json);
  }

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const wantsSwitch = params.get("switch") === "1";

    const cached = readCachedSession<SessionResponse>();
    if (cached) {
      queueMicrotask(() => {
        if (!active) return;
        if (wantsSwitch) setShowAllProfiles(true);
        setData(cached.data);
        if (cached.data.primaryProfile?.role === "PARENT") {
          setEnrollBiometricMode(
            cached.data.primaryProfile.has_passkey ? "none" : "face"
          );
        }
        setLoading(false);
      });
    }

    const sessionUrl = cached?.version
      ? `/api/session?v=${encodeURIComponent(cached.version)}`
      : "/api/session";

    fetch(sessionUrl, { cache: "no-store" })
      .then(async (res) => {
        const json =
          res.status === 204 && cached
            ? cached.data
            : ((await res.json()) as SessionResponse);
        if (!active) return;
        if (res.status !== 204) {
          writeCachedSession(json);
          setData(json);
        }
        if (wantsSwitch) {
          setShowAllProfiles(true);
        }
        if (json.primaryProfile?.role === "PARENT") {
          setEnrollBiometricMode(
            json.primaryProfile.has_passkey ? "none" : "face"
          );
        }
        try {
          const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
          if (detected) setTimezone(detected);
        } catch {
          // keep default
        }

        // If this device's Main Account is a Kid and the user opened the app normally,
        // sign straight into that Kid dashboard with zero extra prompts.
        if (
          json.initialized &&
          !wantsSwitch &&
          json.primaryProfile?.role === "KID"
        ) {
          if (json.currentProfile?.id === json.primaryProfile.id) {
            playSound("loginSwoosh");
            router.replace("/kid");
            return;
          }
          const loginRes = await fetch("/api/session", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              profileId: json.primaryProfile.id,
              pin: "",
            }),
          });
          if (loginRes.ok) {
            playSound("loginSwoosh");
            router.replace("/kid");
            return;
          }
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active && !cached) {
          setError("Could not connect to ChoreQuest server.");
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [router]);

  function updatePinDigits(
    raw: string,
    prev: string,
    setter: (v: string) => void
  ): string {
    const next = raw.replace(/\D/g, "").slice(0, 4);
    if (next.length > prev.length) {
      playPinKey(next.length);
    }
    setter(next);
    return next;
  }

  async function handleSelectProfile(profile: PublicProfile) {
    setError(null);
    setBiometricSetupHint(null);
    if (profile.role === "PARENT") {
      playSound("tap");
      setSelectedParent(profile);
      setPinInput("");
      setMakePrimaryOnLogin(false);
      setEnrollBiometricMode(profile.has_passkey ? "none" : "face");
      return;
    }
    await loginProfile(profile.id, "", false);
  }

  async function loginProfile(
    profileId: number,
    pin: string,
    makePrimary = false,
    enrollAfterPin: BiometricMode | "none" = "none"
  ) {
    setSubmitting(true);
    setError(null);
    setBiometricSetupHint(null);
    try {
      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId, pin, makePrimary }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setError(json.error || "Could not switch profile");
        return;
      }

      if (
        json.profile.role === "PARENT" &&
        passkeySupported &&
        enrollAfterPin !== "none"
      ) {
        try {
          const optRes = await fetch("/api/webauthn/register/options", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mode: enrollAfterPin }),
          });
          const optJson = await optRes.json();
          if (optRes.ok && optJson?.options) {
            const payload = await runPasskeyRegistration(
              optJson.options,
              enrollAfterPin
            );
            await fetch("/api/webauthn/register/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });
            playSound("celebrate");
            router.push("/parent");
            return;
          }
        } catch {
          // Safari may require a direct tap inside /parent; user can finish there seamlessly
        }
      }

      playSound(pin ? "pinSuccess" : "loginSwoosh");
      router.push(json.profile.role === "PARENT" ? "/parent" : "/kid");
    } catch {
      playSound("pinError");
      setError("Network error while switching profile");
    } finally {
      setSubmitting(false);
    }
  }

  async function loginWithPasskey(
    profileId: number,
    makePrimary = false,
    mode: BiometricMode = "face"
  ) {
    playSound("tap");
    setSubmitting(true);
    setError(null);
    setBiometricSetupHint(null);
    try {
      const optRes = await fetch("/api/webauthn/auth/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId, mode }),
      });
      const optJson = await optRes.json();
      if (!optRes.ok) {
        playSound("pinError");
        setError(optJson.error || "Biometric unlock unavailable");
        return;
      }

      const assertion = await runPasskeyAuthentication(optJson.options);
      const verRes = await fetch("/api/webauthn/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId, makePrimary, assertion }),
      });
      const verJson = await verRes.json();
      if (!verRes.ok) {
        playSound("pinError");
        setError(
          verJson.error ||
            "Face ID / Touch ID verification failed — try Touch ID fallback or Family PIN below."
        );
        return;
      }
      playSound("pinSuccess");
      router.push("/parent");
    } catch (err) {
      playSound("pinError");
      const msg =
        err instanceof Error
          ? err.message
          : "Face ID cancelled — try Touch ID fallback or enter Family PIN below";
      setError(
        mode === "face"
          ? `${msg} (If Face ID isn't available, try "Touch ID / Fallback" or enter PIN below.)`
          : msg
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function saveMainDeviceProfile(
    profileId: number | null,
    pin = ""
  ): Promise<boolean> {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/device-primary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId, pin }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setError(json.error || "Could not update main device account");
        return false;
      }
      playSound("pinSuccess");
      setPrimaryPinTarget(null);
      setPrimaryPinInput("");
      await refreshSession();
      return true;
    } catch {
      playSound("pinError");
      setError("Network error updating main device account");
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestSetMain(target: PublicProfile | null) {
    setError(null);
    const currentMain = data?.primaryProfile ?? null;
    const needsPin =
      target?.role === "PARENT" || currentMain?.role === "PARENT";
    if (needsPin) {
      setPrimaryPinTarget({ profile: target });
      setPrimaryPinInput("");
      return;
    }
    await saveMainDeviceProfile(target ? target.id : null, "");
  }

  async function handleJoinFamily(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/family/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ familyCode: joinCode }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setError(json.error || "Could not find family");
        return;
      }
      playSound("celebrate");
      await refreshSession();
    } catch {
      setError("Network error joining family");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLeaveFamily() {
    setError(null);
    playSound("logoutSwoosh");
    try {
      const res = await fetch("/api/family/leave", { method: "POST" });
      if (!res.ok) {
        setError("Could not switch family right now.");
        return;
      }
      clearClientCaches();
      setSelectedParent(null);
      setAddModalOpen(false);
      setSetupMode("JOIN");
      setJoinCode("");
      await refreshSession();
    } catch {
      setError("Network error leaving family");
    }
  }

  async function handleCopyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      playSound("copy");
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  }

  async function handleVerifyFamilyPinForAdd(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setAddError(null);
    try {
      const res = await fetch("/api/family-pin/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ familyPin: addGatePin }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setAddError(json.error || "Incorrect Family PIN");
        return;
      }
      playSound("pinSuccess");
      setAddPinVerified(true);
      setAddRole("KID");
      setAddAvatar("🦊");
      setAddName("");
    } catch {
      setAddError("Network error verifying PIN");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateProfileFromLauncher(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setAddError(null);
    try {
      const cleanIcon =
        addAvatar.trim() || (addRole === "PARENT" ? "👑" : "🦊");
      const res = await fetch("/api/profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          familyPin: addGatePin,
          role: addRole,
          name: addName,
          avatar_emoji: cleanIcon,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setAddError(json.error || "Could not add profile");
        return;
      }
      playSound("celebrate");
      setAddModalOpen(false);
      setAddGatePin("");
      setAddPinVerified(false);
      setAddName("");
      await refreshSession();
    } catch {
      setAddError("Network error adding profile");
    } finally {
      setSubmitting(false);
    }
  }

  function validateStep(current: 1 | 2): boolean {
    setError(null);
    const numCredits = Number(rateCredits);
    const numMoney = Number(rateMajorMoney);
    if (current === 1) {
      if (!householdName.trim()) {
        setError("Please enter a family or household name.");
        return false;
      }
      if (!/^\d{4}$/.test(familyPin)) {
        setError("Please set a 4-digit unified Family PIN.");
        return false;
      }
      if (!Number.isInteger(numCredits) || numCredits <= 0 || numMoney <= 0) {
        setError("Please enter valid positive numbers for the exchange rate.");
        return false;
      }
      return true;
    }
    if (current === 2) {
      if (parents.length === 0) {
        setError("Add at least one parent profile.");
        return false;
      }
      for (const p of parents) {
        if (!p.name.trim()) {
          setError("Every parent needs a name.");
          return false;
        }
      }
      return true;
    }
    return true;
  }

  async function handleSetupSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    for (const k of kids) {
      if (!k.name.trim()) {
        setError("Every kid needs a name.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const currency =
        CURRENCIES.find((c) => c.code === currencyCode) || CURRENCIES[0];
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          householdName,
          householdIcon: householdIcon.trim() || "🏆",
          familyPin,
          currencyCode: currency.code,
          currencySymbol: currency.symbol,
          rateCredits: Number(rateCredits),
          rateMoneyMinor: Math.round(Number(rateMajorMoney) * 100),
          timezone,
          seedStarter,
          parents: parents.map((p) => ({
            name: p.name.trim(),
            avatar_emoji: p.avatar_emoji.trim() || "👑",
          })),
          kids: kids.map((k) => ({
            name: k.name.trim(),
            avatar_emoji: k.avatar_emoji.trim() || "🦊",
            color_theme: k.color_theme,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setError(json.error || "Setup failed");
        return;
      }
      playSound("celebrate");
      router.push("/parent");
    } catch {
      setError("Failed to create household");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="text-5xl animate-bounce">🏆</div>
          <p className="text-slate-300 font-semibold text-sm tracking-wide">
            Loading ChoreQuest...
          </p>
        </div>
      </div>
    );
  }

  if (!data?.initialized) {
    const selectedCurr =
      CURRENCIES.find((c) => c.code === currencyCode) || CURRENCIES[0];
    const numCredits = Math.max(1, Number(rateCredits) || 100);
    const numMajor = Math.max(0.5, Number(rateMajorMoney) || 50);

    return (
      <div
        className={`min-h-screen flex items-center justify-center pt-[max(1rem,env(safe-area-inset-top))] ${
          isPhone ? "pb-6 px-3" : "py-6 sm:py-12 px-4"
        }`}
      >
        <div className="w-full max-w-2xl bg-slate-900/80 backdrop-blur-xl rounded-3xl shadow-2xl shadow-black/50 border border-white/10 overflow-hidden animate-fade-slide-up">
          <div className="bg-gradient-to-r from-indigo-950/90 via-slate-900 to-slate-900 px-4 sm:px-8 py-5 sm:py-6 border-b border-white/10 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-2xl shrink-0">
                  {householdIcon.trim() || "🏆"}
                </div>
                <div className="min-w-0">
                  <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-white">
                    Welcome to ChoreQuest
                  </h1>
                  <p className="text-indigo-200/85 text-xs sm:text-sm">
                    {setupMode === "CREATE"
                      ? `Step ${step} of 3 — ${
                          step === 1
                            ? "Family Identity, PIN & Rate"
                            : step === 2
                              ? "Parent Accounts"
                              : "Kid Profiles & Starter Quests"
                        }`
                      : "Enter your Family Code to link this device"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <SoundToggle compact />
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-white/10 px-2.5 py-1 rounded-full text-indigo-200 border border-white/10">
                  {isPhone ? (
                    <>
                      <Smartphone className="w-3 h-3 text-amber-300" />
                      Mobile
                    </>
                  ) : (
                    <>
                      <Laptop className="w-3 h-3 text-amber-300" />
                      Laptop
                    </>
                  )}
                </span>
                {setupMode === "CREATE" && (
                  <span className="text-xs font-mono bg-white/10 px-2.5 py-1 rounded-full text-amber-200 border border-white/10">
                    {Math.round((step / 3) * 100)}%
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-950/80 border border-white/10">
              <button
                type="button"
                onClick={() => {
                  playSound("tap");
                  setSetupMode("CREATE");
                  setError(null);
                }}
                className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-bold transition flex items-center justify-center gap-1.5 ${
                  setupMode === "CREATE"
                    ? "bg-indigo-500 text-white shadow-sm"
                    : "text-slate-300 hover:bg-white/5"
                }`}
              >
                <Sparkles className="w-4 h-4" />
                Create New Family
              </button>
              <button
                type="button"
                onClick={() => {
                  setSetupMode("JOIN");
                  setError(null);
                }}
                className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-bold transition flex items-center justify-center gap-1.5 ${
                  setupMode === "JOIN"
                    ? "bg-indigo-500 text-white shadow-sm"
                    : "text-slate-300 hover:bg-white/5"
                }`}
              >
                <LogIn className="w-4 h-4" />
                Use Existing Family
              </button>
            </div>

            {setupMode === "CREATE" && (
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      idx <= step ? "bg-amber-400" : "bg-white/10"
                    }`}
                  />
                ))}
              </div>
            )}
          </div>

          {setupMode === "JOIN" ? (
            <form onSubmit={handleJoinFamily} className="p-6 sm:p-8 space-y-5 animate-fade-slide-up">
              {error && (
                <div className="rounded-2xl bg-rose-500/15 border border-rose-500/30 px-4 py-3 text-sm text-rose-200 font-medium">
                  {error}
                </div>
              )}

              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  Family Code
                </label>
                <input
                  type="text"
                  required
                  autoFocus={!isPhone}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="e.g. CQ-7K4M-9P2X"
                  className="w-full rounded-2xl bg-slate-950 border border-white/15 px-4 py-3.5 text-lg font-mono font-bold tracking-wider uppercase text-center text-amber-300 placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
                <p className="text-xs text-slate-400">
                  Find your Family Code at the top of the <strong className="text-slate-200">Switch Accounts</strong> screen on an existing device.
                </p>
              </div>

              <button
                type="submit"
                disabled={submitting || !joinCode.trim()}
                className="w-full py-3.5 px-6 rounded-2xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white font-semibold shadow-lg shadow-indigo-500/25 transition flex items-center justify-center gap-2"
              >
                <LogIn className="w-5 h-5" />
                {submitting ? "Connecting..." : "Log In to Existing Family"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSetupSubmit} className="p-6 sm:p-8 space-y-6">
              {error && (
                <div className="rounded-2xl bg-rose-500/15 border border-rose-500/30 px-4 py-3 text-sm text-rose-200 font-medium animate-fade-slide-up">
                  {error}
                </div>
              )}

              {/* Step 1 */}
              {step === 1 && (
                <div className="space-y-5 animate-fade-slide-up">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-indigo-400" />
                        Family Name
                      </label>
                      <input
                        type="text"
                        required
                        value={householdName}
                        onChange={(e) => setHouseholdName(e.target.value)}
                        className="w-full rounded-2xl bg-slate-950 border border-white/15 px-4 py-3 text-sm font-medium text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                        placeholder="e.g. Sharma Family"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                        <KeyRound className="w-4 h-4 text-amber-400" />
                        Unified 4-Digit Family PIN
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        required
                        value={familyPin}
                        onChange={(e) =>
                          updatePinDigits(e.target.value, familyPin, setFamilyPin)
                        }
                        className="w-full rounded-2xl bg-slate-950 border border-white/15 px-4 py-3 text-sm font-mono tracking-[0.4em] text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                        placeholder="1234"
                      />
                    </div>
                  </div>

                  <CustomIconPicker
                    label="Family Icon (pick or type any custom emoji)"
                    value={householdIcon}
                    onChange={setHouseholdIcon}
                    presets={FAMILY_ICONS}
                  />

                  <div className="space-y-3">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <Coins className="w-4 h-4 text-amber-400" />
                      Credits to Real Money Rate
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <span className="block text-xs text-slate-400 mb-1">
                          Currency
                        </span>
                        <select
                          value={currencyCode}
                          onChange={(e) => setCurrencyCode(e.target.value)}
                          className="w-full rounded-2xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm font-medium text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                        >
                          {CURRENCIES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <span className="block text-xs text-slate-400 mb-1">
                          Credits
                        </span>
                        <input
                          type="number"
                          min={1}
                          required
                          value={rateCredits}
                          onChange={(e) => setRateCredits(e.target.value)}
                          className="w-full rounded-2xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm font-semibold text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <span className="block text-xs text-slate-400 mb-1">
                          Equals ({selectedCurr.symbol})
                        </span>
                        <input
                          type="number"
                          min={1}
                          step="0.5"
                          required
                          value={rateMajorMoney}
                          onChange={(e) => setRateMajorMoney(e.target.value)}
                          className="w-full rounded-2xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm font-semibold text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="rounded-2xl bg-amber-500/10 border border-amber-400/25 px-4 py-3 text-xs text-amber-200">
                      <strong>Exchange Preview:</strong> {numCredits} Credits ={" "}
                      <strong>
                        {selectedCurr.symbol}
                        {numMajor}
                      </strong>{" "}
                      • Timezone:{" "}
                      <span className="font-mono">{timezone}</span>.
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        if (validateStep(1)) {
                          playSound("tap");
                          setStep(2);
                        } else {
                          playSound("pinError");
                        }
                      }}
                      className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-semibold shadow-md shadow-indigo-500/20 transition flex items-center justify-center gap-2"
                    >
                      Next: Add Parents <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Step 2: Multiple Parents */}
              {step === 2 && (
                <div className="space-y-4 animate-fade-slide-up">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-white">
                        Parent Profiles
                      </h2>
                      <p className="text-xs text-slate-400">
                        Add parents with any custom icon. All parents share the unified Family PIN.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playSound("tap");
                        setParents([
                          ...parents,
                          {
                            name: parents.length === 1 ? "Dad" : "",
                            avatar_emoji:
                              PARENT_AVATARS[
                                (parents.length + 1) % PARENT_AVATARS.length
                              ],
                          },
                        ]);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/30 text-indigo-200 text-xs font-bold transition"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Parent
                    </button>
                  </div>

                  <div className="space-y-3">
                    {parents.map((p, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-2xl border border-white/10 bg-slate-950/60 space-y-3"
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="text"
                            required
                            placeholder={`Parent ${idx + 1} name`}
                            value={p.name}
                            onChange={(e) => {
                              const copy = [...parents];
                              copy[idx].name = e.target.value;
                              setParents(copy);
                            }}
                            className="flex-1 rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2.5 text-sm font-medium text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                          />
                          {parents.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                playSound("modalClose");
                                setParents(parents.filter((_, i) => i !== idx));
                              }}
                              className="p-2 text-slate-400 hover:text-rose-400 transition"
                              aria-label="Remove parent"
                              title="Remove parent"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                        <CustomIconPicker
                          value={p.avatar_emoji}
                          onChange={(ic) => {
                            const copy = [...parents];
                            copy[idx].avatar_emoji = ic;
                            setParents(copy);
                          }}
                          presets={PARENT_AVATARS}
                        />
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 flex flex-col-reverse sm:flex-row justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        playSound("tap");
                        setError(null);
                        setStep(1);
                      }}
                      className="px-5 py-3 rounded-2xl border border-white/15 hover:bg-white/5 text-slate-200 text-sm font-semibold flex items-center justify-center gap-2"
                    >
                      <ArrowLeft className="w-4 h-4" /> Back
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (validateStep(2)) {
                          playSound("tap");
                          setStep(3);
                        } else {
                          playSound("pinError");
                        }
                      }}
                      className="px-6 py-3 rounded-2xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-semibold shadow-md shadow-indigo-500/20 flex items-center justify-center gap-2"
                    >
                      Next: Add Kids <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Step 3: Kids */}
              {step === 3 && (
                <div className="space-y-5 animate-fade-slide-up">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-white flex items-center gap-1.5">
                        <Users className="w-4 h-4 text-emerald-400" />
                        Kid Profiles
                      </h2>
                      <p className="text-xs text-slate-400">
                        Kids choose any custom icon and enter Quest Mode directly (no PIN needed).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playSound("tap");
                        setKids([
                          ...kids,
                          {
                            name: "",
                            avatar_emoji:
                              KID_AVATARS[kids.length % KID_AVATARS.length],
                            color_theme:
                              KID_THEMES[kids.length % KID_THEMES.length].id,
                          },
                        ]);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 text-xs font-bold transition"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Kid
                    </button>
                  </div>

                  <div className="space-y-3">
                    {kids.map((kid, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-2xl border border-white/10 bg-slate-950/60 space-y-3"
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="text"
                            required
                            placeholder={`Kid ${idx + 1} name`}
                            value={kid.name}
                            onChange={(e) => {
                              const copy = [...kids];
                              copy[idx].name = e.target.value;
                              setKids(copy);
                            }}
                            className="flex-1 rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2.5 text-sm font-medium text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                          />
                          {kids.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setKids(kids.filter((_, i) => i !== idx))
                              }
                              className="p-2 text-slate-400 hover:text-rose-400 transition"
                              aria-label="Remove kid"
                              title="Remove kid"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                        <CustomIconPicker
                          value={kid.avatar_emoji}
                          onChange={(ic) => {
                            const copy = [...kids];
                            copy[idx].avatar_emoji = ic;
                            setKids(copy);
                          }}
                          presets={KID_AVATARS}
                        />
                      </div>
                    ))}
                  </div>

                  <label className="flex items-start gap-3 p-4 rounded-2xl border border-indigo-400/20 bg-indigo-500/10 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={seedStarter}
                      onChange={(e) => setSeedStarter(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded text-indigo-500"
                    />
                    <div className="text-sm">
                      <span className="font-semibold text-white flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 text-amber-400" />
                        Add starter habits, chores & rewards
                      </span>
                      <p className="text-xs text-slate-300 mt-0.5">
                        Includes Brush Teeth (2x/day), Daily Bath, Classes on Time, Fill Bottles (3x/day), Water Plants, Hang Clothes, plus sample rewards & Cash Out.
                      </p>
                    </div>
                  </label>

                  <div className="pt-2 flex flex-col-reverse sm:flex-row justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setStep(2);
                      }}
                      className="px-5 py-3 rounded-2xl border border-white/15 hover:bg-white/5 text-slate-200 text-sm font-semibold flex items-center justify-center gap-2"
                    >
                      <ArrowLeft className="w-4 h-4" /> Back
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex-1 py-3.5 px-6 rounded-2xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white font-semibold shadow-lg shadow-indigo-500/25 transition flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 className="w-5 h-5" />
                      {submitting ? "Creating Household..." : "Launch ChoreQuest"}
                    </button>
                  </div>
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    );
  }

  const household = data.household!;
  const primaryProfile = data.primaryProfile;
  const kidProfiles = data.profiles.filter((p) => p.role === "KID");
  const parentProfiles = data.profiles.filter((p) => p.role === "PARENT");

  // If this device's Main Account is a Parent and user opened normally,
  // go straight to that Parent's Family PIN unlock screen before signing in.
  if (primaryProfile?.role === "PARENT" && !showAllProfiles) {
    return (
      <div
        className={`min-h-screen flex flex-col items-center justify-center pt-[max(1rem,env(safe-area-inset-top))] ${
          isPhone ? "px-4 pb-6" : "px-4 py-10"
        }`}
      >
        <div className="w-full max-w-sm rounded-3xl bg-slate-900/85 backdrop-blur-xl border border-amber-400/25 shadow-2xl shadow-black/60 p-6 space-y-5 animate-fade-slide-up text-center">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/30 text-[11px] font-bold text-amber-200">
              <Star className="w-3 h-3 text-amber-300 fill-amber-300" />
              Main Account on This Device
            </div>
            <SoundToggle compact />
          </div>

          <div className="space-y-2">
            <div className="w-20 h-20 mx-auto rounded-3xl bg-slate-950 border border-white/10 flex items-center justify-center text-5xl shadow-inner">
              {primaryProfile.avatar_emoji}
            </div>
            <h1 className="text-xl font-extrabold text-white">
              Unlock {primaryProfile.name}
            </h1>
            <p className="text-xs text-slate-400">
              {household.icon} {household.name} • Enter your 4-digit Family PIN
            </p>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-200 font-medium animate-shake">
              {error}
            </div>
          )}

          {biometricSetupHint && (
            <div className="rounded-xl bg-amber-400/15 border border-amber-400/35 px-3 py-2 text-xs text-amber-200 font-medium text-left">
              {biometricSetupHint}
            </div>
          )}

          {passkeySupported && (
            <BiometricUnlockButtons
              profile={primaryProfile}
              biometricLabels={biometricLabels}
              submitting={submitting}
              onUnlockBiometric={(mode) =>
                void loginWithPasskey(primaryProfile.id, false, mode)
              }
              onTapSetupBeforePin={() => {
                playSound("tap");
                setEnrollBiometricMode("face");
                setBiometricSetupHint(
                  `First-time setup: enter your 4-digit Family PIN once below and ${biometricLabels.primary} will activate automatically!`
                );
                mainPinRef.current?.focus();
              }}
            />
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loginProfile(
                primaryProfile.id,
                pinInput,
                false,
                enrollBiometricMode
              );
            }}
            className="space-y-4"
          >
            <input
              ref={mainPinRef}
              type="password"
              inputMode="numeric"
              autoFocus={!isPhone}
              maxLength={4}
              pattern="\d{4}"
              required
              aria-label="Family PIN to unlock main account"
              value={pinInput}
              onChange={(e) => {
                const next = updatePinDigits(e.target.value, pinInput, setPinInput);
                if (next.length === 4 && !submitting) {
                  void loginProfile(
                    primaryProfile.id,
                    next,
                    false,
                    enrollBiometricMode
                  );
                }
              }}
              placeholder="••••"
              className="w-full text-center text-2xl font-mono tracking-[0.75em] rounded-2xl bg-slate-950 border border-white/15 text-white placeholder:text-slate-500 py-3 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
            {passkeySupported && (
              <BiometricEnrollToggle
                mode={enrollBiometricMode}
                hasPasskey={Boolean(primaryProfile.has_passkey)}
                onChange={setEnrollBiometricMode}
              />
            )}
            <button
              type="submit"
              disabled={submitting || pinInput.length !== 4}
              className="w-full py-3 rounded-2xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition"
            >
              {submitting ? "Unlocking..." : "Sign In"}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              playSound("tap");
              setShowAllProfiles(true);
              setError(null);
              setPinInput("");
            }}
            className="text-xs font-semibold text-slate-400 hover:text-amber-300 transition underline underline-offset-4"
          >
            Not {primaryProfile.name}? Switch Profile
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen flex flex-col items-center justify-center pt-[max(1rem,env(safe-area-inset-top))] ${
        isPhone ? "px-3.5 pb-8" : "px-4 py-10"
      }`}
    >
      <div
        className={`max-w-4xl w-full animate-fade-slide-up ${
          isPhone ? "space-y-5" : "space-y-8"
        }`}
      >
        <div className="text-center space-y-3">
          <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-900/80 border border-white/10 shadow-xs text-xs font-semibold text-slate-300 backdrop-blur-md">
            <span>{household.icon || "🏆"} ChoreQuest</span>
            <span className="text-slate-600">•</span>
            <span className="text-amber-300">
              {household.rate_credits} Credits ={" "}
              {formatMoney(household.rate_money_minor, household.currency_symbol)}
            </span>
            <span className="text-slate-600">•</span>
            <span className="inline-flex items-center gap-1 text-indigo-200">
              {isPhone ? (
                <>
                  <Smartphone className="w-3 h-3 text-amber-300" /> Phone View
                </>
              ) : (
                <>
                  <Laptop className="w-3 h-3 text-amber-300" /> Laptop View
                </>
              )}
            </span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight flex items-center justify-center gap-2.5 sm:gap-3">
            <span>{household.icon || "🏆"}</span>
            <span>{household.name}</span>
          </h1>

          {/* Visible Family Code Pill */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <div className="inline-flex flex-wrap items-center justify-center gap-2 bg-slate-900/85 border border-amber-400/30 rounded-2xl px-3.5 sm:px-4 py-2 shadow-lg backdrop-blur-md max-w-full">
              <span className="text-xs font-semibold text-slate-300">
                Family Code:
              </span>
              <span className="font-mono font-extrabold text-sm tracking-wider text-amber-300 select-all">
                {household.family_code}
              </span>
              <button
                type="button"
                onClick={() => handleCopyCode(household.family_code)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 text-amber-200 text-[11px] font-bold transition"
                title="Copy Family Code for a new device"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3 h-3" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" /> Copy
                  </>
                )}
              </button>
            </div>
            <button
              type="button"
              onClick={handleLeaveFamily}
              className="min-h-[40px] px-3.5 py-2 rounded-2xl border border-white/15 bg-slate-900/75 hover:bg-slate-800 text-xs font-semibold text-slate-200 transition"
              title="Switch to or create a different family on this device"
            >
              Switch Family
            </button>
            <SoundToggle compact />
          </div>
          <p className="text-slate-400 text-xs sm:text-sm px-2">
            Use the Family Code above to log into this family on a new device.
          </p>

          {/* Main Device Account Status Banner */}
          <div className="max-w-xl mx-auto rounded-2xl bg-slate-900/75 border border-white/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            {primaryProfile ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-amber-200 font-semibold">
                  <Star className="w-3.5 h-3.5 text-amber-300 fill-amber-300 shrink-0" />
                  <span>
                    Main on this device:{" "}
                    <strong className="text-white">
                      {primaryProfile.avatar_emoji} {primaryProfile.name}
                    </strong>{" "}
                    ({primaryProfile.role === "PARENT" ? "asks PIN on open" : "auto sign-in"})
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => handleRequestSetMain(null)}
                  className="px-2.5 py-1 rounded-lg border border-white/15 hover:bg-white/10 text-[11px] font-semibold text-slate-300 transition"
                >
                  Clear Main
                </button>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-slate-300 mx-auto">
                <Star className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>
                  Tap <strong className="text-amber-200">Make Main</strong> on a profile below so this device opens straight into that account.
                </span>
              </span>
            )}
          </div>
        </div>

        {error && !selectedParent && (
          <div className="max-w-md mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/30 px-4 py-3 text-sm text-rose-200 text-center font-medium">
            {error}
          </div>
        )}

        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Kids
            </h2>
            <button
              type="button"
              onClick={() => {
                setAddModalOpen(true);
                setAddGatePin("");
                setAddPinVerified(false);
                setAddError(null);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900/80 hover:bg-indigo-500/20 border border-white/15 hover:border-indigo-400/40 text-xs font-bold text-indigo-300 shadow-sm transition"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {isPhone ? "Add Profile (PIN)" : "Add New Profile (Family PIN)"}
            </button>
          </div>

          <div
            className={
              isPhone
                ? "grid grid-cols-2 gap-3"
                : "grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 gap-4"
            }
          >
            {kidProfiles.map((kid, idx) => {
              const isMain = primaryProfile?.id === kid.id;
              return (
                <div
                  key={kid.id}
                  style={{ "--stagger": idx } as React.CSSProperties}
                  className={`group animate-card-enter bg-slate-900/75 hover:bg-slate-800/90 backdrop-blur-md rounded-3xl border shadow-lg hover:shadow-indigo-500/10 hover:-translate-y-0.5 transition-all duration-200 flex flex-col ${
                    isMain
                      ? "border-amber-400/60 ring-1 ring-amber-400/30"
                      : "border-white/10 hover:border-indigo-400/60"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectProfile(kid)}
                    className={`w-full flex-1 text-center flex flex-col items-center ui-press ${
                      isPhone ? "p-4 pb-2.5 gap-2.5" : "p-6 pb-3 gap-3"
                    }`}
                  >
                    <div
                      className={`${
                        isPhone ? "w-14 h-14 text-3xl" : "w-20 h-20 text-5xl"
                      } rounded-2xl bg-gradient-to-br from-indigo-500/20 via-slate-800 to-amber-500/20 border border-white/10 flex items-center justify-center group-hover:scale-105 transition-transform`}
                    >
                      {kid.avatar_emoji}
                    </div>
                    <div className="min-w-0 max-w-full">
                      <div className="text-base sm:text-lg font-bold text-white truncate">
                        {kid.name}
                      </div>
                      <span className="inline-block mt-1 text-[11px] sm:text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/25">
                        Kid Mode
                      </span>
                    </div>
                  </button>
                  <div className="px-3 pb-3 pt-1 flex justify-center">
                    {isMain ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-400/35 text-[11px] font-bold text-amber-200">
                        <Star className="w-3 h-3 text-amber-300 fill-amber-300" />
                        Main on Device
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRequestSetMain(kid)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/5 hover:bg-amber-400/15 border border-white/10 hover:border-amber-400/35 text-[11px] font-semibold text-slate-300 hover:text-amber-200 transition"
                      >
                        <Star className="w-3 h-3" />
                        Make Main
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3 px-1">
              Parents (Family PIN)
            </h2>
            <div
              className={
                isPhone
                  ? "grid grid-cols-2 gap-3"
                  : "grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 gap-4"
              }
            >
              {parentProfiles.map((parent, idx) => {
                const isMain = primaryProfile?.id === parent.id;
                return (
                  <div
                    key={parent.id}
                    style={{ "--stagger": idx + kidProfiles.length } as React.CSSProperties}
                    className={`group animate-card-enter bg-slate-950/90 hover:bg-slate-900 backdrop-blur-md rounded-3xl border shadow-xl hover:-translate-y-0.5 transition-all duration-200 flex flex-col text-white ${
                      isMain
                        ? "border-amber-400/65 ring-1 ring-amber-400/35"
                        : "border-amber-400/20 hover:border-amber-400/60"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectProfile(parent)}
                      className={`w-full flex-1 text-center flex flex-col items-center ui-press ${
                        isPhone ? "p-4 pb-2.5 gap-2.5" : "p-6 pb-3 gap-3"
                      }`}
                    >
                      <div
                        className={`${
                          isPhone ? "w-14 h-14 text-3xl" : "w-20 h-20 text-4xl"
                        } rounded-2xl bg-slate-900 border border-white/10 flex items-center justify-center group-hover:scale-105 transition-transform`}
                      >
                        {parent.avatar_emoji}
                      </div>
                      <div className="min-w-0 max-w-full">
                        <div className="text-base sm:text-lg font-bold flex items-center justify-center gap-1.5">
                          <span className="truncate">{parent.name}</span>
                          <Lock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400 shrink-0" />
                        </div>
                        <span className="inline-block mt-1 text-[11px] sm:text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/25">
                          Parent Command
                        </span>
                      </div>
                    </button>
                    <div className="px-3 pb-3 pt-1 flex justify-center">
                      {isMain ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-400/35 text-[11px] font-bold text-amber-200">
                          <Star className="w-3 h-3 text-amber-300 fill-amber-300" />
                          Main on Device
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleRequestSetMain(parent)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/5 hover:bg-amber-400/15 border border-white/10 hover:border-amber-400/35 text-[11px] font-semibold text-slate-300 hover:text-amber-200 transition"
                        >
                          <Star className="w-3 h-3" />
                          Make Main
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {data.currentProfile && (
          <div className="text-center">
            <button
              onClick={() =>
                router.push(
                  data.currentProfile?.role === "PARENT" ? "/parent" : "/kid"
                )
              }
              className="text-sm font-semibold text-amber-300 hover:text-amber-200 underline underline-offset-4"
            >
              Continue as {data.currentProfile.name} →
            </button>
          </div>
        )}
      </div>

      {/* Unified Family PIN Modal */}
      <Modal
        open={Boolean(selectedParent)}
        onClose={() => {
          clearClientCaches();
      setSelectedParent(null);
          setError(null);
        }}
        maxWidthClass="max-w-sm"
        title={
          selectedParent ? (
            <span>
              {selectedParent.avatar_emoji} Enter Family PIN
            </span>
          ) : (
            "Enter Family PIN"
          )
        }
      >
        {selectedParent && (
          <div className="space-y-4">
            <p className="text-xs text-slate-400">
              Sign in as <strong className="text-slate-200">{selectedParent.name}</strong> using the unified 4-digit Family PIN.
            </p>
            {error && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-200 text-center font-medium animate-shake">
                {error}
              </div>
            )}
            {biometricSetupHint && (
              <div className="rounded-xl bg-amber-400/15 border border-amber-400/35 px-3 py-2 text-xs text-amber-200 font-medium">
                {biometricSetupHint}
              </div>
            )}
            {passkeySupported && (
              <BiometricUnlockButtons
                profile={selectedParent}
                biometricLabels={biometricLabels}
                submitting={submitting}
                onUnlockBiometric={(mode) =>
                  void loginWithPasskey(
                    selectedParent.id,
                    makePrimaryOnLogin,
                    mode
                  )
                }
                onTapSetupBeforePin={() => {
                  playSound("tap");
                  setEnrollBiometricMode("face");
                  setBiometricSetupHint(
                    `First-time setup: enter your 4-digit Family PIN once below and ${biometricLabels.primary} will activate automatically!`
                  );
                  modalPinRef.current?.focus();
                }}
              />
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loginProfile(
                  selectedParent.id,
                  pinInput,
                  makePrimaryOnLogin,
                  enrollBiometricMode
                );
              }}
              className="space-y-4"
            >
              <input
                ref={modalPinRef}
                type="password"
                inputMode="numeric"
                autoFocus={!isPhone}
                maxLength={4}
                pattern="\d{4}"
                required
                value={pinInput}
                onChange={(e) =>
                  updatePinDigits(e.target.value, pinInput, setPinInput)
                }
                placeholder="••••"
                className="w-full text-center text-2xl font-mono tracking-[0.75em] rounded-2xl bg-slate-950 border border-white/15 text-white placeholder:text-slate-500 py-3 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
              {passkeySupported && (
                <BiometricEnrollToggle
                  mode={enrollBiometricMode}
                  hasPasskey={Boolean(selectedParent.has_passkey)}
                  onChange={setEnrollBiometricMode}
                />
              )}
              {primaryProfile?.id !== selectedParent.id && (
                <label className="flex items-center gap-2.5 text-xs text-slate-300 bg-slate-950/70 border border-white/10 rounded-xl px-3 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={makePrimaryOnLogin}
                    onChange={(e) => setMakePrimaryOnLogin(e.target.checked)}
                    className="rounded border-white/20 bg-slate-900 text-amber-400 focus:ring-amber-400"
                  />
                  <span>
                    Make <strong className="text-amber-200">{selectedParent.name}</strong> the main account on this device
                  </span>
                </label>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    clearClientCaches();
      setSelectedParent(null);
                    setError(null);
                  }}
                  className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300 hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || pinInput.length !== 4}
                  className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-sm font-semibold text-white"
                >
                  {submitting ? "Checking..." : "Unlock"}
                </button>
              </div>
            </form>
          </div>
        )}
      </Modal>

      {/* Main Device Account PIN Authorization Modal */}
      <Modal
        open={Boolean(primaryPinTarget)}
        onClose={() => {
          setPrimaryPinTarget(null);
          setPrimaryPinInput("");
          setError(null);
        }}
        maxWidthClass="max-w-sm"
        title={
          <span>
            <Star className="w-4 h-4 text-amber-300 inline mr-1.5" />
            Authorize Main Device Account
          </span>
        }
      >
        {primaryPinTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await saveMainDeviceProfile(
                primaryPinTarget.profile ? primaryPinTarget.profile.id : null,
                primaryPinInput
              );
            }}
            className="space-y-4"
          >
            <p className="text-xs text-slate-300 leading-relaxed">
              {primaryPinTarget.profile ? (
                <>
                  Enter the 4-digit <strong className="text-white">Family PIN</strong> to set{" "}
                  <strong className="text-amber-200">
                    {primaryPinTarget.profile.avatar_emoji}{" "}
                    {primaryPinTarget.profile.name}
                  </strong>{" "}
                  as this device&apos;s main account.
                </>
              ) : (
                <>
                  Enter the 4-digit <strong className="text-white">Family PIN</strong> to clear the Parent main account lock on this device.
                </>
              )}
            </p>
            {error && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-200 text-center font-medium animate-shake">
                {error}
              </div>
            )}
            <input
              type="password"
              inputMode="numeric"
              autoFocus={!isPhone}
              maxLength={4}
              pattern="\d{4}"
              required
              value={primaryPinInput}
              onChange={(e) =>
                updatePinDigits(
                  e.target.value,
                  primaryPinInput,
                  setPrimaryPinInput
                )
              }
              placeholder="••••"
              className="w-full text-center text-2xl font-mono tracking-[0.75em] rounded-2xl bg-slate-950 border border-white/15 text-white placeholder:text-slate-500 py-3 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setPrimaryPinTarget(null);
                  setPrimaryPinInput("");
                  setError(null);
                }}
                className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || primaryPinInput.length !== 4}
                className="flex-1 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-sm font-extrabold text-slate-950"
              >
                {submitting ? "Saving..." : "Confirm"}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Add New Profile Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title={
          <>
            <UserPlus className="w-5 h-5 text-indigo-400" />
            Add New Profile
          </>
        }
      >
        {addError && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-200 font-medium">
            {addError}
          </div>
        )}

        {!addPinVerified ? (
          <form onSubmit={handleVerifyFamilyPinForAdd} className="space-y-4">
            <p className="text-xs text-slate-400">
              Enter your 4-digit <strong className="text-slate-200">Family PIN</strong> first to add a new Kid or Parent profile.
            </p>
            <input
              type="password"
              inputMode="numeric"
              autoFocus={!isPhone}
              maxLength={4}
              pattern="\d{4}"
              required
              value={addGatePin}
              onChange={(e) =>
                updatePinDigits(e.target.value, addGatePin, setAddGatePin)
              }
              placeholder="••••"
              className="w-full text-center text-2xl font-mono tracking-[0.75em] rounded-2xl bg-slate-950 border border-white/15 text-white placeholder:text-slate-500 py-3 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || addGatePin.length !== 4}
                className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-sm font-bold text-white"
              >
                {submitting ? "Verifying..." : "Verify PIN"}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleCreateProfileFromLauncher} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Profile Type
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAddRole("KID");
                    setAddAvatar("🦊");
                  }}
                  className={`py-2 rounded-xl border text-xs font-bold transition ${
                    addRole === "KID"
                      ? "bg-emerald-500 border-emerald-400 text-slate-950"
                      : "bg-slate-950 border-white/15 text-slate-300"
                  }`}
                >
                  🧒 Kid (No PIN)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddRole("PARENT");
                    setAddAvatar("👨");
                  }}
                  className={`py-2 rounded-xl border text-xs font-bold transition ${
                    addRole === "PARENT"
                      ? "bg-amber-400 border-amber-300 text-slate-950"
                      : "bg-slate-950 border-white/15 text-slate-300"
                  }`}
                >
                  👑 Parent (Family PIN)
                </button>
              </div>
            </div>

            <input
              type="text"
              required
              autoFocus={!isPhone}
              placeholder={addRole === "PARENT" ? "Parent name" : "Kid name"}
              value={addName}
              onChange={(e) => setAddName(e.target.value)}
              className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm font-medium text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />

            <CustomIconPicker
              label="Choose or type any custom icon"
              value={addAvatar}
              onChange={setAddAvatar}
              presets={addRole === "PARENT" ? PARENT_AVATARS : KID_AVATARS}
            />

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-sm font-bold text-white"
              >
                {submitting ? "Adding..." : "Create Profile"}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Main Device Account PIN Authorization Modal */}
      <Modal
        open={Boolean(primaryPinTarget)}
        onClose={() => {
          setPrimaryPinTarget(null);
          setPrimaryPinInput("");
          setError(null);
        }}
        maxWidthClass="max-w-sm"
        title={
          <span>
            <Star className="w-4 h-4 text-amber-300 inline mr-1.5" />
            Authorize Main Device Account
          </span>
        }
      >
        {primaryPinTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await saveMainDeviceProfile(
                primaryPinTarget.profile ? primaryPinTarget.profile.id : null,
                primaryPinInput
              );
            }}
            className="space-y-4"
          >
            <p className="text-xs text-slate-300 leading-relaxed">
              {primaryPinTarget.profile ? (
                <>
                  Enter the 4-digit <strong className="text-white">Family PIN</strong> to set{" "}
                  <strong className="text-amber-200">
                    {primaryPinTarget.profile.avatar_emoji}{" "}
                    {primaryPinTarget.profile.name}
                  </strong>{" "}
                  as this device&apos;s main account.
                </>
              ) : (
                <>
                  Enter the 4-digit <strong className="text-white">Family PIN</strong> to clear the Parent main account lock on this device.
                </>
              )}
            </p>
            {error && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-200 text-center font-medium animate-shake">
                {error}
              </div>
            )}
            <input
              type="password"
              inputMode="numeric"
              autoFocus={!isPhone}
              maxLength={4}
              pattern="\d{4}"
              required
              value={primaryPinInput}
              onChange={(e) =>
                updatePinDigits(
                  e.target.value,
                  primaryPinInput,
                  setPrimaryPinInput
                )
              }
              placeholder="••••"
              className="w-full text-center text-2xl font-mono tracking-[0.75em] rounded-2xl bg-slate-950 border border-white/15 text-white placeholder:text-slate-500 py-3 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setPrimaryPinTarget(null);
                  setPrimaryPinInput("");
                  setError(null);
                }}
                className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || primaryPinInput.length !== 4}
                className="flex-1 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-sm font-extrabold text-slate-950"
              >
                {submitting ? "Saving..." : "Confirm"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

function BiometricUnlockButtons({
  profile,
  biometricLabels,
  submitting,
  onUnlockBiometric,
  onTapSetupBeforePin,
}: {
  profile: PublicProfile;
  biometricLabels: {
    primary: string;
    unlockBtn: string;
    touchFallbackBtn: string;
  };
  submitting: boolean;
  onUnlockBiometric: (mode: BiometricMode) => void;
  onTapSetupBeforePin: () => void;
}) {
  if (!profile.has_passkey) {
    return (
      <button
        type="button"
        disabled={submitting}
        onClick={onTapSetupBeforePin}
        className="ui-press w-full py-2.5 rounded-2xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 disabled:opacity-50 text-amber-200 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition"
      >
        <Fingerprint className="w-4 h-4 text-amber-300" />
        Unlock with {biometricLabels.primary}
      </button>
    );
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={submitting}
        onClick={() => onUnlockBiometric("face")}
        className="ui-press w-full py-3 rounded-2xl bg-gradient-to-r from-amber-400 to-yellow-300 hover:from-amber-300 hover:to-yellow-200 disabled:opacity-50 text-slate-950 text-sm font-extrabold shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2"
      >
        <Fingerprint className="w-4 h-4" />
        {submitting ? "Verifying..." : biometricLabels.unlockBtn}
      </button>
      <button
        type="button"
        disabled={submitting}
        onClick={() => onUnlockBiometric("touch")}
        className="ui-press w-full py-2 rounded-xl bg-slate-950/75 hover:bg-slate-800 border border-white/15 disabled:opacity-50 text-slate-300 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
      >
        <Fingerprint className="w-3.5 h-3.5 text-indigo-300" />
        {biometricLabels.touchFallbackBtn}
      </button>
    </div>
  );
}

function BiometricEnrollToggle({
  mode,
  hasPasskey,
  onChange,
}: {
  mode: BiometricMode | "none";
  hasPasskey: boolean;
  onChange: (next: BiometricMode | "none") => void;
}) {
  return (
    <div className="rounded-xl bg-slate-950/70 border border-white/10 p-2.5 text-left space-y-2">
      <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
        <Fingerprint className="w-3.5 h-3.5 text-amber-300" />
        {hasPasskey
          ? "Add biometric on this device after PIN sign-in:"
          : "Turn on quick unlock after PIN sign-in:"}
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {(
          [
            { id: "face", label: "Face ID" },
            { id: "touch", label: "Touch ID" },
            { id: "none", label: "PIN Only" },
          ] as const
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition ${
              mode === opt.id
                ? "bg-amber-400/20 border-amber-400/60 text-amber-200"
                : "bg-slate-900/80 border-white/10 text-slate-400 hover:text-slate-200"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}
