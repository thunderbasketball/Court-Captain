import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { gameDayReport, reportTiles, type Grade } from "@/lib/gameday-report";
import { orgInfo } from "@/lib/org-registry";
import { ACCENT, LogoTile, column, picture, pictureLogo } from "@/lib/picture";

// 📋 Game Day Report's share picture (Earl, Dec 6), private: only for someone who sees the report (lib/gameday-report
// checks who, on every request); never cached for anyone else. Square: the League's tiles, each green, amber or red.
const COLOR: Record<Grade, string> = {
  good: "#4ade80",
  fair: "#fbbf24",
  poor: "#f87171",
};
const dayLong = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ org: string }> },
) {
  const { org } = await params;
  const user = await currentUser();
  if (!user) return new Response("Please log in", { status: 401 });
  const [r, o] = await Promise.all([
    gameDayReport(db, user, org, new Date()),
    orgInfo(db, org),
  ]);
  if (!r || !o) return new Response("Not found", { status: 404 });
  const logo = await pictureLogo(o);
  const tiles = reportTiles(r);
  const good = tiles.filter((t) => t.grade === "good").length;

  const header = (
    <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
      <LogoTile logo={logo} o={o} size={120} />
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div
          style={{
            display: "flex",
            fontFamily: "Bold",
            fontSize: 26,
            letterSpacing: 3,
            color: ACCENT,
          }}
        >
          GAME DAY REPORT
        </div>
        <div
          style={{
            display: "flex",
            fontFamily: "Bold",
            fontSize: 56,
            lineHeight: 1.1,
          }}
        >
          {dayLong(r.day)}
        </div>
        <div
          style={{
            display: "flex",
            fontSize: 26,
            color: "rgba(255,255,255,0.8)",
          }}
        >
          {`${o.name}${r.scope === "host" ? " · our gyms" : ""} · ${r.total.games} games · ${r.gyms.length} gyms`}
        </div>
      </div>
    </div>
  );
  const legend = (
    <div
      style={{
        display: "flex",
        gap: 26,
        fontSize: 22,
        color: "rgba(255,255,255,0.75)",
      }}
    >
      {(
        [
          ["good", "On target"],
          ["fair", "Close"],
          ["poor", "Needs work"],
        ] as const
      ).map(([g, label]) => (
        <div key={g} style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div
            style={{
              display: "flex",
              width: 16,
              height: 16,
              borderRadius: 8,
              background: COLOR[g],
            }}
          />
          {label}
        </div>
      ))}
    </div>
  );

  const tile = (
    t: { label: string; value: string; note: string; grade: Grade },
    i: number,
  ) => (
    <div
      key={i}
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        width: 468,
        height: 168,
        padding: "14px 24px",
        borderRadius: 20,
        background: "rgba(255,255,255,0.10)",
        borderLeft: `10px solid ${COLOR[t.grade]}`,
      }}
    >
      <div
        style={{
          display: "flex",
          fontSize: 24,
          color: "rgba(255,255,255,0.8)",
        }}
      >
        {t.label}
      </div>
      <div
        style={{
          display: "flex",
          fontFamily: "Bold",
          fontSize: 60,
          lineHeight: 1.05,
          color: COLOR[t.grade],
        }}
      >
        {t.value}
      </div>
      <div
        style={{
          display: "flex",
          fontSize: 21,
          color: "rgba(255,255,255,0.65)",
        }}
      >
        {t.note}
      </div>
    </div>
  );
  return privately(
    await picture(
      o,
      false,
      <div style={column}>
        {header}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
          {tiles.map(tile)}
          {tile(
            {
              label: "On target",
              value: `${good} of ${tiles.length}`,
              note: "green means we hit it",
              grade:
                good === tiles.length
                  ? "good"
                  : good >= tiles.length - 2
                    ? "fair"
                    : "poor",
            },
            tiles.length,
          )}
        </div>
        {legend}
      </div>,
    ),
  );
}

// Only for whoever asked: the report isn't public.
function privately(res: Response): Response {
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}
