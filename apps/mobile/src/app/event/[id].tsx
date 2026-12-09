import { Ionicons } from "@expo/vector-icons";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Location from "expo-location";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import MapView from "react-native-maps";
import { SafeAreaView } from "react-native-safe-area-context";
import { ActivityBadge, Button, Chip, Counts, IconButton } from "@/components/ui";
import { api, type SessionInput } from "@/lib/api";
import { activities, endsAt, formatWhen, hostTab, type ActivityType, type Session } from "@/lib/events";
import { keys, useMine } from "@/lib/queries";
import { color, darkMapStyle, radius, type } from "@/lib/theme";

const WEEK = 7 * 86_400_000;
const lengths = [60, 90, 120, 180];
const checkinRadii = [25, 40, 75, 100];

// "Host again" keeps the weekday and time, on its next date from now.
const nextOccurrence = (iso: string) => {
  const t = new Date(iso).getTime();
  return new Date(t + WEEK * Math.max(1, Math.ceil((Date.now() - t) / WEEK)));
};

const inAnHour = () => {
  const d = new Date(Date.now() + 3_600_000);
  d.setMinutes(0, 0, 0);
  return d;
};

export default function EventScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const mine = useMine();
  const isNew = id === "new";
  const source = mine.data?.find((s) => s.id === (isNew ? from : id));
  if (!isNew && !source) return <SafeAreaView style={styles.screen} />;
  if (!isNew && source && hostTab(source) === "past") return <PastEvent event={source} />;
  // Keyed so “Host again” (same screen, new params) starts from fresh state.
  return <EventForm key={`${id}-${from ?? ""}`} existing={isNew ? undefined : source} template={isNew ? source : undefined} />;
}

