import { StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { DiscoverFeed } from "@/components/DiscoverFeed";
import { ScreenHeader } from "@/components/ui";
import { color } from "@/lib/theme";

export default function DiscoverScreen() {
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Discover" />
      <DiscoverFeed />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: color.bg } });
