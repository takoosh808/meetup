import BottomSheet, { BottomSheetFlatList, BottomSheetModal, BottomSheetView } from "@gorhom/bottom-sheet";
import * as Location from "expo-location";
import { router, useNavigation } from "expo-router";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import MapView, { type Region } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EventCard } from "@/components/EventCard";
import { EventMarker } from "@/components/EventMarker";
import { Loader } from "@/components/Loader";
import { ActivityPicker, Button, Chip, Empty, IconButton, SearchField } from "@/components/ui";
import { activeFilterCount, activityLabel, dayKey, defaultFilters, filterEvents, rankEvents, searchRadiusM, timeFrames, type EventFilters, type Session, type TimeFrame } from "@/lib/events";
import { useRequireUser } from "@/lib/auth";
import { useNearby, useToggleGoing } from "@/lib/queries";
import { color, darkMapStyle, radius, tabBar, type } from "@/lib/theme";

// Until we know where you are: a neutral continental view, never a fake city.
const FALLBACK: Region = { latitude: 39.5, longitude: -98.35, latitudeDelta: 30, longitudeDelta: 30 };
// About one town across.
const CITY = 0.15;
const SNAP_POINTS = ["16%", "50%", "90%"];
const interestedSteps = [0, 5, 10, 25];
const hereSteps = [0, 1, 5, 10];
const frames = Object.entries(timeFrames) as [Exclude<TimeFrame, "any">, { label: string }][];

// Today plus the next six days, as filter chips.
function nextDays() {
  const today = new Date();
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    const label = i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
    return { key: dayKey(d), label };
  });
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function locate(): Promise<Region | null> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return null;
  const p = (await Location.getLastKnownPositionAsync()) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
  return { latitude: p.coords.latitude, longitude: p.coords.longitude, latitudeDelta: CITY, longitudeDelta: CITY };
}

