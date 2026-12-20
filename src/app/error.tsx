"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("ChoreQuest error boundary caught:", error);
  }, [error]);

  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-slate-900/85 border border-rose-400/25 backdrop-blur-xl p-6 sm:p-7 text-center space-y-4 shadow-2xl shadow-black/50">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center">
          <AlertTriangle className="w-7 h-7 text-rose-300" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-extrabold text-white">
            Something bumped into a snag
          </h1>
          <p className="text-sm text-slate-300">
            Don&rsquo;t worry — your family&rsquo;s credits and streaks are safe. Try
            reloading this screen or head back home.
          </p>
        </div>
        {error?.digest && (
          <p className="text-[11px] font-mono text-slate-400 bg-slate-950/60 border border-white/10 rounded-xl px-3 py-1.5 inline-block">
            Ref: {error.digest}
          </p>
        )}
        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          <button
            type="button"
            onClick={reset}
            className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-bold transition"
          >
            <RotateCcw className="w-4 h-4" />
            Try Again
          </button>
          <Link
            href="/"
            className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-slate-100 text-sm font-bold transition"
          >
            <Home className="w-4 h-4" />
            Back Home
          </Link>
        </div>
      </div>
    </main>
  );
}
