"use client";

import { Fragment, useRef, useState, useTransition, type ReactNode } from "react";
import * as act from "./actions";
import type { ClientStep } from "./actions";
import { pillCls } from "../ui";
import StepGuide from "../StepGuide";
import YahooNote from "../YahooNote";

type Screen = Exclude<ClientStep, { step: "error" } | { step: "loggedIn" }> | { step: "phone" } | { step: "verifyEmail" };

const input =
  "w-full rounded-xl border-0 bg-white px-4 py-3 text-lg shadow-sm ring-1 ring-inset ring-zinc-950/10 outline-none focus:ring-2 focus:ring-thunder-blue dark:bg-zinc-900 dark:ring-white/15";
const primary =
  "w-full rounded-xl bg-thunder-blue px-4 py-3 text-lg font-semibold text-white shadow-sm hover:bg-thunder-blue-dark disabled:opacity-50";
const link = "text-blue-700 underline-offset-2 hover:underline disabled:opacity-50 dark:text-blue-400";

// `join`: on an organization's join link, Create Account signs the person in to finish joining there.
// `next`: where to go once logged in (default: home).
// `staffOnly`: an organization's login page (its name): a cell it doesn't know is told its Director sets up coaches
// first, with "Not a coach? Create an account" below.
// `family`: a page only families use (a tryout form, Dec 24): a new account is a family's, so it doesn't ask why.
export default function LoginFlow({
  join,
  next = "/",
  staffOnly,
  family,
}: { join?: string; next?: string; staffOnly?: string; family?: boolean } = {}) {
  const [screen, setScreen] = useState<Screen>({ step: "phone" });
  const [anyway, setAnyway] = useState(false); // not a coach: create an account here after all
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  // Typed values, kept so "Send a new code" can resend without retyping.
  const [cell, setCell] = useState("");
  const [pin, setPin] = useState("");
  const [code, setCode] = useState("");
  const [pin1, setPin1] = useState("");
  const [pin2, setPin2] = useState("");
  const [email, setEmail] = useState("");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  // Why they're joining Thunder (not on another organization's join link).
  const [purpose, setPurpose] = useState<"" | "family" | "staff" | "other">(family ? "family" : "");
  const [staffRole, setStaffRole] = useState("");
  const [teamId, setTeamId] = useState("");
  const [teamText, setTeamText] = useState("");
  const [notes, setNotes] = useState("");
  const [teams, setTeams] = useState<{ id: string; name: string }[] | null>(null);
  const signup = () =>
    act.startSignup({
      cell,
      firstName: first,
      lastName: last,
      email,
      join,
      purpose: purpose || undefined,
      staffRole: staffRole || undefined,
      teamId: teamId && teamId !== "other" ? teamId : undefined,
      teamText: teamId === "other" ? teamText : undefined,
      notes: purpose === "other" ? notes : undefined,
    });
  const pinRef = useRef<HTMLInputElement>(null);

  function go(call: () => Promise<ClientStep>, opts: { resent?: boolean } = {}) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const s = await call();
      if (s.step === "loggedIn") {
        window.location.replace(next);
        return;
      }
      if (s.step === "error") {
        setError(s.message);
        if (screen.step === "pin") {
          setPin("");
          pinRef.current?.focus();
        }
        return;
      }
      if (s.step !== screen.step) setCode("");
      // Fresh PIN boxes on screens that ask for a new PIN. (Signup keeps them for "Send a new code".)
      if ((s.step === "starterCode" || s.step === "resetCode") && s.step !== screen.step) {
        setPin1("");
        setPin2("");
      }
      if (s.step === "pin") setPin("");
      if (opts.resent) setNotice("A new code is on its way. Check your Spam folder too.");
      setScreen(s);
    });
  }

  function restart() {
    setScreen({ step: "phone" });
    setAnyway(false);
    setError(null);
    setNotice(null);
    setPin("");
    setCode("");
    setPin1("");
    setPin2("");
  }

  const codeField = (
    <Field label="6-digit code">
      <input
        className={`${input} tracking-[0.3em]`}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        autoFocus
      />
    </Field>
  );
  const newPinFields = (
    <>
      <Field label="New 4-digit PIN">
        <PinInput value={pin1} onChange={setPin1} autoComplete="new-password" />
      </Field>
      <Field label="Type it again">
        <PinInput value={pin2} onChange={setPin2} autoComplete="new-password" />
      </Field>
    </>
  );
  const resend = (call: () => Promise<ClientStep>) => (
    <button type="button" className={link} disabled={busy} onClick={() => go(call, { resent: true })}>
      Send a new code
    </button>
  );

  let body: ReactNode;
  switch (screen.step) {
    case "phone":
      body = (
        <Form title="Log in" onSubmit={() => go(() => act.lookupPhone(cell))}>
          <Field label="Cell phone number">
            <input
              className={input}
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              placeholder="(423) 555-1234"
              value={cell}
              onChange={(e) => {
                const v = e.target.value;
                setCell(v);
                // Goes on by itself at the 10th digit. Area codes never start with 1, so a leading 1 (+1) waits for one more.
                const digits = v.replace(/\D/g, "");
                if (digits.length === (digits.startsWith("1") ? 11 : 10) && !busy) go(() => act.lookupPhone(v));
              }}
              autoFocus
            />
          </Field>
          {/* 10 digits starting with 1 might still be +1 and a number, so it doesn't go on by itself; a phone's number pad
              has no Enter key, so this sends it. */}
          {!busy && /^1\d{9}$/.test(cell.replace(/\D/g, "")) && (
            <button type="submit" className={primary}>
              Continue
            </button>
          )}
          {busy && <p className="text-center text-sm text-zinc-500">Checking…</p>}
        </Form>
      );
      break;

    case "pin":
      body = (
        <Form title="Enter your PIN" onSubmit={() => go(() => act.submitPin(cell, pin))}>
          <Field label="4-digit PIN">
            <PinInput
              ref={pinRef}
              value={pin}
              autoFocus
              autoComplete="current-password"
              onChange={(v) => {
                setPin(v);
                if (v.length === 4 && !busy) go(() => act.submitPin(cell, v));
              }}
            />
          </Field>
          <Submit busy={busy}>Log in</Submit>
          <button type="button" className={link} disabled={busy} onClick={() => go(() => act.startForgot(cell))}>
            Forgot PIN?
          </button>
        </Form>
      );
      break;

    case "create":
      if (staffOnly && !anyway) {
        body = (
          <Panel title="Not set up yet" intro={`We don't have that cell number for ${staffOnly} yet.`}>
            <p className="text-sm text-zinc-600 dark:text-zinc-300">
              <strong>Coach or team staff?</strong> {staffOnly}&apos;s Director adds you to your team with your cell number first.
              Ask them to, then come back and log in with that cell.
            </p>
            <button type="button" className={link} onClick={() => setAnyway(true)}>
              Not a coach? Create an account
            </button>
          </Panel>
        );
        break;
      }
      body = (
        <Form
          title="Create account"
          intro="We don't have that number yet. Fill this in and we'll email you a code."
          onSubmit={() => go(signup)}
        >
          {/* Not on Thunder's page (it asks why they're joining) or when starting a new organization. */}
          {join && join !== "new-org" && (
            <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-amber-600/20 ring-inset dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-400/20">
              <strong>Coaching for an organization?</strong> Reach out to its Director to be added as a coach on your team
              with this cell number. Then log in with it; you don&apos;t need to create an account here.
            </p>
          )}
          <Field label="First name">
            <input
              className={input}
              autoComplete="given-name"
              value={first}
              onChange={(e) => setFirst(e.target.value)}
              autoFocus
            />
          </Field>
          <Field label="Last name">
            <input className={input} autoComplete="family-name" value={last} onChange={(e) => setLast(e.target.value)} />
          </Field>
          <Field label="Email">
            <input className={input} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {!join && !family && (
            <fieldset className="space-y-3">
              <legend className="mb-2 text-sm font-medium">What brings you to Thunder?</legend>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["family", "New family"],
                    ["staff", "New team staff"],
                    ["other", "Other"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    className={pillCls(purpose === k)}
                    onClick={async () => {
                      setPurpose(k);
                      if (k === "staff" && !teams) setTeams(await act.signupTeams());
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {purpose === "family" && (
                <p className="text-sm text-zinc-500">
                  Your account is ready right away. We find your players from registration by your cell number.
                </p>
              )}
              {purpose === "staff" && (
                <>
                  <Field label="Your role">
                    <select className={input} value={staffRole} onChange={(e) => setStaffRole(e.target.value)}>
                      <option value="" disabled>
                        Choose…
                      </option>
                      <option value="HeadCoach">Head Coach</option>
                      <option value="AsstCoach">Asst Coach</option>
                      <option value="Manager">Team Manager</option>
                      <option value="TeamParent">Team Parent</option>
                    </select>
                  </Field>
                  <Field label="Which team?">
                    <select className={input} value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                      <option value="" disabled>
                        {teams ? "Choose…" : "Loading teams…"}
                      </option>
                      {(teams ?? []).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                      <option value="other">Other (not listed)</option>
                    </select>
                  </Field>
                  {teamId === "other" && (
                    <Field label="Team or coach name">
                      <input className={input} value={teamText} maxLength={60} onChange={(e) => setTeamText(e.target.value)} />
                    </Field>
                  )}
                  <p className="text-sm text-zinc-500">An Admin approves team staff before you can log in.</p>
                </>
              )}
              {purpose === "other" && (
                <Field label="Tell us why you're joining">
                  <textarea className={input} rows={3} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />
                </Field>
              )}
            </fieldset>
          )}
          <Submit busy={busy}>Email me a code</Submit>
        </Form>
      );
      break;

    case "signupCode":
      body = (
        <Form
          title="Check your email"
          intro={`We sent a 6-digit code to ${screen.maskedEmail}. Enter it and choose your PIN. Not in your inbox? Check your Spam folder.`}
          onSubmit={() => go(() => act.completeSignup(cell, code, pin1, pin2))}
        >
          <YahooNote email={screen.maskedEmail} busy={busy} onChange={() => { setCode(""); setEmail(""); setScreen({ step: "create" }); }} />
          {codeField}
          {newPinFields}
          <Submit busy={busy}>Create account</Submit>
          {resend(signup)}
        </Form>
      );
      break;

    case "starterEmail":
      body = (
        <Form
          title="Add your email"
          intro="To set your PIN, we'll email you a code. Where should we send it?"
          onSubmit={() => go(() => act.sendStarterCode(cell, email))}
        >
          <Field label="Email">
            <input
              className={input}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
            />
          </Field>
          <Submit busy={busy}>Email me a code</Submit>
        </Form>
      );
      break;

    case "starterCode":
      body = (
        <Form
          title="Set your PIN"
          intro={`We sent a code to ${screen.maskedEmail}. Enter it and choose your PIN. Not in your inbox? Check your Spam folder.`}
          onSubmit={() => go(() => act.completeStarter(cell, code, pin1, pin2))}
        >
          <YahooNote email={screen.maskedEmail} busy={busy} onChange={() => { setCode(""); setEmail(""); setScreen({ step: "starterEmail" }); }} />
          {codeField}
          {newPinFields}
          <Submit busy={busy}>Set PIN</Submit>
          {resend(() => act.sendStarterCode(cell, email || null))}
        </Form>
      );
      break;

    case "verifyChoice":
      body = (
        <Panel title="Verify your email" intro="Before you log in, we need to confirm your email address.">
          {screen.maskedEmail && (
            <button className={primary} disabled={busy} onClick={() => go(() => act.sendVerifyCode(cell, pin, null))}>
              Email a code to {screen.maskedEmail}
            </button>
          )}
          <button
            type="button"
            className={screen.maskedEmail ? link : primary}
            disabled={busy}
            onClick={() => setScreen({ step: "verifyEmail" })}
          >
            {screen.maskedEmail ? "Use a different email" : "Add your email"}
          </button>
        </Panel>
      );
      break;

    case "verifyEmail":
      body = (
        <Form title="Your email" onSubmit={() => go(() => act.sendVerifyCode(cell, pin, email))}>
          <Field label="Email">
            <input
              className={input}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
            />
          </Field>
          <Submit busy={busy}>Email me a code</Submit>
        </Form>
      );
      break;

    case "verifyCode":
      body = (
        <Form
          title="Check your email"
          intro={`We sent a code to ${screen.maskedEmail}. Not in your inbox? Check your Spam folder.`}
          onSubmit={() => go(() => act.completeVerify(cell, pin, code))}
        >
          <YahooNote email={screen.maskedEmail} busy={busy} onChange={() => { setCode(""); setEmail(""); setScreen({ step: "verifyEmail" }); }} />
          {codeField}
          <Submit busy={busy}>Verify and log in</Submit>
          {resend(() => act.sendVerifyCode(cell, pin, email || null))}
        </Form>
      );
      break;

    case "resetCode":
      body = (
        <Form
          title="Reset your PIN"
          intro={`We sent a code to ${screen.maskedEmail}. Enter it and choose a new PIN. Not in your inbox? Check your Spam folder.`}
          onSubmit={() => go(() => act.completeReset(cell, code, pin1, pin2))}
        >
          <YahooNote email={screen.maskedEmail} />
          {codeField}
          {newPinFields}
          <Submit busy={busy}>Save PIN</Submit>
          {resend(() => act.startForgot(cell))}
        </Form>
      );
      break;

    case "devCode":
      body = (
        <Form title="Enter code" intro="Testing mode: the code is 123456." onSubmit={() => go(() => act.devLogin(cell, code))}>
          {codeField}
          <Submit busy={busy}>Log in</Submit>
        </Form>
      );
      break;

    case "done":
      body = <Panel title="CourtCaptain" intro={screen.message} />;
      break;
  }

  // The step guide: a normal login (cell, PIN), a first login after the Director set them up (cell, email, code and a
  // new PIN), verifying an email (cell, PIN, email, code), a forgotten PIN, or a new account.
  const check = "Open your email and find our 6-digit code (check spam too).";
  const GUIDES: Partial<Record<Screen["step"], [number, number | undefined, string, string]>> = {
    phone: [1, undefined, "Your cell", staffOnly ? "Type your cell number. Coaches: use the cell your Director set you up with." : "Type your cell number."],
    pin: [2, 2, "Your PIN", "Type your 4-digit PIN. Forgot it? Tap Forgot PIN? and we'll email you a code."],
    starterEmail: [2, 3, "First login: your email", "Welcome! You're set up. Type your email and we'll send a code to confirm it's you."],
    starterCode: [3, 3, "Code and PIN", `${check} Type it, then choose a 4-digit PIN. You'll log in with it from now on.`],
    verifyChoice: [3, 4, "Verify your email", "Once only: confirm your email so your organization can reach you. Tap to email a code."],
    verifyEmail: [3, 4, "Verify your email", "Type the email you check most, then tap Email me a code."],
    verifyCode: [4, 4, "Enter the code", `${check} Type it and tap Verify and log in. A green ✓ then shows by your name.`],
    resetCode: [2, 2, "New PIN", `${check} Type it, then choose a new 4-digit PIN twice.`],
    signupCode: [3, 3, "Confirm email and choose a PIN", `${check} Type it, choose a 4-digit PIN, and tap Create account.`],
    ...(staffOnly && !anyway ? {} : { create: [2, 3, "Create account", "Fill in your name and email, then tap Email me a code."] as [number, number, string, string] }),
  };
  const guide = GUIDES[screen.step];

  return (
    <div className="space-y-4">
      {error && (
        <p
          role="alert"
          className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-inset ring-red-600/20 dark:bg-red-500/10 dark:text-red-300"
        >
          {error}
        </p>
      )}
      {notice && !error && (
        <p
          role="status"
          className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300"
        >
          {notice}
        </p>
      )}
      {/* Keyed by step: each step gets fresh boxes, so the phone shows the right keyboard (an email box never keeps the
          cell number's keypad after the number goes on by itself). */}
      {guide && (
        <StepGuide name="login" step={guide[0]} total={guide[1]} title={guide[2]}>
          {guide[3]}
        </StepGuide>
      )}
      <Fragment key={screen.step}>{body}</Fragment>
      {screen.step !== "phone" && (
        <button type="button" className={`${link} block`} onClick={restart}>
          ← Use a different number
        </button>
      )}
    </div>
  );
}

function Form(props: { title: string; intro?: string; onSubmit: () => void; children: ReactNode }) {
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit();
      }}
    >
      <Heading title={props.title} intro={props.intro} />
      {props.children}
    </form>
  );
}

function Panel(props: { title: string; intro?: string; children?: ReactNode }) {
  return (
    <div className="space-y-4">
      <Heading title={props.title} intro={props.intro} />
      {props.children}
    </div>
  );
}

function Heading({ title, intro }: { title: string; intro?: string }) {
  return (
    <div>
      <h2 className="text-xl font-semibold">{title}</h2>
      {intro && <p className="mt-1 text-zinc-600 dark:text-zinc-400">{intro}</p>}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">{label}</span>
      {children}
    </label>
  );
}

function Submit({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button type="submit" className={primary} disabled={busy}>
      {busy ? "One moment…" : children}
    </button>
  );
}

function PinInput({
  ref,
  value,
  onChange,
  autoComplete,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  autoFocus?: boolean;
  ref?: React.Ref<HTMLInputElement>;
}) {
  return (
    <input
      ref={ref}
      className={`${input} tracking-[0.5em]`}
      type="password"
      inputMode="numeric"
      maxLength={4}
      autoComplete={autoComplete}
      autoFocus={autoFocus}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 4))}
    />
  );
}
