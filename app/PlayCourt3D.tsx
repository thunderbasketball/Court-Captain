"use client";

import { createContext, useContext, useEffect, useId, useRef } from "react";
import { BASKET, COURT_H, DEFENSE, OFFENSE, isDefenseLine, isOffense, linePoint, type Frame, type PlayLine, type Spot } from "@/lib/play-diagram";
import { useFrameMotion } from "./play-motion";

// CourtPlaybook's 3D court (SPEC.md section 14): the same play as the diagram, seen from above and behind half court
// looking at the basket (turn it to see from anywhere around the court, higher or lower), with players as figures (Boys or Girls, the team's) who run along the drawn lines; the ball is dribbled, flies
// along a pass, and its handler stands on an orange ring. Drawn in SVG with a simple perspective (no 3D library), so it
// stays light on a phone. Court units as the diagram's: tenths of a foot, x across (0–500), y from the baseline (0) to
// half court (420), z up.

export type PlayersLook = "Boys" | "Girls";

// The team's players (its gender) for every 3D court inside: PlaybookCard sets it; Coed or none starts as Boys.
const LookContext = createContext<PlayersLook>("Boys");
export function PlayersLookProvider({ gender, children }: { gender?: string | null; children: React.ReactNode }) {
  return <LookContext.Provider value={gender === "Girls" ? "Girls" : "Boys"}>{children}</LookContext.Provider>;
}
export const useTeamLook = () => useContext(LookContext);

const W = 1000;
const H = 620;