function EventForm({ existing, template }: { existing?: Session; template?: Session }) {
  const queryClient = useQueryClient();
  const base = existing ?? template;
  const [title, setTitle] = useState(base?.title ?? "");
  const [activity, setActivity] = useState<ActivityType>(base?.activity_type ?? "volleyball");
  const [when, setWhen] = useState(() => existing ? new Date(existing.scheduled_at) : template ? nextOccurrence(template.scheduled_at) : inAnHour());
  const [length, setLength] = useState(base?.duration_minutes ?? 120);
  const [weekly, setWeekly] = useState(base?.recurs_weekly ?? false);
  const [groupId, setGroupId] = useState<string | null>(base?.group_id ?? null);
  const [description, setDescription] = useState(base?.description ?? "");
  const [checkinRadius, setCheckinRadius] = useState(base?.checkin_radius_m ?? 40);
  const [anchor, setAnchor] = useState(base?.map_latitude !== undefined && base.map_longitude !== undefined
    ? { latitude: base.map_latitude, longitude: base.map_longitude } : null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = existing?.status === "live";

  const groups = useQuery({ queryKey: keys.groups(""), queryFn: () => api.groups().then((r) => r.groups) });
  const myGroups = (groups.data ?? []).filter((g) => g.is_member);

  useEffect(() => {
    if (anchor) return;
    Location.getForegroundPermissionsAsync()
      .then(({ granted }) => granted ? Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }) : null)
      .then((p) => p && setAnchor((a) => a ?? { latitude: p.coords.latitude, longitude: p.coords.longitude }))
      .catch(() => undefined);
    // Only for the first fix of a new event.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.mine }),
    queryClient.invalidateQueries({ queryKey: ["nearby"] }),
  ]);

  const save = useMutation({
    mutationFn: () => {
      const input: SessionInput = {
        title: title.trim(), activityType: activity, description: description.trim() || undefined,
        scheduledAt: when.toISOString(), durationMinutes: length, recursWeekly: weekly, groupId: groupId ?? undefined,
        // The pin was placed by hand, so it's exact; the shutoff zone stays generous.
        anchor: { ...anchor!, accuracyM: 0 },
        checkinRadiusM: checkinRadius, broadcastRadiusM: Math.max(150, checkinRadius), shutoffRadiusM: 300,
      };
      return existing ? api.updateSession(existing.id, input) : api.createSession(input);
    },
    onSuccess: async () => { await refresh(); router.back(); },
    onError: (e: Error) => setError(e.message),
  });

  const act = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: async () => { await refresh(); router.back(); },
    onError: (e: Error) => Alert.alert("That didn't work", e.message),
  });

  const submit = () => {
    if (title.trim().length < 3) return setError("Give it a name of at least 3 letters.");
    if (!anchor) return setError("Move the map to where it's happening.");
    if (!existing && when.getTime() + length * 60_000 < Date.now()) return setError("That time has already passed.");
    setError(null);
    save.mutate();
  };

  const confirmCancel = () => Alert.alert("Cancel this event?", "It disappears from the map and from everyone's plans.", [
    { text: "Keep it", style: "cancel" },
    { text: "Cancel event", style: "destructive", onPress: () => act.mutate(() => api.deleteSession(existing!.id)) },
  ]);

  const confirmEnd = () => Alert.alert("End this event now?", weekly ? "Next week's is scheduled automatically." : undefined, [
    { text: "Keep going", style: "cancel" },
    { text: "End event", style: "destructive", onPress: () => act.mutate(() => api.endSession(existing!.id)) },
  ]);

  const addHalfHour = () => {
    const left = Math.max(0, Math.round((endsAt(existing!) - Date.now()) / 60_000));
    act.mutate(() => api.setTimeLeft(existing!.id, Math.min(720, Math.max(15, left + 30))));
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.bar}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} />
        <Text style={type.heading}>{existing ? "Edit event" : template ? "Host again" : "New event"}</Text>
        <View style={{ width: 48 }} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
          {live ? <Text style={styles.liveNote}>Live now. Time and place are locked until it ends.</Text> : null}

          <Field label="Name">
            <TextInput value={title} onChangeText={setTitle} placeholder="Sunday beach volleyball" placeholderTextColor={color.muted}
              style={styles.input} maxLength={100} accessibilityLabel="Event name" />
          </Field>

          <Field label="Activity">
            <View style={styles.wrap}>
              {activities.map((a) => <Chip key={a.id} label={a.label} active={activity === a.id} onPress={() => setActivity(a.id)} />)}
            </View>
          </Field>

          {live ? null : (
            <>
              <Field label="When">
                <WhenPicker value={when} onChange={setWhen} />
              </Field>
              <Field label="Where">
                <View style={styles.mapFrame}>
                  {anchor ? (
                    <MapView
                      style={StyleSheet.absoluteFill}
                      initialRegion={{ ...anchor, latitudeDelta: 0.01, longitudeDelta: 0.01 }}
                      onRegionChangeComplete={(r) => setAnchor({ latitude: r.latitude, longitude: r.longitude })}
                      userInterfaceStyle="dark"
                      customMapStyle={Platform.OS === "android" ? darkMapStyle : undefined}
                      showsUserLocation
                    />
                  ) : <Text style={[type.meta, styles.mapWait]}>Finding your location…</Text>}
                  <View pointerEvents="none" style={styles.pin}>
                    <Ionicons name="location" size={40} color={color.accent} />
                  </View>
                </View>
                <Text style={type.meta}>Drag the map so the pin sits where people meet.</Text>
              </Field>
            </>
          )}

          <Field label="Length">
            <View style={styles.wrap}>
              {lengths.map((m) => <Chip key={m} label={`${m / 60} hr`} active={length === m} onPress={() => setLength(m)} />)}
            </View>
          </Field>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { fontWeight: "700" }]}>Repeats weekly</Text>
              <Text style={type.meta}>Next week’s appears as soon as this one ends.</Text>
            </View>
            <Switch value={weekly} onValueChange={setWeekly} trackColor={{ true: color.accent, false: color.raised }} accessibilityLabel="Repeats weekly" />
          </View>

          {myGroups.length ? (
            <Field label="Group">
              <View style={styles.wrap}>
                <Chip label="None" active={groupId === null} onPress={() => setGroupId(null)} />
                {myGroups.map((g) => <Chip key={g.id} label={g.name} active={groupId === g.id} onPress={() => setGroupId(g.id)} />)}
              </View>
              <Text style={type.meta}>Members get a push when it goes live, and see it highlighted.</Text>
            </Field>
          ) : null}

          <Field label="Details">
            <TextInput value={description} onChangeText={setDescription} placeholder="Bring a ball, we play to 21" placeholderTextColor={color.muted}
              style={[styles.input, styles.multiline]} multiline maxLength={500} accessibilityLabel="Details" />
          </Field>

          <Pressable accessibilityRole="button" onPress={() => setShowAdvanced((v) => !v)} style={styles.advancedToggle}>
            <Text style={[type.label, { color: color.muted }]}>Check-in distance</Text>
            <Ionicons name={showAdvanced ? "chevron-up" : "chevron-down"} size={18} color={color.muted} />
          </Pressable>
          {showAdvanced ? (
            <View style={styles.wrap}>
              {checkinRadii.map((m) => <Chip key={m} label={`${m} m`} active={checkinRadius === m} onPress={() => setCheckinRadius(m)} />)}
            </View>
          ) : null}

          {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={styles.footer}>
        {existing?.status === "scheduled" ? (
          <View style={styles.row}>
            <Button style={styles.grow} label="Start now" icon="radio-button-on" variant="secondary" busy={act.isPending} onPress={() => act.mutate(() => api.startSession(existing.id))} />
            <Button style={styles.grow} label="Cancel event" variant="danger" onPress={confirmCancel} />
          </View>
        ) : null}
        {live ? (
          <View style={styles.row}>
            <Button style={styles.grow} label="+30 min" icon="time" variant="secondary" busy={act.isPending} onPress={addHalfHour} />
            <Button style={styles.grow} label="End event" variant="danger" onPress={confirmEnd} />
          </View>
        ) : null}
        <Button label={existing ? "Save changes" : "Publish event"} busy={save.isPending} onPress={submit} />
      </View>
    </SafeAreaView>
  );
}

