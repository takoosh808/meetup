import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useDeferredValue, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Chip, Empty, IconButton, Row, ScreenHeader, SearchField } from "@/components/ui";
import { api, type Friendship, type Group } from "@/lib/api";
import { useAuth, useRequireUser } from "@/lib/auth";
import { activities, activityIcon, activityLabel, type ActivityType } from "@/lib/events";
import { keys } from "@/lib/queries";
import { color, radius, type } from "@/lib/theme";

export default function GroupsScreen() {
  const [view, setView] = useState<"groups" | "friends">("groups");
  const requireUser = useRequireUser();
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader
        title={view === "groups" ? "Groups" : "Friends"}
        action={view === "groups" ? <IconButton icon="add" label="New group" onPress={requireUser(() => router.push("/group/new"))} /> : undefined}
      />
      <View style={styles.switcher}>
        <Chip label="Groups" icon="people" active={view === "groups"} onPress={() => setView("groups")} />
        <Chip label="Friends" icon="person" active={view === "friends"} onPress={() => setView("friends")} />
      </View>
      {view === "groups" ? <GroupsView /> : <FriendsView />}
    </SafeAreaView>
  );
}

function GroupsView() {
  const requireUser = useRequireUser();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "joined" | ActivityType>("all");
  const q = useDeferredValue(search.trim());
  const groups = useQuery({
    queryKey: keys.groups(q),
    queryFn: () => api.groups(q).then((r) => r.groups),
    placeholderData: (previous) => previous,
  });
  const rows = (groups.data ?? []).filter((g) =>
    filter === "all" ? true : filter === "joined" ? g.is_member : g.activity_type === filter
  );

  return (
    <FlatList
      data={rows}
      keyExtractor={(g) => g.id}
      numColumns={2}
      columnWrapperStyle={styles.gridRow}
      contentContainerStyle={styles.grid}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={groups.isRefetching} onRefresh={() => void groups.refetch()} tintColor={color.muted} />}
      ListHeaderComponent={
        <View style={styles.controls}>
          <SearchField value={search} onChangeText={setSearch} placeholder="Search groups" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Chip label="All" active={filter === "all"} onPress={() => setFilter("all")} />
            <Chip label="Joined" icon="star" active={filter === "joined"} onPress={() => setFilter("joined")} />
            {activities.map((a) => <Chip key={a.id} label={a.label} active={filter === a.id} onPress={() => setFilter(a.id)} />)}
          </ScrollView>
        </View>
      }
      renderItem={({ item }) => <GroupTile group={item} />}
      ListEmptyComponent={groups.isLoading ? undefined : (
        <Empty
          title={q || filter !== "all" ? "No groups match" : "No groups yet"}
          body={q || filter !== "all" ? "Try another name or filter, or start the group yourself." : "Start one for your regular game; members get pinged when it's on."}
          action={<Button label="Start a group" icon="add" onPress={requireUser(() => router.push("/group/new"))} />}
        />
      )}
    />
  );
}

