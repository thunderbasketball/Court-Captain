"use client";

// Stripe's card form opened right in the page (Stripe's embedded Checkout: card, Apple Pay, Google Pay), under what's
// being paid for, with Cancel. Paying takes the person to /stripe/paid, which adds or registers once Stripe says it's
// paid (as with Stripe's own page). Cancel only closes the form: nothing is added. Needs Stripe's publishable key
// (NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY, not a secret); without it, payments go to Stripe's own page as before.
import { useEffect, useId, useMemo, useSyncExternalStore } from "react";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";

const KEY = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";
// Whether this site can open Stripe's form in the page (asked for by the buttons; checked again on the server).
export const payInPage = !!KEY;

// One Stripe.js per League Stripe account (payments go to the League's own account).
const loaded = new Map<string, Promise<Stripe | null>>();
const stripeFor = (account: string) => {
  if (!loaded.has(account)) loaded.set(account, loadStripe(KEY, { stripeAccount: account }));
  return loaded.get(account)!;
};

// Stripe allows one card form on a page (Earl, Dec 27: a new team's form still open below, then Pick teams' Pay showed
// an empty box). The newest one opened shows; an older one says it was closed, with its Cancel.
let showing: string | null = null;
const listeners = new Set<() => void>();
const setShowing = (id: string | null) => {
  showing = id;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export default function StripeInPage({
  pay,
  onCancel,
  amount,
  what,
  saveCard,
}: {
  pay: { clientSecret: string; account: string };
  onCancel: () => void;
  amount?: string; // "$35", shown above the form
  what?: string; // what it books: "Dec 19 2nd Game"
  saveCard?: boolean; // Change card: Stripe's form saves a card, charging nothing (Earl, Dec 24)
}) {
  const stripe = useMemo(() => stripeFor(pay.account), [pay.account]);
  const id = useId();
  useEffect(() => {
    setShowing(id); // opened: this one shows, any other closes
    return () => {
      if (showing === id) setShowing(null);
    };
  }, [id, pay.clientSecret]);
  const current = useSyncExternalStore(subscribe, () => showing, () => null);
  return (
    <div className="space-y-2 rounded-xl p-2 ring-1 ring-[#635bff]/40">
      <div className="flex items-center justify-between px-1">
        <p className="text-sm font-semibold">{saveCard ? "Save a new card" : `Pay ${amount ?? ""} by card`}</p>
        <button type="button" onClick={onCancel} className="rounded-full px-3 py-1 text-sm font-medium text-zinc-600 ring-1 ring-zinc-950/15 dark:text-zinc-300 dark:ring-white/20">
          Cancel
        </button>
      </div>
      {what && <p className="px-1 text-base font-semibold">{saveCard ? what : <>You&apos;re booking: {what}</>}</p>}
      <div className="overflow-hidden rounded-lg bg-white">
        {current === id ? (
          <EmbeddedCheckoutProvider key={pay.clientSecret} stripe={stripe} options={{ clientSecret: pay.clientSecret }}>
            <EmbeddedCheckout />
          </EmbeddedCheckoutProvider>
        ) : current === null ? null : (
          <p className="p-3 text-sm text-zinc-600">
            {/* Before it opens (a blink), or after another one opened and closed: Cancel and start again. */}
            Another payment opened on this page, so this one closed. Tap Cancel, then start it again if you still want it.
          </p>
        )}
      </div>
      <p className="px-1 text-xs text-zinc-500">
        {saveCard
          ? "Nothing is charged now. Cancel keeps your current card."
          : "Nothing is added until the payment goes through. Cancel closes this without paying."}
      </p>
    </div>
  );
}
