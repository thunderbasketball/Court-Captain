import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewNavigation } from 'react-native-webview';
import type { WebViewOpenWindowEvent } from 'react-native-webview/lib/WebViewTypes';

import { Button, Card, Heading, usePalette } from '@/components/ui';
import { Spacing, Thunder } from '@/constants/theme';
import { handOver, pushToken, tappedPath } from '@/lib/push';

// The CourtCaptain phone app: the website (court-captain.com) inside the app, so every page works and stays in step
// with the website. The website does all the logging in and checks (its own cookie, kept by the phone between visits);
// the app only shows it, sends texts, calls, email and other sites to the phone, and steps back with Android's back button.
// EXPO_PUBLIC_SITE_URL points it at another copy (your Mac's http://192.168.x.x:3000 while testing).
const SITE = (process.env.EXPO_PUBLIC_SITE_URL || 'https://court-captain.com').replace(/\/+$/, '');
const HOST = new URL(SITE).host;
// Pages that stay inside the app: the website itself, and Stripe's payment pages (Register, Add dates) that come back to it.
const INSIDE = [HOST, 'checkout.stripe.com', 'js.stripe.com', 'hooks.stripe.com', 'm.stripe.network', 'connect.stripe.com'];
// The website reads this to know it's in the app (no "Add to Home Screen" pop-up here).
const APP_NAME = 'CourtCaptainApp/1';

// Map links open the phone's maps app (Apple Maps on an iPhone; Google Maps on Android), not a web page.
const isMap = (url: string) => {
  const h = hostOf(url);
  return h === 'maps.apple.com' || h === 'maps.google.com' || h === 'maps.app.goo.gl' || h === 'goo.gl' || (/(^|\.)google\.com$/.test(h) && /^\/maps/.test(pathOf(url)));
};
// On an iPhone, the website's Google Maps links open Apple Maps (Earl, Dec 16): directions to the destination, or the
// place by name at its spot. null: not one it knows (it opens as is).
const appleMaps = (url: string): string | null => {
  try {
    const u = new URL(url);
    if (u.host === 'maps.apple.com') return url;
    const dest = u.searchParams.get('destination');
    if (dest) return `maps://?daddr=${encodeURIComponent(dest)}`;
    const place = /^\/maps\/place\/([^/]+)\/@(-?[\d.]+),(-?[\d.]+)/.exec(u.pathname);
    if (place) return `maps://?q=${encodeURIComponent(decodeURIComponent(place[1].replace(/\+/g, ' ')))}&ll=${place[2]},${place[3]}`;
    const q = u.searchParams.get('query') ?? u.searchParams.get('q');
    return q ? `maps://?q=${encodeURIComponent(q)}` : null;
  } catch {
    return null;
  }
};
// A PDF (League rules) opens in the phone's viewer, with Share → Save to Files or Print.
const isPdf = (url: string) => /\/pdf$|\.pdf$/i.test(pathOf(url));
const pathOf = (url: string) => {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
};
const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
};