// Where the camera looks from (degrees): `yaw` around the court (0 = behind half court, 90 = from the right sideline…),
// `pitch` how high (12 = low, 85 = almost straight down). Dragging the court turns it; ⟲ ⟳ ⤒ ⤓ in the viewer too.
// `zoom`: 1 shows the whole half court; closer in, the camera drifts toward the ball so the action stays in view.
// `follow`: the camera stays on the ball (closer in, looking right at it as it's dribbled and passed).
export type View = { yaw: number; pitch: number; zoom?: number; follow?: boolean };
export const FOLLOW_ZOOM = 1.8; // how close Follow ball starts
// A play opens following the ball (🏀 Follow ball turns it off: the whole half court).
export const START_VIEW: View = { yaw: 0, pitch: 50, zoom: FOLLOW_ZOOM, follow: true };
export const clampPitch = (p: number) => Math.min(85, Math.max(12, p));
export const clampZoom = (z: number) => Math.min(3.5, Math.max(0.8, z));
type P = { x: number; y: number; k: number; d: number }; // on screen, pixels per court unit there, distance
type Pt = { x: number; y: number; z?: number };
type Cam = { proj: (x: number, y: number, z?: number) => P; path: (pts: Pt[], close?: boolean) => string; at: { x: number; y: number; z: number } };
const TARGET = { x: 250, y: 200 }; // the camera circles the middle of the half court
const DIST = 840;
const FOCAL = 1080;
function camera(v: View, ball: { x: number; y: number } | null): Cam {
  const yaw = (v.yaw * Math.PI) / 180;
  const pitch = (clampPitch(v.pitch) * Math.PI) / 180;
  // Farther back the higher it goes, so the whole half court still fits looking down; zoomed in, closer, and looking
  // more toward the ball.
  const zoom = clampZoom(v.zoom ?? 1);
  const dist = (DIST + Math.max(0, clampPitch(v.pitch) - 50) * 8) / zoom;
  const pull = !ball ? 0 : v.follow ? 1 : Math.min(1, Math.max(0, (zoom - 1) / 1.5));
  const tg = { x: TARGET.x + ((ball?.x ?? TARGET.x) - TARGET.x) * pull, y: TARGET.y + ((ball?.y ?? TARGET.y) - TARGET.y) * pull };
  const c = { x: tg.x + dist * Math.cos(pitch) * Math.sin(yaw), y: tg.y + dist * Math.cos(pitch) * Math.cos(yaw), z: dist * Math.sin(pitch) };
  const len = (a: number[]) => Math.hypot(a[0], a[1], a[2]) || 1;
  const fw = [tg.x - c.x, tg.y - c.y, -c.z].map((n, _, a) => n / len(a));
  const rt = [-fw[1], fw[0], 0].map((n, _, a) => n / len(a)); // up × forward: x = 0 stays on the left from behind
  const up = [fw[1] * rt[2] - fw[2] * rt[1], fw[2] * rt[0] - fw[0] * rt[2], fw[0] * rt[1] - fw[1] * rt[0]];
  const proj = (x: number, y: number, z = 0): P => {
    const d = [x - c.x, y - c.y, z - c.z];
    const zc = Math.max(1, d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2]);
    const k = FOCAL / zc;
    return { x: W / 2 + (d[0] * rt[0] + d[1] * rt[1]) * k, y: H / 2 + 20 - (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) * k, k, d: zc };
  };
  const path = (pts: Pt[], close = false) =>
    pts
      .map((p, i) => {
        const q = proj(p.x, p.y, p.z ?? 0);
        return `${i ? "L" : "M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
      })
      .join(" ") + (close ? " Z" : "");
  return { proj, path, at: c };
}
const arc = (cx: number, cy: number, r: number, a0: number, a1: number, z = 0, n = 40) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), z };
  });

const BLUE = "#1d4ed8";
const BLUE_DARK = "#1e3a8a";
const RED = "#dc2626";
const RED_DARK = "#7f1d1d";
const SKIN = ["#8d5524", "#c68642", "#5c3a21", "#e0ac69", "#a0673c"];
const HAIR = ["#1c1917", "#292524", "#1c1917", "#44403c", "#1c1917"];

function CourtFloor({ id, cam }: { id: string; cam: Cam }) {
  const { path } = cam;
  const three = 197.5;
  const lineCls = { fill: "none", stroke: "#fffbeb", strokeWidth: 2.4, strokeLinejoin: "round" as const, opacity: 0.95 };
  const threePts = [
    { x: BASKET.x - three, y: 0 },
    { x: BASKET.x - three, y: BASKET.y },
    ...arc(BASKET.x, BASKET.y, three, Math.PI, 0),
    { x: BASKET.x + three, y: 0 },
  ];
  return (
    <g>
      {/* Floor around the court, then the court's wood. */}
      <path
        d={path(
          [
            { x: -70, y: -90 },
            { x: 570, y: -90 },
            { x: 570, y: COURT_H + 70 },
            { x: -70, y: COURT_H + 70 },
          ],
          true,
        )}
        fill="#b7814a"
      />
      <path
        d={path(
          [
            { x: 0, y: 0 },
            { x: 500, y: 0 },
            { x: 500, y: COURT_H },
            { x: 0, y: COURT_H },
          ],
          true,
        )}
        fill={`url(#wood-${id})`}
      />
      {/* Inside the 3-point line a touch lighter; the lane painted. */}
      <path d={path(threePts, true)} fill="#fde7c4" opacity={0.25} />
      <path
        d={path(
          [
            { x: 190, y: 0 },
            { x: 310, y: 0 },
            { x: 310, y: 190 },
            { x: 190, y: 190 },
          ],
          true,
        )}
        fill={`url(#lane-${id})`}
      />
      <g {...lineCls}>
        <path
          d={path(
            [
              { x: 0, y: 0 },
              { x: 500, y: 0 },
              { x: 500, y: COURT_H },
              { x: 0, y: COURT_H },
            ],
            true,
          )}
        />
        <path
          d={path([
            { x: 190, y: 0 },
            { x: 190, y: 190 },
            { x: 310, y: 190 },
            { x: 310, y: 0 },
          ])}
        />
        <path d={path(arc(250, 190, 60, 0, Math.PI * 2, 0, 56), true)} />
        <path d={path(threePts)} />
        <path d={path(arc(250, COURT_H, 60, Math.PI, Math.PI * 2))} />
      </g>
    </g>
  );
}

// The basket: a post behind the baseline, its arm, the backboard (4 ft in), the rim at 10 ft and its net.
function Basket({ cam }: { cam: Cam }) {
  const { proj, path } = cam;
  const rim = arc(BASKET.x, BASKET.y, 9, 0, Math.PI * 2, 100, 28);
  const net = arc(BASKET.x, BASKET.y, 6, 0, Math.PI * 2, 84, 28);
  const strands = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    const top = proj(BASKET.x + 9 * Math.cos(a), BASKET.y + 9 * Math.sin(a), 100);
    const bot = proj(BASKET.x + 6 * Math.cos(a), BASKET.y + 6 * Math.sin(a), 84);
    return <line key={i} x1={top.x} y1={top.y} x2={bot.x} y2={bot.y} />;
  });
  return (
    <g>
      <path
        d={path(
          [
            { x: 246, y: -45, z: 0 },
            { x: 254, y: -45, z: 0 },
            { x: 254, y: -45, z: 118 },
            { x: 246, y: -45, z: 118 },
          ],
          true,
        )}
        fill="#3f3f46"
      />
      <path
        d={path([
          { x: 250, y: -45, z: 112 },
          { x: 250, y: 40, z: 108 },
        ])}
        stroke="#3f3f46"
        strokeWidth={5}
      />
      <path
        d={path(
          [
            { x: 220, y: 40, z: 90 },
            { x: 280, y: 40, z: 90 },
            { x: 280, y: 40, z: 125 },
            { x: 220, y: 40, z: 125 },
          ],
          true,
        )}
        fill="#f8fafc"
        fillOpacity={0.85}
        stroke="#18181b"
        strokeWidth={2}
      />
      <path
        d={path(
          [
            { x: 238, y: 40, z: 96 },
            { x: 262, y: 40, z: 96 },
            { x: 262, y: 40, z: 114 },
            { x: 238, y: 40, z: 114 },
          ],
          true,
        )}
        fill="none"
        stroke="#dc2626"
        strokeWidth={2}
      />
      <g stroke="#f4f4f5" strokeWidth={1.2} opacity={0.9}>
        {strands}
        <path d={path(net, true)} fill="none" />
      </g>
      <path d={path(rim, true)} fill="none" stroke="#ea580c" strokeWidth={3} />
    </g>
  );
}

