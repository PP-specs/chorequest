import Link from "next/link";
import { Compass, Home } from "lucide-react";

export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-slate-900/85 border border-indigo-400/25 backdrop-blur-xl p-6 sm:p-7 text-center space-y-4 shadow-2xl shadow-black/50">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center">
          <Compass className="w-7 h-7 text-indigo-300" />
        </div>
        <div className="space-y-1.5">
          <div className="text-xs font-extrabold uppercase tracking-widest text-amber-300">
            404 · Lost Quest
          </div>
          <h1 className="text-2xl font-extrabold text-white">
            Page not found
          </h1>
          <p className="text-sm text-slate-300">
            That link doesn&rsquo;t exist in ChoreQuest. Let&rsquo;s get you back to
            your family dashboard!
          </p>
        </div>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-bold transition shadow-lg shadow-indigo-500/25"
          >
            <Home className="w-4 h-4" />
            Return Home
          </Link>
        </div>
      </div>
    </main>
  );
}
