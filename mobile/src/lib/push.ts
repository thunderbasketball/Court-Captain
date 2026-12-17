import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

// Notifications for the CourtCaptain app (the website's app/AppPush.tsx and lib/push.ts do the rest). The phone's
// Expo push token, once notifications are allowed: `ask` shows the phone's question (only the first time; after that
// the phone remembers the answer and Settings changes it). null on a simulator, when declined, or offline.
export async function pushToken(ask: boolean): Promise<string | null> {
  try {
    if (!Device.isDevice) return null;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', { name: 'CourtCaptain', importance: AndroidImportance.HIGH });
    }
    let { granted, canAskAgain } = await Notifications.getPermissionsAsync();
    if (!granted && ask && canAskAgain) ({ granted } = await Notifications.requestPermissionsAsync());
    if (!granted) return null;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
    if (!projectId) return null; // set by `eas init`; Expo Go without it gets no token
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch {
    return null;
  }
}

// The page of the website a tapped notification opens (its data.url, a path like /org/scenic-city), or null.
export function tappedPath(r: Notifications.NotificationResponse | null): string | null {
  const url = r?.notification.request.content.data?.url;
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? url : null;
}

// Hands the token to the website page (app/AppPush.tsx listens for "cc-push").
export function handOver(token: string | null): string {
  const push = JSON.stringify({ token, platform: Platform.OS === 'android' ? 'android' : 'ios' });
  return `window.__ccPush = ${push}; window.dispatchEvent(new Event('cc-push')); true;`;
}
