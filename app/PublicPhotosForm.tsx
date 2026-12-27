"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addPublicPhoto, movePublicPhoto, removePublicPhoto } from "./register/actions";
import { Alert, Toast } from "./client-ui";
import { fieldLabel, primaryBtn } from "./ui";

// Organization settings → Public page → Photos (Owners and Admins; Earl, Dec 27): up to 6, shown as a row to swipe on
// the public page's About card. Each is shrunk here first (1600 pixels on its long side, under 400 KB), so pages stay
// fast on phones; the server checks it again.
const MAX = 6;
const LIMIT = 390 * 1024;

async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  for (const [q, s] of [[0.82, 1], [0.7, 1], [0.6, 0.8], [0.5, 0.65]] as const) {
    let c = canvas;
    if (s < 1) {
      c = document.createElement("canvas");
      c.width = Math.round(canvas.width * s);
      c.height = Math.round(canvas.height * s);
      c.getContext("2d")!.drawImage(canvas, 0, 0, c.width, c.height);
    }
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", q));
    if (blob && blob.size <= LIMIT) return blob;
  }
  throw new Error("too big");
}

export default function PublicPhotosForm({ org, photos }: { org: string; photos: { id: string; src: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const act = (f: () => Promise<{ ok: boolean; message?: string }>, done: string) =>
    start(async () => {
      setError(null);
      const r = await f();
      if (!r.ok) return setError(r.message ?? "Something went wrong.");
      setMsg(done);
      router.refresh();
    });
  const btn = "rounded-full bg-black/60 px-2 py-0.5 text-xs font-bold text-white hover:bg-black/80 disabled:opacity-40";
  return (
    <div className="space-y-3">
      <span className={fieldLabel}>
        Photos <span className="font-normal text-zinc-500">· {photos.length} of {MAX}</span>
      </span>
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {photos.map((p, i) => (
            <li key={p.id} className="relative overflow-hidden rounded-xl ring-1 ring-zinc-950/10">
              {/* eslint-disable-next-line @next/next/no-img-element -- the organization's own uploaded photo */}
              <img src={p.src} alt={`Photo ${i + 1}`} className="aspect-[4/3] w-full object-cover" loading="lazy" />
              <div className="absolute inset-x-1 bottom-1 flex justify-between gap-1">
                <span className="flex gap-1">
                  <button type="button" className={btn} disabled={busy || i === 0} aria-label="Move earlier" onClick={() => act(() => movePublicPhoto(org, p.id, -1), "Moved.")}>
                    ←
                  </button>
                  <button type="button" className={btn} disabled={busy || i === photos.length - 1} aria-label="Move later" onClick={() => act(() => movePublicPhoto(org, p.id, 1), "Moved.")}>
                    →
                  </button>
                </span>
                <button
                  type="button"
                  className={btn}
                  disabled={busy}
                  aria-label="Remove photo"
                  onClick={() => {
                    if (window.confirm("Remove this photo from your public page?")) act(() => removePublicPhoto(org, p.id), "Photo removed.");
                  }}
                >
                  ✕
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {photos.length < MAX && (
        <label className={`${primaryBtn} inline-flex cursor-pointer items-center gap-2 ${busy ? "opacity-50" : ""}`}>
          {busy ? "Saving…" : "+ Add a photo"}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              act(async () => {
                let blob: Blob;
                try {
                  blob = await shrink(f);
                } catch {
                  return { ok: false, message: "That photo couldn't be read. Try a JPEG or PNG." };
                }
                const form = new FormData();
                form.set("photo", new File([blob], "photo.jpg", { type: "image/jpeg" }));
                return addPublicPhoto(org, form);
              }, "Photo added.");
            }}
          />
        </label>
      )}
      <p className="text-xs text-zinc-500">Shown as a row to swipe on your public page&apos;s About card. Each is made smaller first, so pages load fast.</p>
      {error && <Alert tone="red">{error}</Alert>}
      {msg && <Toast key={msg} message={msg} />}
    </div>
  );
}
