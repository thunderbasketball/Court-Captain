"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// While a Game Day is live: the page reloads its games and scores every minute (only while it's on screen).
export default function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