export default function ExploreScreen() {
  const insets = useSafeAreaInsets();
  const map = useRef<MapView>(null);
  const sheet = useRef<BottomSheet>(null);
  const filterSheet = useRef<BottomSheetModal>(null);
  const whenSheet = useRef<BottomSheetModal>(null);
  const [days] = useState(nextDays);
  // The map mounts at your town, not a continent view that then zooms.
  const [start, setStart] = useState<Region | null>(null);
  const [region, setRegion] = useState<Region | null>(null);
  const [filters, setFilters] = useState<EventFilters>(defaultFilters);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Typing stays instant; filtering hundreds of markers can lag a frame behind.
  const search = useDeferredValue(filters.search);

  useEffect(() => {
    let shown = false;
    const show = (r: Region | null) => {
      if (!shown) { shown = true; setStart(r ?? FALLBACK); setRegion(r ?? FALLBACK); }
      else if (r) map.current?.animateToRegion(r, 400);
    };
    // A slow GPS fix shouldn't hold the app: open on the fallback after 6s and move when the fix lands.
    const timer = setTimeout(() => show(null), 6000);
    // The loader plays at least one full morph so it never just flickers.
    Promise.all([locate(), wait(1100)]).then(([r]) => show(r)).catch(() => show(null)).finally(() => clearTimeout(timer));
    return () => clearTimeout(timer);
  }, []);

  const navigation = useNavigation();
  useEffect(() => {
    navigation.setOptions({ tabBarStyle: start ? tabBar : { display: "none" } });
  }, [navigation, start]);

  const nearby = useNearby(region, searchRadiusM(region?.latitudeDelta ?? CITY));
  const toggleGoing = useToggleGoing();
  const events = useMemo(
    () => rankEvents(filterEvents(nearby.data ?? [], { ...filters, search })),
    [nearby.data, filters, search]
  );
  const selected = events.find((e) => e.id === selectedId) ?? null;
  const list = selected ? events.filter((e) => e.id !== selected.id) : events;
  const liveCount = events.filter((e) => e.status === "live").length;
  const filterCount = activeFilterCount(filters);

  const update = useCallback(<K extends keyof EventFilters>(key: K, value: EventFilters[K]) => {
    setFilters((current) => ({ ...current, [key]: value }));
  }, []);

  const selectEvent = useCallback((id: string) => {
    setSelectedId(id);
    sheet.current?.snapToIndex(1);
  }, []);

  const requireUser = useRequireUser();
  const onGoing = useMemo(() => requireUser((event: Session) => toggleGoing.mutate(event)), [requireUser, toggleGoing]);

  const recenter = async () => {
    const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    map.current?.animateToRegion({ latitude: p.coords.latitude, longitude: p.coords.longitude, latitudeDelta: CITY, longitudeDelta: CITY }, 400);
  };

  if (!start) return <Loader />;

  const activityChip = filters.activity !== "all" ? activityLabel(filters.activity)
    : filters.setting === "outdoor" ? "Outdoor" : filters.setting === "indoor" ? "Indoor" : "Activity";
  const whenChip = [days.find((d) => d.key === filters.day)?.label, filters.timeFrame !== "any" && timeFrames[filters.timeFrame].label]
    .filter(Boolean).join(" · ") || "Any time";

  return (
    <View style={styles.screen}>
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        initialRegion={start}
        onRegionChangeComplete={setRegion}
        onPress={() => setSelectedId(null)}
        showsUserLocation
        showsMyLocationButton={false}
        showsPointsOfInterests={false}
        userInterfaceStyle="dark"
        customMapStyle={Platform.OS === "android" ? darkMapStyle : undefined}
        mapPadding={{ top: insets.top + 130, bottom: 120, left: 0, right: 0 }}
      >
        {events.map((event) => (
          <EventMarker key={event.id} event={event} selected={event.id === selectedId} onPress={selectEvent} />
        ))}
      </MapView>

      <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <SearchField value={filters.search} onChangeText={(v) => update("search", v)} placeholder="Search events" style={styles.shadow} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
          <View>
            <IconButton icon="options" label={`Filters${filterCount ? `, ${filterCount} on` : ""}`} active={filterCount > 0} onPress={() => filterSheet.current?.present()} />
            {filterCount ? <Text style={styles.badge}>{filterCount}</Text> : null}
          </View>
          <Chip label={whenChip} icon="calendar" caret active={filters.day !== null || filters.timeFrame !== "any"} onPress={() => whenSheet.current?.present()} />
          <Chip label="My groups" icon="star" active={filters.myGroupsOnly} onPress={() => update("myGroupsOnly", !filters.myGroupsOnly)} />
          <Chip label="Live now" icon="radio-button-on" active={filters.liveOnly} onPress={() => update("liveOnly", !filters.liveOnly)} />
          <Chip label={activityChip} caret active={filters.setting !== "all"} onPress={() => filterSheet.current?.present()} />
        </ScrollView>
        <IconButton icon="locate" label="Show my location" onPress={() => recenter().catch(() => undefined)} style={[styles.locate, styles.shadow]} />
      </View>

      <BottomSheet
        ref={sheet}
        snapPoints={SNAP_POINTS}
        index={0}
        backgroundStyle={styles.sheet}
        handleIndicatorStyle={styles.handle}
        enableDynamicSizing={false}
      >
        <BottomSheetFlatList
          data={list}
          keyExtractor={(e: Session) => e.id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={Gap}
          ListHeaderComponent={
            <View style={styles.listHeader}>
              <View style={styles.sheetTitle}>
                <Text style={type.heading}>Happening near you</Text>
                <Text style={styles.sheetMeta}>
                  {nearby.isLoading ? "Looking around…" : `${events.length} events · ${liveCount} live now`}
                </Text>
              </View>
              {selected ? <EventCard event={selected} onToggleGoing={onGoing} onClose={() => setSelectedId(null)} /> : null}
            </View>
          }
          ListEmptyComponent={
            nearby.isLoading || selected ? undefined : (
              <Empty
                title={filterCount || filters.search ? "No events match" : "Nothing here yet"}
                body={filterCount || filters.search ? "Loosen a filter or move the map." : "Be the first: start a game and people nearby will see it."}
                action={filterCount || filters.search
                  ? <Button label="Clear filters" variant="secondary" onPress={() => setFilters(defaultFilters)} />
                  : <Button label="Host an event" icon="add" onPress={requireUser(() => router.push("/event/new"))} />}
              />
            )
          }
          renderItem={({ item }: { item: Session }) => <EventCard event={item} onToggleGoing={onGoing} />}
        />
      </BottomSheet>

      <BottomSheetModal ref={filterSheet} backgroundStyle={styles.sheet} handleIndicatorStyle={styles.handle}>
        <BottomSheetView style={[styles.filters, { paddingBottom: insets.bottom + 16 }]}>
          <Text style={type.heading}>Filters</Text>
          <View style={styles.filterGroup}>
            <Text style={[type.label, { color: color.muted }]}>Activity</Text>
            <ActivityPicker setting={filters.setting} activity={filters.activity} anyLabel="Any"
              onChange={(setting, activity) => setFilters((f) => ({ ...f, setting, activity }))} />
          </View>
          <FilterGroup title="Interested">
            {interestedSteps.map((n) => (
              <Chip key={n} label={n ? `${n}+` : "Any"} active={filters.minInterested === n} onPress={() => update("minInterested", n)} />
            ))}
          </FilterGroup>
          <FilterGroup title="Here now">
            {hereSteps.map((n) => (
              <Chip key={n} label={n ? `${n}+` : "Any"} active={filters.minHere === n} onPress={() => update("minHere", n)} />
            ))}
          </FilterGroup>
          <View style={styles.filterActions}>
            <Button label="Reset" variant="secondary" onPress={() => setFilters((f) => ({ ...defaultFilters, search: f.search }))} />
            <Button style={styles.grow} label={`Show ${events.length} events`} onPress={() => filterSheet.current?.dismiss()} />
          </View>
        </BottomSheetView>
      </BottomSheetModal>

      <BottomSheetModal ref={whenSheet} backgroundStyle={styles.sheet} handleIndicatorStyle={styles.handle}>
        <BottomSheetView style={[styles.filters, { paddingBottom: insets.bottom + 16 }]}>
          <Text style={type.heading}>When</Text>
          <FilterGroup title="Day">
            <Chip label="Any day" active={filters.day === null} onPress={() => update("day", null)} />
            {days.map((d) => <Chip key={d.key} label={d.label} active={filters.day === d.key} onPress={() => update("day", d.key)} />)}
          </FilterGroup>
          <FilterGroup title="Time of day">
            <Chip label="Any time" active={filters.timeFrame === "any"} onPress={() => update("timeFrame", "any")} />
            {frames.map(([id, f]) => <Chip key={id} label={f.label} active={filters.timeFrame === id} onPress={() => update("timeFrame", id)} />)}
          </FilterGroup>
          <View style={styles.filterActions}>
            <Button label="Reset" variant="secondary" onPress={() => setFilters((f) => ({ ...f, day: null, timeFrame: "any" }))} />
            <Button style={styles.grow} label={`Show ${events.length} events`} onPress={() => whenSheet.current?.dismiss()} />
          </View>
        </BottomSheetView>
      </BottomSheetModal>
    </View>
  );
}

const Gap = () => <View style={{ height: 12 }} />;

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.filterGroup}>
      <Text style={[type.label, { color: color.muted }]}>{title}</Text>
      <View style={styles.wrap}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  top: { position: "absolute", left: 0, right: 0, paddingHorizontal: 16, gap: 12 },
  chips: { gap: 10, paddingRight: 16 },
  badge: { position: "absolute", top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: color.accent, color: color.onAccent, fontSize: 12, fontWeight: "800", textAlign: "center", lineHeight: 20, overflow: "hidden" },
  locate: { alignSelf: "flex-end" },
  shadow: { shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  sheet: { backgroundColor: color.bg, borderRadius: radius.card + 6 },
  handle: { backgroundColor: color.raised, width: 44 },
  list: { paddingHorizontal: 16, paddingBottom: 40 },
  listHeader: { gap: 16, paddingBottom: 12 },
  sheetTitle: { gap: 2, paddingTop: 4 },
  sheetMeta: { ...type.label, color: color.muted, fontSize: 12 },
  filters: { paddingHorizontal: 20, gap: 22 },
  filterGroup: { gap: 10 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  filterActions: { flexDirection: "row", gap: 10 },
  grow: { flex: 1 },
});