// A drawn line on the floor (its player to its end): solid for a cut, dashed for a pass, red for the defense; an arrow at
// its end (a bar for a screen).
function FloorLine({ line, from, cam }: { line: PlayLine; from: Spot; cam: Cam }) {
  const { proj, path } = cam;
  const pts = Array.from({ length: 25 }, (_, i) => linePoint(from, line, i / 24));
  const red = isDefenseLine(line.kind);
  const color = red ? RED : line.kind === "pass" ? "#fde047" : "#ffffff";
  const end = proj(line.x, line.y);
  const before = proj(pts[22].x, pts[22].y);
  const dx = end.x - before.x;
  const dy = end.y - before.y;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d;
  const uy = dy / d;
  const s = 9 * end.k;
  return (
    <g opacity={0.8}>
      <path
        d={path(pts)}
        fill="none"
        stroke={color}
        strokeWidth={4}
        strokeLinecap="round"
        strokeDasharray={line.kind === "pass" ? "10 9" : line.kind === "dribble" ? "3 6" : undefined}
      />
      {line.kind === "screen" ? (
        <line x1={end.x - uy * s} y1={end.y + ux * s} x2={end.x + uy * s} y2={end.y - ux * s} stroke={color} strokeWidth={6} />
      ) : (
        <path
          d={`M${end.x} ${end.y} L${end.x - ux * s - uy * s * 0.6} ${end.y - uy * s + ux * s * 0.6} L${end.x - ux * s + uy * s * 0.6} ${end.y - uy * s - ux * s * 0.6} Z`}
          fill={color}
        />
      )}
    </g>
  );
}