function PastEvent({ event }: { event: Session }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => api.deleteSession(event.id),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: keys.mine }); router.back(); },
  });
  const confirmDelete = () => Alert.alert("Delete this event?", "Its history and counts go with it.", [
    { text: "Keep it", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: () => remove.mutate() },
  ]);
  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.bar}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} />
        <View style={{ width: 48 }} />
      </View>
      <View style={styles.past}>
        <ActivityBadge activity={event.activity_type} size={72} />
        <Text style={[type.title, { textAlign: "center" }]}>{event.title}</Text>
        <Text style={type.meta}>{new Date(event.scheduled_at).toLocaleString(undefined, { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</Text>
        <Counts interested={event.heading_there_count} here={event.checked_in_count} />
      </View>
      <View style={styles.footer}>
        <Button label="Host again" icon="repeat" onPress={() => router.replace({ pathname: "/event/[id]", params: { id: "new", from: event.id } })} />
        <Button label="Delete" variant="danger" busy={remove.isPending} onPress={confirmDelete} />
      </View>
    </SafeAreaView>
  );
}

function WhenPicker({ value, onChange }: { value: Date; onChange: (d: Date) => void }) {
  if (Platform.OS === "ios") {
    return (
      <DateTimePicker value={value} mode="datetime" display="compact" minimumDate={new Date()} themeVariant="dark"
        accentColor={color.accent} onChange={(_, d) => d && onChange(d)} style={{ alignSelf: "flex-start" }} />
    );
  }
  // Android has no combined picker: date first, then time.
  const open = () => DateTimePickerAndroid.open({
    value, mode: "date", minimumDate: new Date(),
    onChange: (e, date) => e.type === "set" && date && DateTimePickerAndroid.open({
      value: date, mode: "time", onChange: (e2, time) => e2.type === "set" && time && onChange(time),
    }),
  });
  return <Chip label={formatWhen({ status: "scheduled", scheduled_at: value.toISOString(), duration_minutes: 0 })} icon="calendar" onPress={open} />;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={[type.label, { color: color.muted }]}>{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 8 },
  form: { paddingHorizontal: 20, paddingBottom: 32, gap: 24 },
  field: { gap: 10 },
  input: { ...type.body, backgroundColor: color.surface, borderRadius: radius.tile, paddingHorizontal: 16, minHeight: 52 },
  multiline: { minHeight: 96, paddingTop: 14, textAlignVertical: "top" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  mapFrame: { height: 220, borderRadius: radius.card, overflow: "hidden", backgroundColor: color.surface, alignItems: "center", justifyContent: "center" },
  mapWait: { textAlign: "center" },
  pin: { position: "absolute", top: "50%", left: "50%", marginLeft: -20, marginTop: -40 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: color.surface, borderRadius: radius.tile, padding: 16 },
  advancedToggle: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 },
  liveNote: { ...type.meta, color: color.accent },
  error: { color: color.danger, fontSize: 15 },
  footer: { paddingHorizontal: 20, paddingTop: 12, gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  row: { flexDirection: "row", gap: 10 },
  grow: { flex: 1 },
  past: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 24 },
});
