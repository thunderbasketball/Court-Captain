"use client";

import { useState } from "react";

// The tryout interest map's picture (Earl, Dec 26): hidden if it can't be drawn (no pins yet, or Google's map pictures
// aren't turned on).
export default function InterestMapImage({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt="Map of the home towns of players signed up for tryouts: blue pins for boys, pink for girls"
      className="mx-auto aspect-square w-full max-w-md rounded-2xl object-cover ring-1 ring-black/10"
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}
