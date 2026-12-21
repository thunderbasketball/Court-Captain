import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Suspense } from "react";
import { BRAND_SCRIPT } from "@/lib/brand-script";
import LoginToConfirm from "./LoginToConfirm";
import AddToHomeScreen from "./AddToHomeScreen";
import FollowReport from "./FollowReport";
import AppPush from "./AppPush";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const TRANSLATE_GUARD = `(function(){if(typeof Node!=="function"||!Node.prototype)return;var r=Node.prototype.removeChild;Node.prototype.removeChild=function(c){if(c.parentNode!==this)return c;return r.apply(this,arguments)};var i=Node.prototype.insertBefore;Node.prototype.insertBefore=function(n,f){if(f&&f.parentNode!==this)return n;return i.apply(this,arguments)}})();`;

export const metadata: Metadata = {
  title: "CourtCaptain",
  description: "CourtCaptain: Thunder Basketball and Scenic City Basketball teams, practices, rosters and leagues",
  // Added to an iPhone's home screen: opens full screen as CourtCaptain (Earl, Dec 13; app/manifest.ts for Android).
  appleWebApp: { capable: true, title: "CourtCaptain", statusBarStyle: "default" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning // the brand script below marks it before the app loads
    >
      <head>
        {/* The loading screen's logo (app/Splash.tsx), set once as the page arrives. */}
        <script dangerouslySetInnerHTML={{ __html: BRAND_SCRIPT }} />
        {/* Translate this page (Earl, Dec 10): the browser's translator swaps the page's text for its own, so React can't
            find a piece it's changing. Skip that piece instead of failing the page (React issue 11538). */}
        <script dangerouslySetInnerHTML={{ __html: TRANSLATE_GUARD }} />
      </head>
      <body className="flex min-h-full flex-col font-sans">
        {children}
        {/* Not logged in: this device's coach is asked to log in to confirm their games (app/LoginToConfirm.tsx). */}
        <Suspense fallback={null}>
          <LoginToConfirm />
        </Suspense>
        {/* Once on each phone: how to put the app on the home screen (app/AddToHomeScreen.tsx). */}
        <AddToHomeScreen />
        {/* Each team's follower number: this device reports the teams it follows or is on (app/FollowReport.tsx). */}
        <Suspense fallback={null}>
          <FollowReport />
        </Suspense>
        {/* In the CourtCaptain phone app: its phone for notifications (app/AppPush.tsx). */}
        <AppPush />
      </body>
    </html>
  );
}
