// Financials' transaction kinds and shape (lib/financials): safe for the browser (no server code).
export const TXN_KINDS = {
  card: "Card payment",
  refund: "Refund",
  marked: "Marked paid",
  requested: "Invoice requested",
  transfer: "Transfer invoice",
  "transfer-paid": "Transfer invoice paid",
} as const;
export type TxnKind = keyof typeof TXN_KINDS;
export type Txn = {
  key: string;
  kind: TxnKind;
  at: string; // ISO
  cents: number; // money in (+), out (−: a refund), or owed (an invoice: shown, not counted as collected)
  title: string; // the team(s) or organization
  program: string;
  by: string;
  status: string | null; // "Pending", "Unpaid", "Paid but not registered"…
  details: { label: string; value: string }[];
  link: string | null; // Stripe's page for a card payment
};
