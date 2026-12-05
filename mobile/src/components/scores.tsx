// Scores (SPEC.md section 13), like Home's Scores card on the website: each organization this person scores for, its
// Game Days (newest first; today's and any with games left open), and each game with a score box per team, a Forfeit
// check, and Save on the time row. Scores open 45 minutes after the start (grayed out until then; a forfeit any time);
// Save is ready once a forfeit is checked or both scores are typed. The server checks all of it again.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Banner, Card, usePalette } from '@/components/ui';
import { Spacing, Thunder } from '@/constants/theme';
import { saveScore, type ScoreGame, type ScoreOrg } from '@/lib/api';
import { haptic } from '@/lib/haptics';

const weekday = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const timeLabel = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
const left = (games: ScoreGame[]) => games.filter((g) => g.homeScore === null && !g.forfeit).length;

export function ScoresCard({ org, today, token, onSaved }: { org: ScoreOrg; today: string; token: string; onSaved: () => void }) {
  const c = usePalette();
  const days = [...new Set(org.games.map((g) => g.day))];
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(days.filter((d) => d === days[0] || left(org.games.filter((g) => g.day === d)) > 0)),
  );
  const toggle = (d: string) => {
    haptic.select();
    setOpen((o) => (o.has(d) ? new Set([...o].filter((x) => x !== d)) : new Set([...o, d])));
  };
  return (
    <Card>
      <Text style={[styles.title, { color: c.text }]}>Scores · {org.name}</Text>
      {days.map((d) => {
        const list = org.games.filter((g) => g.day === d);
        const n = left(list);
        const shown = open.has(d);
        return (
          <View key={d} style={[styles.day, { borderColor: c.border }]}>
            <Pressable accessibilityRole="button" onPress={() => toggle(d)} style={styles.dayHead}>
              <Text style={[styles.dayName, { color: c.text }]}>
                {shown ? '▾' : '▸'} {weekday(d)}
                {d === today ? <Text style={{ color: c.textSecondary, fontWeight: '400' }}> · today</Text> : null}
              </Text>
              <Text style={[styles.small, { color: n ? '#b45309' : '#047857', fontWeight: '600' }]}>
                {n ? `${n} to enter` : 'All entered ✓'}
              </Text>
            </Pressable>
            {shown && list.map((g) => <ScoreRow key={g.id} g={g} token={token} onSaved={onSaved} />)}
          </View>
        );
      })}
    </Card>
  );
}

