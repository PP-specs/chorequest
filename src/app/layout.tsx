import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import OfflineBanner from "@/components/OfflineBanner";
import YellowParticleField from "@/components/YellowParticleField";
import { DeviceProvider } from "@/lib/device";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ChoreQuest — Family Habits, Chores & Rewards",
  description:
    "Gamify daily habits and household chores with gleaming credits, a 3D piggy bank & vault, and real-money cashouts.",
  appleWebApp: {
    capable: true,
    title: "ChoreQuest",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/icon-192.png",
    apple: "/icon-192.png",
  },
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#060914",
};

const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem('chorequest_active_theme')||'indigo';var p=localStorage.getItem('chorequest_active_particle')||'sync';var valid={indigo:1,gold:1,emerald:1,sunset:1,cyber:1,ocean:1,amethyst:1,crimson:1};if(!valid[t])t='indigo';document.documentElement.dataset.theme=t;document.documentElement.dataset.particle=p;}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="indigo"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full bg-[var(--theme-bg)] text-slate-100 font-sans selection:bg-indigo-400/30 selection:text-indigo-100">
        <DeviceProvider>
          <OfflineBanner />
          <YellowParticleField />
          <div className="relative z-10 min-h-screen pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
            {children}
          </div>
        </DeviceProvider>
      </body>
    </html>
  );
}
