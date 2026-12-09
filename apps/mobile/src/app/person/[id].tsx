import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ActivityBadge, Button, Empty, IconButton, Initials, Row } from "@/components/ui";
import { api } from "@/lib/api";
import { activityLabel, formatWhen } from "@/lib/events";
import { keys } from "@/lib/queries";
import { color, radius, type } from "@/lib/theme";

export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: keys.profile(id), queryFn: () => api.profile(id).then((r) => r.profile) });
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ["people"] }),
    queryClient.invalidateQueries({ queryKey: keys.friends }),
  ]);
  const add = useMutation({ mutationFn: () => api.requestFriend(id), onSuccess: refresh, onError: (e: Error) => Alert.alert("That didn't work", e.message) });
  const block = useMutation({
    mutationFn: () => api.blockUser(id),
    onSuccess: async () => { await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: keys.posts })]); router.back(); },
  });

  const p = profile.data;
  const confirmBlock = () => Alert.alert(`Block ${p?.display_name}?`, "You won't see each other in search, suggestions or Discover.", [
    { text: "Cancel", style: "cancel" },
    { text: "Block", style: "destructive", onPress: () => block.mutate() },
  ]);

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.bar}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} />
        {p ? <IconButton icon="ban" label={`Block ${p.display_name}`} onPress={confirmBlock} /> : null}
      </View>
      {profile.error ? <Empty title="Can't show this person" body={profile.error.message} /> : !p ? null : (
        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.hero}>
            <View style={styles.avatar}><Initials name={p.display_name} /></View>
            <Text style={[type.title, styles.center]}>{p.display_name}</Text>
            <Text style={type.meta}>
              Joined {new Date(p.created_at).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </Text>
          </View>

          {p.friendship === "accepted" ? <Button label="Friends" icon="checkmark" variant="secondary" disabled onPress={() => undefined} />
            : p.friendship === "pending" || add.isSuccess ? <Button label="Request sent" icon="time" variant="secondary" disabled onPress={() => undefined} />
            : <Button label="Add friend" icon="person-add" busy={add.isPending} onPress={() => add.mutate()} />}

          {p.activities.length ? (
            <View style={styles.section}>
              <Text style={styles.label}>Plays</Text>
              <View style={styles.wrap}>
                {p.activities.map((a) => <Text key={a} style={styles.tag}>{activityLabel(a)}</Text>)}
              </View>
            </View>
          ) : null}

          {p.upcoming.length ? (
            <View style={styles.section}>
              <Text style={styles.label}>Hosting soon</Text>
              {p.upcoming.map((e) => (
                <Row key={e.id} title={e.title} subtitle={formatWhen(e)} leading={<ActivityBadge activity={e.activity_type} />} />
              ))}
            </View>
          ) : null}

          {p.shared_groups.length ? (
            <View style={styles.section}>
              <Text style={styles.label}>Groups you share</Text>
              {p.shared_groups.map((g) => (
                <Row key={g.id} title={g.name} leading={<ActivityBadge activity={g.activity_type} />}
                  onPress={() => router.push({ pathname: "/group/[id]", params: { id: g.id } })} />
              ))}
            </View>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  bar: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 8 },
  body: { paddingHorizontal: 20, paddingBottom: 40, gap: 24 },
  hero: { alignItems: "center", gap: 6, paddingTop: 8 },
  avatar: { transform: [{ scale: 1.8 }], marginVertical: 24 },
  center: { textAlign: "center" },
  section: { gap: 10, marginHorizontal: -20 },
  label: { ...type.label, color: color.muted, paddingHorizontal: 20 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 20 },
  tag: { color: color.text, backgroundColor: color.surface, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8, fontSize: 15, overflow: "hidden" },
});
