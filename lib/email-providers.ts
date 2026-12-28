// Email services run by Yahoo (Yahoo, AOL, and the AT&T, Verizon and Frontier addresses Yahoo hosts). Yahoo turns
// our codes away when the person's inbox is full (bounce 552 5.2.2, Dec 2026), and the app can't tell, so the code
// screens warn these addresses and offer "Use a different email". Works on a masked address too ("p***5@yahoo.com").
const YAHOO_RUN = /^(yahoo\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})|ymail\.com|rocketmail\.com|aol\.(?:com|[a-z]{2}|co\.[a-z]{2})|aim\.com|verizon\.net|att\.net|sbcglobal\.net|bellsouth\.net|pacbell\.net|swbell\.net|ameritech\.net|flash\.net|nvbell\.net|prodigy\.net|wans\.net|snet\.net|frontier\.com|frontiernet\.net)$/;

export function isYahooRun(email: string | null | undefined): boolean {
  if (!email) return false;
  const at = email.lastIndexOf("@");
  return at >= 0 && YAHOO_RUN.test(email.slice(at + 1).trim().toLowerCase());
}
