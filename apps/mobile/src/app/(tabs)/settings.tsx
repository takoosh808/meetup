import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Row, ScreenHeader } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { askForAutoCheckin, openSettings } from "@/lib/checkin";
import { enablePush } from "@/lib/push";
import { color, radius, type } from "@/lib/theme";

export default function SettingsScreen() {
  const { user, signOut } = useAuth();
  const [autoCheckin, setAutoCheckin] = useState<boolean | null>(null);

  // Re-read on focus: the user may have just changed it in iOS Settings.
  useFocusEffect(useCallback(() => {
    Location.getBackgroundPermissionsAsync().then((p) => setAutoCheckin(p.granted)).catch(() => setAutoCheckin(false));
  }, []));

  const turnOnCheckin = async () => {
    const granted = await askForAutoCheckin();
    if (!granted) openSettings();
    setAutoCheckin(granted);
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Settings" />
      <ScrollView contentContainerStyle={styles.body}>
        {user ? (
          <View style={styles.me}>
            <View style={styles.avatar}><Text style={styles.avatarText}>{user.displayName.slice(0, 1).toUpperCase()}</Text></View>
            <Text style={type.heading}>{user.displayName}</Text>
            <Text style={type.meta}>{user.email}</Text>
          </View>
        ) : (
          <View style={styles.guest}>
            <Text style={type.heading}>You’re browsing as a guest</Text>
            <Text style={type.meta}>Sign in to say you’re going, host games, join groups and get checked in automatically.</Text>
            <Button label="Sign in or create account" icon="person" onPress={() => router.push("/sign-in")} />
          </View>
        )}

        {user ? (
          <>
            <Row
              title="Automatic check-in"
              subtitle={autoCheckin ? "On: you’re counted when you arrive" : "Off: open the app at the event to check in"}
              leading={<Ionicons name="location" size={24} color={autoCheckin ? color.accent : color.muted} />}
              trailing={autoCheckin === false ? <Button label="Turn on" variant="secondary" onPress={turnOnCheckin} /> : undefined}
            />
            <Row
              title="Live alerts"
              subtitle="Pushes when your groups and events go live"
              leading={<Ionicons name="notifications" size={24} color={color.muted} />}
              trailing={<Button label="Allow" variant="secondary" onPress={() => enablePush().catch(() => undefined)} />}
            />
            <View style={styles.signOut}>
              <Button label="Sign out" variant="secondary" onPress={signOut} />
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingBottom: 40 },
  me: { alignItems: "center", gap: 6, paddingVertical: 20 },
  avatar: { width: 88, height: 88, borderRadius: 44, backgroundColor: color.accentSoft, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  avatarText: { color: color.accent, fontSize: 36, fontWeight: "800" },
  guest: { marginHorizontal: 20, padding: 20, gap: 10, backgroundColor: color.surface, borderRadius: radius.card },
  signOut: { padding: 20 },
});
