# Developing the iOS app

The app is Expo / React Native in `apps/mobile`. The web app is no longer part of development; it stays only for the production admin panel.

## Local loop (seconds per change)

```bash
docker compose up          # Postgres + API on :4000
cd apps/mobile
npm install
npm start                  # scan the QR code with the Expo Go app on your iPhone
```

Phone and PC must be on the same Wi-Fi. The app finds the API on your PC by itself. If it can't, open `http://<your PC's IP>:4000/health` in Safari on the phone: when that fails, Windows Firewall is blocking port 4000.

Expo Go runs everything except **background check-in (geofencing)** and **push notifications**. Test those on TestFlight.

## TestFlight (about 20 minutes per build)

One-time setup:

1. In Apple Developer, enable **Push Notifications** on the identifier `com.meetup.community`. Background location needs no capability.
2. Push only: create a free Expo account, then in `apps/mobile` run `npx eas-cli@latest init`. This writes the project id into `app.json`. Then run `npx eas-cli@latest credentials`, pick iOS, and upload an APNs key. Expo's push service delivers through that key.
3. Make sure the API at `EXPO_PUBLIC_API_URL` in `codemagic.yaml` is running this branch's code. The app calls `/sessions/going` and the other new endpoints.

Each build: in Codemagic, start **Meetup iOS TestFlight** on branch `mobile-react-native`. It installs the app, generates the iOS project, signs it, numbers the build and uploads it. The build shows up in the TestFlight app on your phone once Apple finishes processing, usually 5–15 minutes.

To build on every push instead, uncomment `triggering` in `codemagic.yaml`. Each build costs macOS minutes.

## What to test on a real device

- Tap **I'm going** on an event and choose **Always** for location. Close the app and walk into the event. You should show up as **here** without opening the app.
- Join a group, have someone start one of its events, and check that the push arrives.
- Host an event and start it. Walk past the shutoff distance and confirm it ends, but only after you'd arrived first.
