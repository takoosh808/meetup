// Registers the geofence task before anything renders, so the OS can wake the app into it.
import "@/lib/checkin";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { AppState, LogBox } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { AuthProvider } from "@/lib/auth";
import { color } from "@/lib/theme";

// shortcut: @gorhom/bottom-sheet 5.2.14 (latest) passes deps to Reanimated 4's useAnimatedReaction,
// which only warns on native; drop this line once a bottom-sheet release fixes it.
LogBox.ignoreLogs(["Dependencies should only be used on the web"]);

// Polling pauses while the app is in the background: no requests nobody sees.
function useAppFocus() {
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => focusManager.setFocused(state === "active"));
    return () => sub.remove();
  }, []);
}

// No sign-in wall: guests land on the map; actions that need an account open the sign-in sheet.
function Routes() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="event/[id]" options={{ presentation: "modal" }} />
      <Stack.Screen name="group/[id]" options={{ presentation: "modal" }} />
      <Stack.Screen name="sign-in" options={{ presentation: "modal" }} />
      <Stack.Screen name="post/new" options={{ presentation: "modal" }} />
      <Stack.Screen name="person/[id]" options={{ presentation: "modal" }} />
    </Stack>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1 } } }));
  useAppFocus();
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: color.bg }}>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <BottomSheetModalProvider>
            <StatusBar style="light" />
            <Routes />
          </BottomSheetModalProvider>
        </AuthProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
