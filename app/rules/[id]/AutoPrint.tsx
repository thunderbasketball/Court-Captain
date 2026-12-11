"use client";

// The rules page opened with ?print=1 (🖨 Print on the rules inside a card). A computer opens the print dialog once the page
// is ready; a phone only prints from a tap (Earl, Dec 11: it didn't print from the phone), so a big Print button is at the top.
import { useEffect } from "react";

export default function AutoPrint() {
  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return; // a phone or tablet: the button below
    const t = setTimeout(() => window.print(), 600);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-blue-50 p-3 ring-1 ring-blue-200 print:hidden dark:bg-blue-500/10 dark:ring-blue-500/30">
      <p className="text-sm">Ready to print every section.</p>
      <button
        type="button"
        onClick={() => window.print()}
        className="shrink-0 rounded-xl bg-thunder-blue px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90"
      >
        🖨 Print
      </button>
    </div>
  );
}