function GroupTile({ group }: { group: Group }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${group.name}, ${group.member_count} members${group.is_member ? ", joined" : ""}`}
      onPress={() => router.push({ pathname: "/group/[id]", params: { id: group.id } })}
      style={({ pressed }) => [styles.tileWrap, pressed && { opacity: 0.8, transform: [{ scale: 0.98 }] }]}
    >
      <View style={[styles.tile, group.is_member && styles.tileJoined]}>
        <MaterialCommunityIcons name={activityIcon(group.activity_type) as never} size={56} color={group.is_member ? color.accent : color.muted} />
        {group.is_member ? (
          <View style={styles.joined}><Ionicons name="star" size={14} color={color.onAccent} /></View>
        ) : null}
        {group.upcoming_count ? <Text style={styles.upcoming}>{group.upcoming_count} upcoming</Text> : null}
      </View>
      <Text style={styles.tileTitle} numberOfLines={1}>{group.name}</Text>
      <Text style={type.meta} numberOfLines={1}>{group.member_count} members · {activityLabel(group.activity_type)}</Text>
    </Pressable>
  );
}

function FriendsView() {
  const { user } = useAuth();
  if (!user) {
    return (
      <Empty
        title="See what friends are hosting"
        body="Sign in to add the people you play with."
        action={<Button label="Sign in" icon="person" onPress={() => router.push("/sign-in")} />}
      />
    );
  }
  return <FriendsList userId={user.id} />;
}

function FriendsList({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const [username, setUsername] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const friends = useQuery({ queryKey: keys.friends, queryFn: () => api.friends().then((r) => r.friendships) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.friends });

  const add = useMutation({
    mutationFn: async () => {
      const { user: found } = await api.findUser(username.trim());
      await api.requestFriend(found.id);
      return found.display_name;
    },
    onSuccess: (name) => { setMessage(`Request sent to ${name}.`); setUsername(""); refresh(); },
    onError: (e: Error) => setMessage(e.message === "User not found" ? "No one goes by that name." : e.message),
  });
  const answer = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "accept" | "reject" }) => api.answerFriend(id, decision),
    onSuccess: refresh,
  });

  const all = friends.data ?? [];
  const incoming = all.filter((f) => f.incoming && f.status === "pending");
  const accepted = all.filter((f) => f.status === "accepted");
  const sent = all.filter((f) => !f.incoming && f.status === "pending");
  const otherName = (f: Friendship) => (f.requester_id === userId ? f.addressee_name : f.requester_name);

  return (
    <ScrollView contentContainerStyle={styles.friends} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={friends.isRefetching} onRefresh={() => void friends.refetch()} tintColor={color.muted} />}>
      <View style={styles.addRow}>
        <TextInput value={username} onChangeText={setUsername} placeholder="Add by display name" placeholderTextColor={color.muted}
          autoCapitalize="none" autoCorrect={false} style={styles.addInput} accessibilityLabel="Friend's display name"
          onSubmitEditing={() => username.trim() && add.mutate()} />
        <Button label="Add" busy={add.isPending} disabled={!username.trim()} onPress={() => add.mutate()} />
      </View>
      {message ? <Text style={[type.meta, styles.message]}>{message}</Text> : null}

      {incoming.length ? <Section title="Requests" /> : null}
      {incoming.map((f) => (
        <Row key={f.requester_id} title={f.requester_name} subtitle="Wants to be friends" leading={<Initials name={f.requester_name} />}
          trailing={
            <View style={styles.answer}>
              <IconButton icon="close" label={`Decline ${f.requester_name}`} onPress={() => answer.mutate({ id: f.requester_id, decision: "reject" })} />
              <IconButton icon="checkmark" label={`Accept ${f.requester_name}`} active onPress={() => answer.mutate({ id: f.requester_id, decision: "accept" })} />
            </View>
          } />
      ))}

      <Section title={`Friends${accepted.length ? ` ${accepted.length}` : ""}`} />
      {accepted.length === 0 && !friends.isLoading ? (
        <Empty title="No friends yet" body="Add the people you play with to see what they're hosting." />
      ) : accepted.map((f) => (
        <Row key={`${f.requester_id}-${f.addressee_id}`} title={otherName(f)} subtitle="Friend" leading={<Initials name={otherName(f)} />} />
      ))}

      {sent.map((f) => (
        <Row key={f.addressee_id} title={f.addressee_name} subtitle="Request sent" leading={<Initials name={f.addressee_name} />} />
      ))}
    </ScrollView>
  );
}

const Section = ({ title }: { title: string }) => <Text style={[type.label, styles.section]}>{title}</Text>;

const Initials = ({ name }: { name: string }) => (
  <View style={styles.initials}>
    <Text style={styles.initialsText}>{name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</Text>
  </View>
);

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  switcher: { flexDirection: "row", gap: 10, paddingHorizontal: 20, paddingBottom: 14 },
  controls: { gap: 14, paddingBottom: 18 },
  chips: { gap: 10 },
  grid: { paddingHorizontal: 16, paddingBottom: 40 },
  gridRow: { gap: 14, marginBottom: 22 },
  tileWrap: { flex: 1, maxWidth: "50%", gap: 4 },
  tile: { aspectRatio: 1, borderRadius: radius.card, backgroundColor: color.surface, alignItems: "center", justifyContent: "center", marginBottom: 8, borderWidth: 1.5, borderColor: "transparent" },
  tileJoined: { backgroundColor: color.accentSoft, borderColor: color.accent },
  joined: { position: "absolute", top: 12, left: 12, width: 28, height: 28, borderRadius: 14, backgroundColor: color.accent, alignItems: "center", justifyContent: "center" },
  upcoming: { position: "absolute", bottom: 12, right: 12, color: color.text, backgroundColor: color.bg, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4, fontSize: 13, fontWeight: "700", overflow: "hidden" },
  tileTitle: { ...type.body, fontWeight: "700", fontSize: 19 },
  friends: { paddingBottom: 40 },
  addRow: { flexDirection: "row", gap: 10, paddingHorizontal: 20 },
  addInput: { ...type.body, flex: 1, backgroundColor: color.surface, borderRadius: radius.pill, paddingHorizontal: 20, minHeight: 52 },
  message: { paddingHorizontal: 20, paddingTop: 10 },
  section: { color: color.muted, paddingHorizontal: 20, paddingTop: 28, paddingBottom: 6 },
  answer: { flexDirection: "row", gap: 8 },
  initials: { width: 48, height: 48, borderRadius: 24, backgroundColor: color.raised, alignItems: "center", justifyContent: "center" },
  initialsText: { color: color.text, fontWeight: "800", fontSize: 16 },
});
