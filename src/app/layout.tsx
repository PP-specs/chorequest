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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="min-h-full bg-[#060914] text-slate-100 font-sans selection:bg-amber-400/30 selection:text-amber-100">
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