// A player: drawn standing at their feet (local units: tenths of a foot, up is negative), legs and arms swinging while
// they run. Offense in blue facing the basket, defense in red facing away from it; `back`: they face away from the
// camera (we see the big number on the back, and a girl's ponytail), else their face and the number on the front.
// Girls: hair to the shoulders, a ponytail and a white headband, a little shorter. Jerseys shaded (`svg`: its gradients).
function Figure({
  id,
  spot,
  cam,
  look,
  run,
  hasBall,
  bounce,
  back,
  svg,
}: {
  id: string;
  spot: Spot;
  cam: Cam;
  look: PlayersLook;
  run: number | null;
  hasBall: boolean;
  bounce: number;
  back: boolean;
  svg: string;
}) {
  const offense = isOffense(id);
  const n = Number(id.replace("X", "")) - 1;
  const skin = SKIN[(n + (offense ? 0 : 2)) % SKIN.length];
  const hair = HAIR[n % HAIR.length];
  const dark = offense ? BLUE_DARK : RED_DARK;
  const trim = "#ffffff";
  const girl = look === "Girls";
  const swing = run === null ? 0 : Math.sin(run) * 28;
  const num = id.replace("X", "");
  // Standing up at their spot: as wide as the view there, as tall as a 6 ft person looks from this height.
  const at = cam.proj(spot.x, spot.y);
  const head = cam.proj(spot.x, spot.y, 60);
  const g = girl ? 0.93 : 1;
  const sx = at.k * g;
  const sy = Math.max(at.k * 0.6, (at.y - head.y) / 60) * g; // never squashed flat, even looking down
  const ballAt = cam.proj(spot.x, spot.y, 6 + bounce * 22);
  const line = { stroke: "#000", strokeOpacity: 0.28, strokeWidth: 0.45 };
  const jersey = `url(#jersey-${offense ? "o" : "d"}-${svg})`;
  const sway = run === null ? 0 : Math.sin(run * 2) * 6;
  return (
    <g>
      {/* Their shadow, and the ball handler's ring, flat on the floor. */}
      <path d={cam.path(arc(spot.x, spot.y, 13, 0, Math.PI * 2, 0, 20), true)} fill="#000" opacity={0.22} />
      {hasBall && (
        <path d={cam.path(arc(spot.x, spot.y, 19, 0, Math.PI * 2, 0, 28), true)} fill="none" stroke="#f97316" strokeWidth={2.5 * at.k} opacity={0.9} />
      )}
      <g transform={`translate(${at.x.toFixed(1)} ${at.y.toFixed(1)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)})`} strokeLinejoin="round">
        {/* Legs from the hip: thigh, calf, white socks and sneakers (with a stripe in the team's color). */}
        {[-1, 1].map((side) => (
          <g key={side} transform={`rotate(${(side * swing).toFixed(1)} ${side * 4} -29)`}>
            <path
              d={`M${side * 4 - 3.2} -29 L${side * 4 + 3.2} -29 L${side * 4 + 2.4} -16 Q${side * 4 + 2.2} -9 ${side * 4 + 1.6} -6.5 H${side * 4 - 1.8} Q${side * 4 - 2.4} -9 ${side * 4 - 2.6} -16 Z`}
              fill={skin}
              {...line}
            />
            <rect x={side * 4 - 2} y={-7} width={3.8} height={4} rx={0.8} fill="#f8fafc" {...line} />
            <path
              d={`M${side * 4 - 3.4} -0.2 Q${side * 4 - 3.6} -3.6 ${side * 4 - 1.6} -3.8 H${side * 4 + 1.8} Q${side * 4 + 3.8} -3.4 ${side * 4 + 3.9} -1 L${side * 4 + 3.9} -0.2 Z`}
              fill="#fafafa"
              {...line}
            />
            <path d={`M${side * 4 - 2.4} -1.9 L${side * 4 + 2.8} -1.9`} stroke={dark} strokeWidth={0.9} />
            <path d={`M${side * 4 - 3.4} -0.3 H${side * 4 + 3.9}`} stroke="#3f3f46" strokeWidth={0.9} />
          </g>
        ))}
        {/* Shorts: a waistband and a stripe down each side. */}
        <path d="M-10.4 -38.5 H10.4 L11.8 -25.4 Q6 -24.2 1.1 -25.8 L0 -29 L-1.1 -25.8 Q-6 -24.2 -11.8 -25.4 Z" fill={dark} {...line} />
        <path d="M-10.4 -37.6 H10.4" stroke="#000" strokeOpacity={0.25} strokeWidth={1.1} />
        <path d="M-10.8 -36.5 L-11.6 -25.6 M10.8 -36.5 L11.6 -25.6" stroke={trim} strokeWidth={1.1} />
        {/* Arms: upper arm, forearm and hand, swinging against the legs; the dribbling hand reaches down to the ball. */}
        {[-1, 1].map((side) => {
          const dribble = hasBall && side === 1;
          return (
            <g key={side} transform={`rotate(${(-side * swing * 0.8 + (dribble ? -12 : side * 4)).toFixed(1)} ${side * 10} -50)`}>
              <path
                d={`M${side * 10 - 2.2} -50.5 Q${side * 10} -52 ${side * 10 + 2.2} -50.5 L${side * 10 + 1.7} -41.5 L${side * 10 + 1.4} -33.5 H${side * 10 - 1.4} L${side * 10 - 1.7} -41.5 Z`}
                fill={skin}
                {...line}
              />
              <ellipse cx={side * 10} cy={-32.3} rx={1.9} ry={2.2} fill={skin} {...line} />
            </g>
          );
        })}
        {/* Jersey: shoulders, armholes and neck trimmed in white, shaded across; the number big on the back, small on the front. */}
        <path
          d={
            back
              ? "M-10.8 -51.6 Q-7.5 -53 -4.4 -53 Q0 -51.6 4.4 -53 Q7.5 -53 10.8 -51.6 L9.4 -47 Q8.8 -42.5 9.6 -36.4 H-9.6 Q-8.8 -42.5 -9.4 -47 Z"
              : "M-10.8 -51.6 Q-7.5 -53 -4.4 -53 Q0 -47.8 4.4 -53 Q7.5 -53 10.8 -51.6 L9.4 -47 Q8.8 -42.5 9.6 -36.4 H-9.6 Q-8.8 -42.5 -9.4 -47 Z"
          }
          fill={jersey}
          {...line}
        />
        <path d={back ? "M-4.4 -53 Q0 -51.6 4.4 -53" : "M-4.4 -53 Q0 -47.8 4.4 -53"} fill="none" stroke={trim} strokeWidth={1} />
        <path d="M-10.8 -51.6 L-9.4 -47 M10.8 -51.6 L9.4 -47" stroke={trim} strokeWidth={0.9} />
        <text
          x={0}
          y={back ? -40 : -42.6}
          textAnchor="middle"
          fontSize={back ? 11 : 6.5}
          fontWeight={900}
          fill={trim}
          stroke={dark}
          strokeWidth={back ? 0.9 : 0.5}
          paintOrder="stroke"
          fontFamily="system-ui, sans-serif"
        >
          {num}
        </text>
        {/* Neck, head and ears; a face when they face us. */}
        <path d="M-2 -53.6 L-1.8 -51.2 Q0 -50.2 1.8 -51.2 L2 -53.6 Z" fill={skin} />
        <ellipse cx={-5} cy={-58.6} rx={1.1} ry={1.7} fill={skin} {...line} />
        <ellipse cx={5} cy={-58.6} rx={1.1} ry={1.7} fill={skin} {...line} />
        <ellipse cx={0} cy={-59} rx={5.1} ry={5.9} fill={skin} {...line} />
        {!back && (
          <g>
            <ellipse cx={-1.9} cy={-59.4} rx={0.6} ry={0.75} fill="#1c1917" />
            <ellipse cx={1.9} cy={-59.4} rx={0.6} ry={0.75} fill="#1c1917" />
            <path d="M-2.9 -61 Q-1.9 -61.6 -0.9 -61.1 M0.9 -61.1 Q1.9 -61.6 2.9 -61" fill="none" stroke={hair} strokeWidth={0.55} />
            <path d="M0 -59 L-0.4 -57.6 Q0 -57.3 0.5 -57.5" fill="none" stroke="#000" strokeOpacity={0.3} strokeWidth={0.4} />
            <path d="M-1.3 -55.9 Q0 -55.1 1.3 -55.9" fill="none" stroke="#7f1d1d" strokeOpacity={0.7} strokeWidth={0.55} />
          </g>
        )}
        {girl ? (
          back ? (
            <>
              {/* From behind: her hair, a ponytail swinging as she runs, the headband's knot. */}
              <path d="M-5.6 -56.5 Q-6.3 -65.6 0 -65.8 Q6.3 -65.6 5.6 -56.5 Q0 -54.6 -5.6 -56.5 Z" fill={hair} />
              <path
                d={`M-1.8 -60 Q${-3 + sway / 3} -54 ${-0.8 + sway / 2} -47.5 Q${sway / 2} -46.6 ${0.8 + sway / 2} -47.5 Q${3 + sway / 3} -54 1.8 -60 Z`}
                fill={hair}
              />
              <rect x={-1.6} y={-60.6} width={3.2} height={1.6} rx={0.6} fill={trim} />
              <path d="M-5.6 -61.2 Q0 -63.2 5.6 -61.2" fill="none" stroke={trim} strokeWidth={1.4} />
            </>
          ) : (
            <>
              {/* From the front: a part, hair to her shoulders, a white headband. */}
              <path
                d="M-5.9 -57 Q-6.5 -65.6 0 -65.8 Q6.5 -65.6 5.9 -57 L5.7 -52.4 Q4.7 -55.6 4.3 -59.8 Q2.2 -62.4 0.4 -62.2 L0 -63.2 L-0.4 -62.2 Q-2.2 -62.4 -4.3 -59.8 Q-4.7 -55.6 -5.7 -52.4 Z"
                fill={hair}
              />
              <path d="M-5.6 -61.6 Q0 -64.6 5.6 -61.6" fill="none" stroke={trim} strokeWidth={1.4} />
            </>
          )
        ) : back ? (
          <path d="M-5.3 -57.2 Q-5.6 -65.6 0 -65.6 Q5.6 -65.6 5.3 -57.2 Q0 -55.6 -5.3 -57.2 Z" fill={hair} />
        ) : (
          <path d="M-5.3 -60.4 Q-5.5 -65.6 0 -65.6 Q5.5 -65.6 5.3 -60.4 Q4.6 -62.4 2.6 -62.6 Q0 -62.1 -2.6 -62.6 Q-4.6 -62.4 -5.3 -60.4 Z" fill={hair} />
        )}
      </g>
      {/* The ball in their hand (bouncing while they dribble). */}
      {hasBall && <Ball x={at.x + 13 * sx} y={ballAt.y} r={4.6 * at.k} />}
    </g>
  );
}

