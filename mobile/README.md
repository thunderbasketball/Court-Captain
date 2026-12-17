# CourtCaptain phone app (iPhone + Android)

Expo (React Native) app in the same repo as the website. Since Dec 16 it shows the website itself (court-captain.com)
inside the app (`src/app/index.tsx`): every page works and stays in step with the website, which does all the logging in
and checks (its own cookie, kept between visits). The app sends texts, calls, email and other sites to the phone, steps
back with Android's back button, and shows "Can't reach CourtCaptain" with Try again when offline. Its user agent ends
`CourtCaptainApp/1`, so the website skips its Add to Home Screen pop-up there. `EXPO_PUBLIC_SITE_URL` points it at
another copy (your Mac's `http://192.168.x.x:3000`); without it, the live site. Notifications (Dec 16): `src/lib/push.ts` asks once someone is logged in (the website's `app/AppPush.tsx` asks it to)
and hands the Expo push token to each page; a tapped notification opens its page. Expo Go can't get a token: use a build.

## Build for TestFlight (iPhone)

`cd mobile && npx eas-cli@latest build --platform ios --profile production --auto-submit` (signs in to your Apple
Developer account the first time; the build runs in Expo's cloud, about 15–25 minutes, then goes to TestFlight).
Install the **TestFlight** app on the iPhone and open CourtCaptain from it.
The older native pieces (`src/lib/api.ts`, `src/components/scores.tsx`, `/api/mobile/*`) aren't used by it now.

- `src/app/` — screens (Expo Router: each file is a screen)
- `src/lib/api.ts` — calls to the server; `src/lib/session.tsx` — login token in the phone's secure storage
- `src/lib/haptics.ts` — the app's haptics (tap, select, success, error)
- `src/components/ui.tsx` — shared card, field, button, message box

## Run it on your phone

1. In the main folder, start the website: `npm run dev`
2. In `mobile/`, for your local copy put your Mac's Wi-Fi address in `.env.local`: `EXPO_PUBLIC_SITE_URL=http://192.168.x.x:3000` (leave it out for the live site)
3. `cd mobile && npx expo start`, then scan the QR code with the iPhone camera (Expo Go app installed). Phone and Mac on the same Wi-Fi.

Checks: `npx tsc --noEmit`, `npx expo lint`, `npx expo-doctor`.
