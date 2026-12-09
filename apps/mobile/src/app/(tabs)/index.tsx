import BottomSheet, { BottomSheetFlatList, BottomSheetModal, BottomSheetView } from "@gorhom/bottom-sheet";
import * as Location from "expo-location";
import { router } from "expo-router";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import MapView, { type Region } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EventCard } from "@/components/EventCard";
import { EventMarker } from "@/components/EventMarker";
import { Button, Chip, Empty, IconButton, SearchField } from "@/components/ui";
import { activeFilterCount, activities, activityLabel, defaultFilters, filterEvents, rankEvents, searchRadiusM, type EventFilters, type Session } from "@/lib/events";
import { useRequireUser } from "@/lib/auth";
import { useNearby, useToggleGoing } from "@/lib/queries";
import { color, darkMapStyle, radius, type } from "@/lib/theme";

// Until we know where you are: a neutral continental view, never a fake city.
const FALLBACK: Region = { latitude: 39.5, longitude: -98.35, latitudeDelta: 30, longitudeDelta: 30 };
const SNAP_POINTS = ["16%", "50%", "90%"];
const interestedSteps = [0, 5, 10, 25];
const hereSteps = [0, 1, 5, 10];

export default function ExploreScreen() {
  const insets = useSafeAreaInsets();
  const map = useRef<MapView>(null);
  const sheet = useRef<BottomSheet>(null);
  const filterSheet = useRef<BottomSheetModal>(null);
  const [region, setRegion] = useState<Region | null>(null);
  const [filters, setFilters] = useState<EventFilters>(defaultFilters);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Typing stays instant; filtering hundreds of markers can lag a frame behind.
  const search = useDeferredValue(filters.search);

  useEffect(() => {
    (async () => {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) return setRegion(FALLBACK);
      const p = (await Location.getLastKnownPositionAsync()) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
      const here = { latitude: p.coords.latitude, longitude: p.coords.longitude, latitudeDelta: 0.06, longitudeDelta: 0.06 };
      setRegion(here);
      map.current?.animateToRegion(here, 400);
    })().catch(() => setRegion(FALLBACK));
  }, []);

  const nearby = useNearby(region, searchRadiusM(region?.latitudeDelta ?? 0.06));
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
    map.current?.animateToRegion({ latitude: p.coords.latitude, longitude: p.coords.longitude, latitudeDelta: 0.06, longitudeDelta: 0.06 }, 400);
  };

  return (
    <View style={styles.screen}>
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        initialRegion={FALLBACK}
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
          <Chip label="My groups" icon="star" active={filters.myGroupsOnly} onPress={() => update("myGroupsOnly", !filters.myGroupsOnly)} />
          <Chip label="Live now" icon="radio-button-on" active={filters.liveOnly} onPress={() => update("liveOnly", !filters.liveOnly)} />
          <Chip label={filters.activity === "all" ? "Activity" : activityLabel(filters.activity)} caret active={filters.activity !== "all"} onPress={() => filterSheet.current?.present()} />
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
          <FilterGroup title="Activity">
            <Chip label="All" active={filters.activity === "all"} onPress={() => update("activity", "all")} />
            {activities.map((a) => (
              <Chip key={a.id} label={a.label} active={filters.activity === a.id} onPress={() => update("activity", a.id)} />
            ))}
          </FilterGroup>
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
