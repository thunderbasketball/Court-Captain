"use client";

// The rules page opened with ?print=1 (🖨 Print on the rules inside a card): the print dialog opens once the page is ready.
// Closed sections still print (RulesSearch shows them on paper).
import { useEffect } from "react";

export default function AutoPrint() {
  useEffect(() => {
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, []);
  return null;
}
