import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { Alert, Linking } from "react-native";
import { api, type GoingSession } from "./api";

const GEOFENCE_TASK = "meetup-checkin-geofence";
// iOS monitors at most 20 regions per app; leave headroom for the system.
const MAX_REGIONS = 18;
// Below ~100m iOS geofences fire late or not at all; the server still enforces the real radius.
const MIN_REGION_M = 100;

// Must run at module scope (imported by the root layout) so the OS can wake it with the app closed.
TaskManager.defineTask<{ eventType: Location.GeofencingEventType; region: Location.LocationRegion }>(
  GEOFENCE_TASK,
  async ({ data, error }) => {
    if (error || !data?.region.identifier) return;
    try {
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      await api.sendLocation(data.region.identifier, toLocation(position));
    } catch {
      // Not going anymore or offline: the next geofence event or app open retries.
    }
  }
);

export const toLocation = (p: Location.LocationObject) => ({
  latitude: p.coords.latitude,
  longitude: p.coords.longitude,
  accuracyM: Math.min(p.coords.accuracy ?? 0, 500),
});

// Registers one region per event you're going to. Safe to call often: it replaces the set.
export async function syncGeofences(going: GoingSession[]) {
  const { granted } = await Location.getBackgroundPermissionsAsync();
  if (!granted) return;
  const regions = going.slice(0, MAX_REGIONS).map((s) => ({
    identifier: s.id,
    latitude: s.latitude,
    longitude: s.longitude,
    radius: Math.max(s.checkin_radius_m, MIN_REGION_M),
    notifyOnEnter: true,
    notifyOnExit: true,
  }));
  if (regions.length === 0) return stopCheckins();
  await Location.startGeofencingAsync(GEOFENCE_TASK, regions);
}

export async function stopCheckins() {
  if (await Location.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false)) {
    await Location.stopGeofencingAsync(GEOFENCE_TASK);
  }
}

// Asked in context (the first time you tap "I'm going"), never on launch.
export async function askForAutoCheckin(): Promise<boolean> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) return false;
  const bg = await Location.getBackgroundPermissionsAsync();
  if (bg.granted) return true;
  if (!bg.canAskAgain) return false;
  return new Promise((resolve) => {
    Alert.alert(
      "Check in automatically?",
      "Choose “Always” and you're counted as here the moment you arrive, even with the app closed.",
      [
        { text: "Not now", style: "cancel", onPress: () => resolve(false) },
        { text: "Continue", onPress: () => Location.requestBackgroundPermissionsAsync().then((r) => resolve(r.granted)) },
      ]
    );
  });
}

export const openSettings = () => Linking.openSettings();
