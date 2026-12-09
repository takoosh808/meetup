import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import type { ComponentProps } from "react";
import { StyleSheet, View } from "react-native";
import { useLocationTracking } from "@/lib/queries";
import { color } from "@/lib/theme";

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
        tabBarStyle: styles.bar,
        sceneStyle: { backgroundColor: color.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Explore", tabBarAccessibilityLabel: "Explore", tabBarIcon: icon("search-outline", "search") }} />
      <Tabs.Screen name="hosting" options={{ title: "Hosting", tabBarAccessibilityLabel: "Hosting", tabBarIcon: icon("calendar-outline", "calendar") }} />
      <Tabs.Screen name="groups" options={{ title: "Groups", tabBarAccessibilityLabel: "Groups and friends", tabBarIcon: icon("people-outline", "people") }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarAccessibilityLabel: "Profile", tabBarIcon: icon("person-circle-outline", "person-circle") }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: color.bg, borderTopColor: color.line, height: 88, paddingTop: 10 },
  pill: { width: 64, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  pillActive: { backgroundColor: color.raised },
});
