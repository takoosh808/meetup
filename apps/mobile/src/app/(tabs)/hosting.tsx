import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useDeferredValue, useMemo, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ActivityBadge, Button, Chip, Empty, IconButton, Row, ScreenHeader, SearchField } from "@/components/ui";
import { describeRepeat, formatWhen, splitHosted, type HostTab, type Session } from "@/lib/events";
import { useAuth } from "@/lib/auth";
import { useMine } from "@/lib/queries";
import { color } from "@/lib/theme";

const tabs: { id: HostTab; label: string }[] = [
  { id: "now", label: "Now" },
  { id: "upcoming", label: "Upcoming" },
  { id: "past", label: "Past" },
];

function subtitle(s: Session, tab: HostTab) {
  const counts = `${s.heading_there_count ?? 0} interested · ${s.checked_in_count ?? 0} here`;
  if (tab === "now") return `${formatWhen(s)} · ${counts}`;
  if (tab === "upcoming") return `${[formatWhen(s), describeRepeat(s)].filter(Boolean).join(" · ")} · ${s.heading_there_count ?? 0} interested`;
  return `${new Date(s.scheduled_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · ${s.checked_in_count ?? 0} came`;
}

const emptyCopy: Record<HostTab, { title: string; body: string }> = {
  now: { title: "Nothing live", body: "Start an upcoming event when you get there, and people nearby see it right away." },
  upcoming: { title: "Nothing planned", body: "Plan a game for later, or set one to repeat daily, weekly or monthly." },
  past: { title: "No past events", body: "Events you've hosted land here, ready to run again." },
};

export default function HostingScreen() {
  const { user } = useAuth();
  if (!user) {
    return (
      <SafeAreaView style={styles.screen} edges={["top"]}>
        <ScreenHeader title="Hosting" />
        <Empty
          title="Host your own games"
          body="Put a game on the map in a few taps, repeat it weekly, and see who’s coming and who’s there."
          action={<Button label="Sign in to host" icon="person" onPress={() => router.push("/sign-in")} />}
        />
      </SafeAreaView>
    );
  }
  return <HostingList />;
}

function HostingList() {
  const mine = useMine();
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search).trim().toLowerCase();
  const split = useMemo(() => splitHosted(mine.data ?? []), [mine.data]);
  // Open on whatever is live; otherwise what's coming up.
  const [tab, setTab] = useState<HostTab | null>(null);
  const current = tab ?? (split.now.length ? "now" : "upcoming");
  const rows = query ? split[current].filter((s) => s.title.toLowerCase().includes(query)) : split[current];

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader
        title="Hosting"
        count={split.now.length + split.upcoming.length}
        action={<IconButton icon="add" label="New event" onPress={() => router.push("/event/new")} />}
      />
      <View style={styles.controls}>
        <SearchField value={search} onChangeText={setSearch} placeholder="Search your events" />
        <View style={styles.tabs}>
          {tabs.map((t) => (
            <Chip key={t.id} label={`${t.label}${split[t.id].length ? ` ${split[t.id].length}` : ""}`} active={current === t.id} onPress={() => setTab(t.id)} />
          ))}
        </View>
      </View>
      <FlatList
        data={rows}
        keyExtractor={(s) => s.id}
        refreshControl={<RefreshControl refreshing={mine.isRefetching} onRefresh={() => void mine.refetch()} tintColor={color.muted} />}
        renderItem={({ item }) => (
          <Row
            title={item.title}
            subtitle={subtitle(item, current)}
            leading={<ActivityBadge activity={item.activity_type} highlighted={item.status === "live"} />}
            trailing={<Ionicons name="chevron-forward" size={20} color={color.muted} />}
            onPress={() => router.push({ pathname: "/event/[id]", params: { id: item.id } })}
          />
        )}
        ListEmptyComponent={mine.isLoading ? undefined : (
          <Empty
            {...(query ? { title: "No matches", body: `Nothing called “${search}” here.` } : emptyCopy[current])}
            action={current === "past" || query ? undefined : <Button label="Plan an event" icon="add" onPress={() => router.push("/event/new")} />}
          />
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  controls: { paddingHorizontal: 20, gap: 14, paddingBottom: 8 },
  tabs: { flexDirection: "row", gap: 10 },
});
