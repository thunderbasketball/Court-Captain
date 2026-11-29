"use client";

// 🖨 Print (hidden on paper); the print dialog also opens by itself once the page is ready.
import { useEffect } from "react";

export default function PrintNow() {
  useEffect(() => {
    const t = setTimeout(() => window.print(), 300);
    return () => clearTimeout(t);
  }, []);
  return (
    <button type="button" onClick={() => window.print()} className="rounded-full bg-thunder-blue px-5 py-2 text-sm font-semibold text-white hover:bg-thunder-blue-dark print:hidden">
      🖨 Print
    </button>
  );
}