export default function App() {
  const web = useRef<{ goBack: () => void; reload: () => void; injectJavaScript: (js: string) => void } | null>(null);
  const back = useRef(false);
  const [failed, setFailed] = useState(false);
  const [key, setKey] = useState(0); // a new key reloads from the start
  const [start, setStart] = useState(`${SITE}/`);
  const token = useRef<string | null>(null);

  // Notifications: the token goes to each page once allowed (app/AppPush.tsx); a tap opens its page here, also when it
  // started the app.
  const give = useCallback(async (ask: boolean) => {
    const t = await pushToken(ask);
    if (t) token.current = t;
    web.current?.injectJavaScript(handOver(token.current));
  }, []);
  useEffect(() => {
    const open = (path: string | null) => {
      if (!path) return;
      web.current?.injectJavaScript(`window.location.href = ${JSON.stringify(SITE + path)}; true;`);
    };
    Notifications.getLastNotificationResponseAsync()
      .then((r) => {
        const path = tappedPath(r);
        if (path) setStart(SITE + path);
      })
      .catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener((r) => open(tappedPath(r)));
    return () => sub.remove();
  }, []);
  const c = usePalette();

  // Android's back button: a page back inside the website first; at the first page it leaves the app as usual.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!back.current) return false;
      web.current?.goBack();
      return true;
    });
    return () => sub.remove();
  }, []);

  // Texts, calls, email, maps and other websites open in the phone's own apps; the website and Stripe stay here.
  const stayInside = useCallback((req: { url: string; isTopFrame?: boolean }) => {
    const url = req.url;
    if (url.startsWith('about:') || url.startsWith('data:') || url.startsWith('blob:')) return true;
    if (url.startsWith('http://') || url.startsWith('https://')) {
      if (req.isTopFrame === false) return true; // embedded pieces (Stripe's card form, maps) load in place
      if (isMap(url)) {
        const apple = Platform.OS === 'ios' ? appleMaps(url) : null;
        Linking.openURL(apple ?? url).catch(() => WebBrowser.openBrowserAsync(url));
        return false;
      }
      if (isPdf(url)) {
        WebBrowser.openBrowserAsync(url).catch(() => Linking.openURL(url));
        return false;
      }
      if (INSIDE.includes(hostOf(url))) return true;
      WebBrowser.openBrowserAsync(url).catch(() => Linking.openURL(url));
      return false;
    }
    Linking.openURL(url).catch(() => {}); // sms:, tel:, mailto:, maps
    return false;
  }, []);

  if (failed) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
        <View style={styles.center}>
          <Card>
            <Heading title="Can't reach CourtCaptain" intro="Check your Wi-Fi or cell signal, then try again." />
            <Button
              title="Try again"
              onPress={() => {
                setFailed(false);
                setKey((k) => k + 1);
              }}
            />
          </Card>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.screen, { backgroundColor: c.background }]}>
      <WebView
        key={key}
        ref={web as never} // the library's ref type doesn't fit React 19's; only goBack and reload are used
        source={{ uri: start }}
        applicationNameForUserAgent={APP_NAME}
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        domStorageEnabled
        allowsBackForwardNavigationGestures
        pullToRefreshEnabled
        allowsInlineMediaPlayback
        setSupportMultipleWindows={false}
        originWhitelist={['http://*', 'https://*', 'about:*', 'data:*', 'blob:*']}
        onShouldStartLoadWithRequest={stayInside}
        onOpenWindow={(e: WebViewOpenWindowEvent): void => {
          // A link that opens a new tab: a PDF, map or other site goes out (above); the website's own pages load here.
          const url = e.nativeEvent.targetUrl;
          if (stayInside({ url, isTopFrame: true })) web.current?.injectJavaScript(`window.location.href = ${JSON.stringify(url)}; true;`);
        }}
        allowsLinkPreview={false}
        onNavigationStateChange={(n: WebViewNavigation): void => {
          back.current = n.canGoBack;
        }}
        onLoadEnd={() => {
          SplashScreen.hideAsync();
          give(false);
        }}
        onMessage={(e) => {
          // The website asks for notifications once someone is logged in (app/AppPush.tsx).
          try {
            if (JSON.parse(e.nativeEvent.data)?.type === 'push-ask') give(true);
          } catch {}
        }}
        onError={() => {
          SplashScreen.hideAsync();
          setFailed(true);
        }}
        onContentProcessDidTerminate={() => web.current?.reload()}
        onRenderProcessGone={() => setKey((k) => k + 1)}
        startInLoadingState
        renderLoading={() => (
          <View style={[styles.loading, { backgroundColor: c.background }]}>
            <ActivityIndicator color={Thunder.blue} />
            <Text style={{ color: c.textSecondary }}>Loading…</Text>
          </View>
        )}
        style={{ backgroundColor: c.background }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', padding: Spacing.three },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: Spacing.two },
});
