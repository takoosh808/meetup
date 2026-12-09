import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ActivityBadge, ActivityPicker, Button, IconButton, Row } from "@/components/ui";
import { api, type Group } from "@/lib/api";
import { useRequireUser } from "@/lib/auth";
import { activityLabel, formatWhen, type ActivityType, type Setting } from "@/lib/events";
import { keys } from "@/lib/queries";
import { enablePush } from "@/lib/push";
import { color, field, radius, type } from "@/lib/theme";

export default function GroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.bar}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} />
      </View>
      {id === "new" ? <NewGroup /> : <GroupDetail id={id} />}
    </SafeAreaView>
  );
}

function GroupDetail({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const requireUser = useRequireUser();
  // The list is already cached from the Groups tab; this reads it, not the network.
  const groups = useQuery({ queryKey: keys.groups(""), queryFn: () => api.groups().then((r) => r.groups) });
  const cached = queryClient.getQueriesData<Group[]>({ queryKey: ["groups"] }).flatMap(([, list]) => list ?? []);
  const group = groups.data?.find((g) => g.id === id) ?? cached.find((g) => g.id === id);
  const events = useQuery({ queryKey: ["group-events", id], queryFn: () => api.groupEvents(id).then((r) => r.events) });

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ["groups"] }),
    queryClient.invalidateQueries({ queryKey: ["nearby"] }),
  ]);
  const membership = useMutation({
    mutationFn: async (join: boolean) => {
      if (!join) return api.leaveGroup(id);
      await api.joinGroup(id);
      // Joining defaults to priority alerts: that's why people join.
      await api.setGroupPriority(id, true);
      enablePush().catch(() => undefined);
    },
    onSuccess: refresh,
  });
  const priority = useMutation({ mutationFn: (on: boolean) => api.setGroupPriority(id, on), onSuccess: refresh });

  if (!group) return null;
  const owner = group.role === "owner";

  return (
    <>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.hero}>
          <ActivityBadge activity={group.activity_type} size={88} highlighted={group.is_member} />
          <Text style={[type.title, styles.center]}>{group.name}</Text>
          <Text style={type.meta}>{group.member_count} members · {activityLabel(group.activity_type)} · Run by {group.owner_name}</Text>
        </View>
        {group.description ? <Text style={type.body}>{group.description}</Text> : null}

        {group.is_member ? (
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { fontWeight: "700" }]}>Priority alerts</Text>
              <Text style={type.meta}>A push the moment one of this group’s events goes live.</Text>
            </View>
            <Switch value={(priority.isPending ? priority.variables : undefined) ?? group.priority_updates} onValueChange={(on) => priority.mutate(on)}
              trackColor={{ true: color.accent, false: color.raised }} accessibilityLabel="Priority alerts" />
          </View>
        ) : null}

        <Text style={[type.label, { color: color.muted }]}>Upcoming</Text>
        {events.data?.length ? events.data.map((e) => (
          <Row key={e.id} title={e.title} subtitle={formatWhen({ status: e.status as "live", scheduled_at: e.scheduled_at, duration_minutes: e.duration_minutes })}
            leading={<ActivityBadge activity={e.activity_type} highlighted={e.status === "live"} />} />
        )) : <Text style={type.meta}>Nothing on the calendar yet.</Text>}
      </ScrollView>
      <View style={styles.footer}>
        {owner ? (
          <Button label="Plan a group event" icon="add" onPress={() => router.replace("/event/new")} />
        ) : group.is_member ? (
          <Button label="Leave group" variant="secondary" busy={membership.isPending} onPress={() => membership.mutate(false)} />
        ) : (
          <Button label="Join group" icon="star" busy={membership.isPending} onPress={requireUser(() => membership.mutate(true))} />
        )}
      </View>
    </>
  );
}

function NewGroup() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [setting, setSetting] = useState<Setting | "all">("all");
  const [activity, setActivity] = useState<ActivityType | "all">("all");
  const [description, setDescription] = useState("");
  const create = useMutation({
    mutationFn: () => api.createGroup(name.trim(), activity as ActivityType, description.trim() || undefined),
    onSuccess: async ({ group }) => {
      await queryClient.invalidateQueries({ queryKey: ["groups"] });
      router.replace({ pathname: "/group/[id]", params: { id: group.id } });
    },
  });
  return (
    <>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={type.title}>New group</Text>
        <TextInput value={name} onChangeText={setName} placeholder="Tuesday night hoops" placeholderTextColor={color.muted}
          style={styles.input} maxLength={80} accessibilityLabel="Group name" />
        <ActivityPicker setting={setting} activity={activity} onChange={(s, a) => { setSetting(s); setActivity(a); }} />
        <TextInput value={description} onChangeText={setDescription} placeholder="Who it's for, where you usually play" placeholderTextColor={color.muted}
          style={[styles.input, styles.multiline]} multiline maxLength={300} accessibilityLabel="Description" />
        {create.error ? <Text style={styles.error}>{create.error.message}</Text> : null}
      </ScrollView>
      <View style={styles.footer}>
        <Button label="Create group" busy={create.isPending} disabled={name.trim().length < 2 || activity === "all"} onPress={() => create.mutate()} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  bar: { paddingHorizontal: 16, paddingVertical: 8 },
  body: { paddingHorizontal: 20, paddingBottom: 32, gap: 20 },
  hero: { alignItems: "center", gap: 10, paddingVertical: 12 },
  center: { textAlign: "center" },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: color.surface, borderRadius: radius.tile, padding: 16 },
  input: field,
  multiline: { minHeight: 96, paddingTop: 14, textAlignVertical: "top" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  error: { color: color.danger, fontSize: 15 },
  footer: { paddingHorizontal: 20, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
});
