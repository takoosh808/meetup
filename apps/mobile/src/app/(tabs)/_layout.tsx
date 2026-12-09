import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import type { ComponentProps } from "react";
import { StyleSheet, View } from "react-native";
import { useLocationTracking } from "@/lib/queries";
import { color, tabBar } from "@/lib/theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

// The reference's tab bar: plain icons, the active one sits on a soft pill.
const icon = (name: IconName, active: IconName) =>
  function TabIcon({ focused }: { focused: boolean }) {
    return (
      <View style={[styles.pill, focused && styles.pillActive]}>
        <Ionicons name={focused ? active : name} size={26} color={color.text} />
      </View>
    );
  };

export default function TabsLayout() {
  useLocationTracking();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarShowLabel: false,
        tabBarStyle: tabBar,
        sceneStyle: { backgroundColor: color.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Explore", tabBarAccessibilityLabel: "Explore", tabBarIcon: icon("search-outline", "search") }} />
      <Tabs.Screen name="hosting" options={{ title: "Hosting", tabBarAccessibilityLabel: "Hosting", tabBarIcon: icon("calendar-outline", "calendar") }} />
      <Tabs.Screen name="discover" options={{ title: "Discover", tabBarAccessibilityLabel: "Discover", tabBarIcon: icon("megaphone-outline", "megaphone") }} />
      <Tabs.Screen name="groups" options={{ title: "Groups", tabBarAccessibilityLabel: "Groups and friends", tabBarIcon: icon("people-outline", "people") }} />
      <Tabs.Screen name="settings" options={{ title: "Settings", tabBarAccessibilityLabel: "Settings", tabBarIcon: icon("settings-outline", "settings") }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  pill: { width: 64, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  pillActive: { backgroundColor: color.raised },
});
