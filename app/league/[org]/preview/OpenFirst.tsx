"use client";

// Opens the <details> card it sits in, once, when it first shows (a schedule's next Game Day starts open).
import { useEffect, useRef } from "react";

export default function OpenFirst() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const d = ref.current?.closest("details");
    if (d) d.open = true;
  }, []);
  return <span ref={ref} hidden />;
}