function ScoreRow({ g, token, onSaved }: { g: ScoreGame; token: string; onSaved: () => void }) {
  const c = usePalette();
  const done = g.homeScore !== null || g.forfeit !== null;
  const [edit, setEdit] = useState(!done);
  const [away, setAway] = useState(g.awayScore?.toString() ?? '');
  const [home, setHome] = useState(g.homeScore?.toString() ?? '');
  const [forfeit, setForfeit] = useState<'' | 'home' | 'away'>(g.forfeit ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!g.scoreOpens || g.scoreOpens <= Date.now()) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [g.scoreOpens]);
  const locked = !!g.scoreOpens && now < g.scoreOpens;
  const ready = !!forfeit || (!locked && !!home && !!away) || (done && !home && !away);
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 3);
  const save = async () => {
    setBusy(true);
    setErr(null);
    const r = await saveScore(token, g.id, { home, away, forfeit });
    setBusy(false);
    if (!r.ok) {
      haptic.error();
      return setErr(r.message);
    }
    haptic.success();
    setEdit(false);
    onSaved();
  };
  const where = [g.starts ? timeLabel(g.starts) : 'Time TBA', g.group, g.gym && `${g.gym}${g.court ? `, ${g.court}` : ''}`]
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={[styles.game, { borderColor: c.border, opacity: locked && !done && !forfeit ? 0.55 : 1 }]}>
      <View style={styles.row}>
        <Text style={[styles.small, { color: c.textSecondary, flex: 1 }]}>{where}</Text>
        {edit && (
          <View style={styles.actions}>
            {done && (
              <Pressable hitSlop={8} onPress={() => setEdit(false)}>
                <Text style={[styles.small, { color: c.textSecondary }]}>Cancel</Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              disabled={busy || !ready}
              onPress={() => {
                haptic.tap();
                save();
              }}
              style={[styles.save, { opacity: busy || !ready ? 0.4 : 1 }]}
            >
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.saveText}>{forfeit ? 'Save forfeit' : !home && !away && done ? 'Clear' : 'Save'}</Text>
              )}
            </Pressable>
          </View>
        )}
      </View>
      {!edit ? (
        <Pressable accessibilityRole="button" onPress={() => setEdit(true)} style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.body, { color: c.text }]}>
              {g.forfeit
                ? `${g.forfeit === 'home' ? g.away : g.home} wins by forfeit (${g.forfeit === 'home' ? g.home : g.away} forfeited)`
                : `${g.away} ${g.awayScore} at ${g.home} ${g.homeScore}`}
            </Text>
            {g.scoredBy ? <Text style={[styles.small, { color: c.textSecondary }]}>Final · entered by {g.scoredBy}</Text> : null}
          </View>
          <Text style={[styles.small, { color: c.link, fontWeight: '600' }]}>Change</Text>
        </Pressable>
      ) : (
        <View style={{ gap: Spacing.two }}>
          {locked && !forfeit ? (
            <Text style={[styles.small, { color: c.textSecondary }]}>
              Scores open at {clock(g.scoreOpens!)} (45 minutes after the start). A forfeit can be checked any time.
            </Text>
          ) : null}
          {(
            [
              ['away', g.away, away, setAway],
              ['home', g.home, home, setHome],
            ] as const
          ).map(([side, name, v, set]) => (
            <View key={side} style={styles.row}>
              <Text
                numberOfLines={2}
                style={[
                  styles.body,
                  { flex: 1, color: forfeit === side ? c.errorText : c.text },
                  forfeit === side && { textDecorationLine: 'line-through' },
                ]}
              >
                <Text style={{ color: c.textSecondary, fontSize: 13 }}>{side === 'away' ? 'Away · ' : 'Home · '}</Text>
                {name}
              </Text>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: forfeit === side }}
                accessibilityLabel={`${name} forfeited`}
                hitSlop={6}
                onPress={() => {
                  haptic.select();
                  setForfeit(forfeit === side ? '' : side);
                }}
                style={styles.check}
              >
                <View style={[styles.box, { borderColor: forfeit === side ? '#dc2626' : c.border, backgroundColor: forfeit === side ? '#dc2626' : 'transparent' }]}>
                  {forfeit === side ? <Text style={styles.tick}>✓</Text> : null}
                </View>
                <Text style={[styles.small, { color: c.textSecondary }]}>Forfeit</Text>
              </Pressable>
              <TextInput
                accessibilityLabel={`${name} score`}
                keyboardType="number-pad"
                editable={!forfeit && !locked}
                placeholder={forfeit ? '—' : ''}
                placeholderTextColor={c.textSecondary}
                value={forfeit ? '' : v}
                onChangeText={(t) => set(digits(t))}
                style={[
                  styles.score,
                  { color: c.text, borderColor: c.border, backgroundColor: c.card, opacity: forfeit || locked ? 0.5 : 1 },
                ]}
              />
            </View>
          ))}
          {err ? <Banner kind="error" text={err} /> : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 20, fontWeight: '600' },
  day: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, overflow: 'hidden' },
  dayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: Spacing.three - 4 },
  dayName: { fontSize: 16, fontWeight: '600' },
  game: { borderTopWidth: StyleSheet.hairlineWidth, padding: Spacing.three - 4, gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  actions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  save: { backgroundColor: Thunder.blue, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8, minHeight: 36, justifyContent: 'center' },
  saveText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  check: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  box: { width: 22, height: 22, borderRadius: 5, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  tick: { color: '#fff', fontSize: 14, fontWeight: '700', lineHeight: 16 },
  score: { width: 60, borderWidth: 1, borderRadius: 10, paddingVertical: 8, textAlign: 'center', fontSize: 18 },
  body: { fontSize: 16, lineHeight: 22 },
  small: { fontSize: 13, lineHeight: 18 },
});
