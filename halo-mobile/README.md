# Halo mobile

An Expo Router and TypeScript app for Halo’s first connected journey. Daybook, Circles, Inbox, and You use the Django API. Sender and flatmate screens share real journey state and the WSL worker produces overdue updates.

## Start locally from Ubuntu WSL

Start Django and the overdue worker using the [backend instructions](../halo-backend/README.md). Then from this directory:

```bash
source "$HOME/.nvm/nvm.sh"
nvm use 24
npm ci
npm run web -- --localhost
```

Open [http://localhost:8081](http://localhost:8081). On this workspace, `.env.local` has the seeded Maya, Riya, and Dev tokens. For a new checkout, copy `.env.example` to `.env.local` and take the tokens from the backend's `python manage.py seed_demo` output. These are local demo credentials. Keep them out of version control and distribution builds.

For a local demo, choose **Use demo account** when email sign-in is configured or **Continue with phone** in the web preview. Focusing **Mobile number** fills Maya’s demo number with **+91** selected. Select **Send code**, enter **123456**, and select **Verify and continue**. The code is simulated locally. Use **You → Reset demo sign-in** to replay the welcome flow without changing Maya’s circles or journeys.

`EXPO_PUBLIC_HALO_API_URL` overrides the API URL. When it is unset, the Android emulator uses `http://10.0.2.2:8000/api/v1` and the browser uses `http://127.0.0.1:8000/api/v1`. On a physical phone, use an API address reachable from that phone. Android's local HTTP setting is enabled only for demo builds.

## Sign in with email on Android

Set `EXPO_PUBLIC_HALO_COGNITO_DOMAIN` and `EXPO_PUBLIC_HALO_COGNITO_CLIENT_ID` to the public domain and app client ID used by Django. The Cognito app client must be public and allow the authorization-code grant, the exact callback `halo://auth/callback`, and `openid` and `email`. Install an updated Android development build after adding the native browser module.

If Android reports `Cannot find native module 'ExpoWebBrowser'`, build a fresh APK with `npx eas-cli@latest build --platform android --profile development`. Install the new APK, then reconnect it to `npx expo start --dev-client`. The demo sign-in remains available while the older APK is installed.

Open **Continue with email** to reach Cognito’s hosted **Sign up** and **Sign in**. Cognito handles email confirmation for new accounts. Halo stores the access and refresh tokens in Android secure storage. Django receives the access token as a bearer token. Use **You → Sign out** to remove the session from Halo. Use an HTTPS API for deployed builds. Android development builds can use the emulator’s host address or a USB-reversed loopback address for Django.

## Walk through a trip

1. On Daybook as Maya, open **Plan journey**. Choose a travel mode, arrive-by time, grace time, and Circle, then tap **Start journey**.
2. Open **Trip details → Preview Circle update** to see the recipient view while staying signed in as Maya. Use **I’m safe** to check in immediately, or **Trip details → Advance to destination** to show the arrival prompt and confirm. Select **Done** to return to Daybook. Riya and Dev can also see the departure and arrival updates in **Inbox**.
3. When a trip becomes overdue, use Riya’s **Call Maya → Couldn’t reach them → Ask Dev to check**. Switch to Dev’s inbox to accept. A live call can use the native dialer when the sender has shared their number with that circle.

The local demo journey uses a simulated route, battery reading, and destination prompt. Sharing is updates-only by default. If Maya chooses to share the demo route, Circle members can see the illustration while the trip is active. Departure, deadline, arrival, and inbox updates use Django. The SOS screen can open the phone’s dialer for 112 in India. Halo does not dispatch or transfer location to emergency services.

## Test Android push on a phone

1. Build and install the updated development APK with `npx eas-cli@latest build --platform android --profile development`. Expo Go cannot receive Halo’s remote pushes.
2. Start Django and run `python manage.py run_worker` from the backend virtual environment. Set `EXPO_PUBLIC_HALO_API_URL` in `.env.local` to a Django address reachable from the phone, then run `npx expo start --dev-client`. For a USB-only setup with ADB, reverse ports `8000` and `8081` with `adb reverse tcp:8000 tcp:8000` and `adb reverse tcp:8081 tcp:8081`. Use `http://127.0.0.1:8000/api/v1` as the API URL, start Metro with `npx expo start --dev-client --localhost`, and open `http://127.0.0.1:8081` in the development client.
3. Open the development build, allow notifications, and select **You → Riya**. Keep the phone on Riya and use Maya in the web app to send a new **Flatmates** journey.
4. Tap Riya’s notification and verify that it opens Maya’s exact journey. Repeat with Halo in the background and after removing it from Recents. For an arrival check, tap **I’m home** as Maya and verify that the notification opens the same journey in its arrived state.

The Android installation belongs to the selected demo account. Switching profiles removes its previous registration. Use a second device or the web app to act as the sender while the receiving account stays selected on Android.

Halo 1.1 bundles four Android sounds for journey updates, safe confirmations, check-ins that need attention, and SOS. Install a fresh Android build and open it once with notifications enabled so it can register the new channels. A Metro refresh alone cannot install the sound files. Android controls per-channel sound, vibration, and interruption settings.

With Maya on web and Riya receiving on Android, try a departure, a safe arrival, an overdue journey, an SOS, and an SOS resolution. Check the sounds while Halo is open, in the background, and on the lock screen. For every event, tap the notification and confirm it opens the right journey or incident.

## Saved journeys

Daybook shows saved journeys as chips. **Start journey** starts the selected trip if its starting point and Circle are ready. **Edit** opens sharing in the planner. Use **+** or **All journeys → New journey** to plan a one-off trip. In **All journeys**, tap **Save** on a finished trip with a route to reuse it, or tap **Edit** on a saved journey to change its defaults. **Pin to Daybook** makes it the first trip offered. A saved **Current location** starting point is confirmed each time you plan it.

A new Android development build is needed for Expo Location. Halo asks for foreground permission when you use the location action. Location is used to choose a place. Starting a saved journey continues to send status updates to the selected Circle.

## Demo the SOS screens

After applying the backend migrations, run `python manage.py seed_demo` to give Maya two linked demo emergency contacts with fictional phone numbers. Open **Daybook → SOS**, then hold for two seconds. The five-second countdown accepts the demo PIN **1234** or **Send now**. A linked recipient can see the alert in **Inbox**. On Maya’s active screen, use **I’m safe, cancel with PIN** to close the incident.

**Edit** on the ready screen manages contacts and the device PIN. Halo takes one foreground location reading during SOS when location permission is already granted. The alert is submitted independently of the reading. A recipient can open the incident from an SOS push or from Inbox, see **Last known location** when available, and see changes while the screen is open. Running the backend worker with push enabled is required for Android SOS notifications.

**Call 112** opens the phone dialer. **Alert my contacts** lets the sender open the dialer or messaging app for a saved contact. A receiver can call the sender if the sender shared their number through a Circle or the receiver already saved a number under a contact linked to that sender. **Fake call** plays through an in-app simulation. A fresh Android build enables vibration on the standard hold action.

## API types

With the backend running at port 8000, run `npm run api:types` to regenerate `src/api-schema.ts`. Run `npm run typecheck` and `npm run lint` before submitting changes.
