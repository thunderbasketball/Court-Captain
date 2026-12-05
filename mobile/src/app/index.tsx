import { Image } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScoresCard } from '@/components/scores';
import { Banner, Card, Heading, LinkButton, usePalette } from '@/components/ui';
import { Spacing, Thunder } from '@/constants/theme';
import { fetchScores, type ScoreOrg } from '@/lib/api';
import { useSession } from '@/lib/session';

// Home after login: who is logged in, then Scores for each organization they enter scores for (pull down to refresh).
// Teams, Events, Practice and Chat come next.
export default function Home() {
  const { state, signOut } = useSession();
  const c = usePalette();
  const token = state.status === 'in' ? state.token : null;
  const [scores, setScores] = useState<{ today: string; orgs: ScoreOrg[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    if (!token) return;
    try {
      setScores(await fetchScores(token));
      setProblem(null);
    } catch {
      setProblem("Couldn't load Scores. Pull down to try again.");
    }
  }, [token]);
  useEffect(() => {
    if (!token) return;
    fetchScores(token)
      .then(setScores)
      .catch(() => setProblem("Couldn't load Scores. Pull down to try again."));
  }, [token]);
  if (state.status !== 'in') return null;
  const u = state.user;
  const roles = [u.isDirector && 'Director', u.isCoach && 'Coach'].filter(Boolean).join(' · ');

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
      <ScrollView
        contentContainerStyle={styles.inner}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
      >
        <View style={styles.brand}>
          <Image source={require('@/assets/images/logo.png')} style={styles.logo} contentFit="contain" />
          <View>
            <Text style={[styles.brandTop, { color: c.text }]}>Thunder</Text>
            <Text style={styles.brandBottom}>Basketball</Text>
          </View>
        </View>
        <Card>
          <Heading
            title={`Hi, ${u.firstName}`}
            intro={
              u.requestPending
                ? 'Your request is still pending. The Director will review it.'
                : roles || 'You are logged in.'
            }
          />
          <LinkButton title="Log out" onPress={signOut} />
        </Card>
        {problem ? <Banner kind="error" text={problem} /> : null}
        {scores?.orgs.map((o) => (
          <ScoresCard key={`${o.slug}:${o.games.map((g) => `${g.id}${g.homeScore}${g.forfeit}`).join()}`} org={o} today={scores.today} token={state.token} onSaved={load} />
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  inner: { padding: Spacing.three, gap: Spacing.four },
  brand: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  logo: { width: 40, height: 40 },
  brandTop: { fontSize: 17, fontWeight: '600' },
  brandBottom: { fontSize: 13, fontWeight: '500', color: Thunder.orange },
});