function Ball({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill="#ea7a1a" stroke="#431407" strokeWidth={r * 0.18} />
      <path d={`M${x - r} ${y} H${x + r} M${x} ${y - r} V${y + r}`} stroke="#431407" strokeWidth={r * 0.12} />
    </g>
  );
}

// One frame on the 3D court; stepping forward (`prev`), the players run there along their lines and a pass flies.
// Dragging across it turns the view (`onView`); up and down too with a mouse (a phone scrolls the page instead).
export function Court3D({
  frame,
  prev = null,
  look,
  label,
  view = START_VIEW,
  onView,
}: {
  frame: Frame;
  prev?: Frame | null;
  look: PlayersLook;
  label: string;
  view?: View;
  onView?: (v: View) => void;
}) {
  const id = useId().replace(/:/g, "");
  const { t, ease, shown, from } = useFrameMotion(frame, prev);
  // The mouse wheel over the court zooms (the page doesn't scroll then). A listener of our own: React's can't stop the
  // page from scrolling.
  const svgRef = useRef<SVGSVGElement>(null);
  const latest = useRef({ view, onView });
  useEffect(() => {
    latest.current = { view, onView };
  });
  useEffect(() => {
    const el = svgRef.current;
    if (!el || !onView) return;
    const wheel = (e: WheelEvent) => {
      const { view: v, onView: set } = latest.current;
      if (!set) return;
      e.preventDefault();
      set({ ...v, zoom: clampZoom((v.zoom ?? 1) * Math.exp(-e.deltaY * 0.0015)) });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [onView]);
  // Fingers (or the mouse) on the court: one drags to turn it; two pinch to zoom.
  const touch = useRef<{ pts: Map<number, { x: number; y: number }>; start: { x: number; y: number; v: View; mouse: boolean; gap: number } | null }>({
    pts: new Map(),
    start: null,
  });
  const at = (pid: string) => frame.spots.find((s) => s.id === pid);
  const moving = !!prev && t < 1;
  // A pass in flight: the ball goes from its old handler to its new one, in an arc.
  const passing = moving && !!prev?.ball && !!frame.ball && prev.ball !== frame.ball;
  const handler = passing ? null : frame.ball;
  // Where everyone is right now (along their lines while they run), and where the ball is: zoomed in, the camera
  // looks toward it.
  const now = [...OFFENSE, ...DEFENSE]
    .map((pid) => at(pid))
    .filter((s): s is Spot => !!s)
    .map((s) => {
      const was = from(s);
      const dist = was ? Math.hypot(s.x - was.x, s.y - was.y) : 0;
      return { s, now: shown(s), run: moving && dist > 8 ? (ease * dist) / 9 : null };
    });
  const passFrom = passing ? prev!.spots.find((s) => s.id === prev!.ball) : null;
  const passTo = passing ? now.find((p) => p.s.id === frame.ball)?.now : null;
  const ballGround =
    passFrom && passTo
      ? { x: passFrom.x + (passTo.x - passFrom.x) * ease, y: passFrom.y + (passTo.y - passFrom.y) * ease }
      : (now.find((p) => p.s.id === handler)?.now ?? null);
  const cam = camera(view, ballGround);
  // Drawn farthest first, the basket among them. A player faces the basket (offense) or away from it (defense): we
  // see their back when they face away from the camera.
  const players = now.map(({ s, now: p, run }) => {
    const toBasket = { x: BASKET.x - p.x, y: BASKET.y - p.y };
    const facing = isOffense(s.id) ? toBasket : { x: -toBasket.x, y: -toBasket.y };
    const back = facing.x * (cam.at.x - p.x) + facing.y * (cam.at.y - p.y) < 0;
    return {
      key: s.id,
      depth: cam.proj(p.x, p.y, 30).d,
      node: <Figure key={s.id} id={s.id} spot={p} cam={cam} look={look} run={run} hasBall={handler === s.id} bounce={bounceOf(run)} back={back} svg={id} />,
    };
  });
  const things = [...players, { key: "basket", depth: cam.proj(BASKET.x, 40, 100).d, node: <Basket key="basket" cam={cam} /> }].sort(
    (a, b) => b.depth - a.depth,
  );
  const flight = passFrom && passTo && ballGround ? cam.proj(ballGround.x, ballGround.y, 45 + 45 * Math.sin(Math.PI * ease)) : null;
  const gap = (m: Map<number, { x: number; y: number }>) => {
    const [a, b] = [...m.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const restart = (mouse: boolean) => {
    const m = touch.current.pts;
    const first = [...m.values()][0];
    touch.current.start = first ? { x: first.x, y: first.y, v: view, mouse, gap: gap(m) } : null;
  };
  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={label}
      className={`block w-full rounded-xl ring-1 ring-zinc-950/10 select-none dark:ring-white/10 ${onView ? "cursor-grab active:cursor-grabbing" : ""}`}
      style={onView ? { touchAction: "pan-y" } : undefined}
      onPointerDown={(e) => {
        if (!onView) return;
        touch.current.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        e.currentTarget.setPointerCapture(e.pointerId);
        restart(e.pointerType === "mouse");
      }}
      onPointerMove={(e) => {
        const tc = touch.current;
        if (!onView || !tc.pts.has(e.pointerId) || !tc.start) return;
        tc.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const d = tc.start;
        const w = e.currentTarget.getBoundingClientRect().width || W;
        if (tc.pts.size >= 2 && d.gap > 0) return onView({ ...d.v, zoom: clampZoom((d.v.zoom ?? 1) * (gap(tc.pts) / d.gap)) });
        const turn = ((e.clientX - d.x) / w) * 220; // a full drag across: most of the way around
        onView({ ...d.v, yaw: d.v.yaw - turn, pitch: d.mouse ? clampPitch(d.v.pitch + ((e.clientY - d.y) / w) * 160) : d.v.pitch });
      }}
      onPointerUp={(e) => {
        touch.current.pts.delete(e.pointerId);
        restart(e.pointerType === "mouse");
      }}
      onPointerCancel={(e) => {
        touch.current.pts.delete(e.pointerId);
        restart(false);
      }}
    >
      <defs>
        <linearGradient id={`wall-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d6d3d1" />
          <stop offset="1" stopColor="#78716c" />
        </linearGradient>
        <linearGradient id={`wood-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d6a467" />
          <stop offset="1" stopColor="#e9bb7d" />
        </linearGradient>
        <linearGradient id={`jersey-o-${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#3b82f6" />
          <stop offset="0.55" stopColor={BLUE} />
          <stop offset="1" stopColor={BLUE_DARK} />
        </linearGradient>
        <linearGradient id={`jersey-d-${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#f87171" />
          <stop offset="0.55" stopColor={RED} />
          <stop offset="1" stopColor="#991b1b" />
        </linearGradient>
        <linearGradient id={`lane-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e40af" stopOpacity={0.75} />
          <stop offset="1" stopColor="#2563eb" stopOpacity={0.75} />
        </linearGradient>
      </defs>
      <rect x={0} y={0} width={W} height={H} fill={`url(#wall-${id})`} />
      <CourtFloor id={id} cam={cam} />
      {!moving &&
        frame.lines.map((l, i) => {
          const f = at(l.from);
          return f ? <FloorLine key={i} line={l} from={f} cam={cam} /> : null;
        })}
      {things.map((x) => x.node)}
      {flight && <Ball x={flight.x} y={flight.y} r={4.6 * flight.k} />}
    </svg>
  );
}

// The ball's height while dribbling (0 floor … 1 hand): up and down twice a stride; held still otherwise.
const bounceOf = (run: number | null) => (run === null ? 1 : Math.abs(Math.cos(run)));
