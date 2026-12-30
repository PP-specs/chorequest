"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Link2, Trash2 } from "lucide-react";
import { playSound } from "@/lib/sounds";

interface ConnectedAppToken {
  id: number;
  app_id: string;
  label: string;
  last_used_at: string | null;
  created_at: string;
}

interface ConnectedAppsCardProps {
  familyCode: string;
}

function formatWhen(raw: string | null): string {
  if (!raw) return "just linked";
  const dt = new Date(raw.includes("T") ? raw : raw.replace(" ", "T") + "Z");
  if (Number.isNaN(dt.getTime())) return "recently";
  const mins = Math.floor((Date.now() - dt.getTime()) / 60_000);
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export default function ConnectedAppsCard({ familyCode }: ConnectedAppsCardProps) {
  const [tokens, setTokens] = useState<ConnectedAppToken[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/ext/tokens", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { tokens: [] }))
      .then((json) => {
        if (!cancelled) {
          setTokens(Array.isArray(json.tokens) ? json.tokens : []);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(familyCode);
      playSound("tap");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  }

  async function handleRevoke(id: number) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/ext/tokens/${id}`, { method: "DELETE" });
      if (res.ok) {
        playSound("tap");
        setTokens((prev) => prev.filter((t) => t.id !== id));
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="bg-slate-900/75 backdrop-blur-md rounded-3xl border border-white/10 p-5 sm:p-6 space-y-3 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link2 className="w-5 h-5 text-indigo-300 shrink-0" />
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white leading-tight">
              Connected Apps (Shared Family Code)
            </h2>
            <p className="text-xs text-slate-400">
              Use the same Family Code to sign into <strong className="text-slate-200">Find</strong> and your other apps.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-xs font-bold text-amber-200 transition"
        >
          <span className="font-mono">{familyCode}</span>
          {copied ? (
            <Check className="w-3.5 h-3.5 text-emerald-300" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {loading ? (
        <div className="text-xs text-slate-400">Checking linked apps...</div>
      ) : tokens.length === 0 ? (
        <div className="rounded-2xl bg-slate-950/60 border border-white/10 px-3.5 py-2.5 text-xs text-slate-400">
          No external apps linked yet. Enter <span className="font-mono text-amber-300">{familyCode}</span> inside Find to link this family.
        </div>
      ) : (
        <ul className="space-y-2">
          {tokens.map((t) => (
            <li
              key={t.id}
              className="flex items-center justify-between gap-3 rounded-2xl bg-slate-950/65 border border-white/10 px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-indigo-200">
                    {t.app_id}
                  </span>
                  {t.label && (
                    <span className="text-xs font-semibold text-white truncate">
                      {t.label}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Last active: {formatWhen(t.last_used_at || t.created_at)}
                </div>
              </div>
              <button
                type="button"
                disabled={busyId === t.id}
                onClick={() => handleRevoke(t.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-xs font-bold text-rose-200 transition disabled:opacity-50 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
