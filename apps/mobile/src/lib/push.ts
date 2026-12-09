import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { api } from "./api";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

// Asked in context (joining a group or going to an event), never on launch.
export async function enablePush(): Promise<boolean> {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  // Simulators can't receive pushes, and tokens need an EAS project (run `eas init` once).
  if (!Device.isDevice || !projectId) return false;
  if (Platform.OS === "android") {
    // eslint-disable-next-line import/namespace -- re-exported from a types module the lint resolver can't follow; tsc checks it
    await Notifications.setNotificationChannelAsync("default", { name: "Events", importance: Notifications.AndroidImportance.HIGH });
  }
  const current = await Notifications.getPermissionsAsync();
  const { granted } = current.granted ? current : await Notifications.requestPermissionsAsync();
  if (!granted) return false;
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  await api.registerPushToken(data);
  return true;
}
