"use client";

// The rules page opened with ?print=1 (🖨 Print on the rules inside a card). A computer opens the print window once the
// page is ready. A phone only prints from a tap, and not at all in an app's built-in browser (Earl, Dec 11: the blue
// Print did nothing on an iPhone), so on a phone the button opens the rules as a PDF (`pdf`): Share → Print there.
import { useEffect, useState } from "react";

export default function AutoPrint({ pdf }: { pdf: string }) {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const coarse = !window.matchMedia("(pointer: fine)").matches;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- known only in the browser
    setPhone(coarse);
    if (coarse) return;
    const t = setTimeout(() => window.print(), 600);
    return () => clearTimeout(t);
  }, []);
  const cls = "shrink-0 rounded-xl bg-thunder-blue px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90";
  return (
    <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-blue-50 p-3 ring-1 ring-blue-200 print:hidden dark:bg-blue-500/10 dark:ring-blue-500/30">
      <p className="text-sm">{phone ? "Opens as a PDF: tap Share, then Print." : "Ready to print every section."}</p>
      {phone ? (
        <a href={pdf} className={cls}>
          🖨 Print
        </a>
      ) : (
        <button type="button" onClick={() => window.print()} className={cls}>
          🖨 Print
        </button>
      )}
    </div>
  );
}
