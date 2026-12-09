import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useDeferredValue, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ActivityPicker, Button, Chip, Empty, IconButton, Initials, Row, ScreenHeader, SearchField } from "@/components/ui";
import { api, type Friendship, type Group, type Person } from "@/lib/api";
import { useAuth, useRequireUser } from "@/lib/auth";
import { activityIcon, activityLabel, activitySetting, type ActivityType, type Setting } from "@/lib/events";
import { keys } from "@/lib/queries";
import { color, radius, type } from "@/lib/theme";

const titles = { groups: "Groups", friends: "Friends" };

export default function GroupsScreen() {
  const [view, setView] = useState<keyof typeof titles>("groups");
  const requireUser = useRequireUser();
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader
        title={titles[view]}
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
  const [filter, setFilter] = useState<"all" | "joined" | Setting>("all");
  const q = useDeferredValue(search.trim());
  const groups = useQuery({
    queryKey: keys.groups(q),
    queryFn: () => api.groups(q).then((r) => r.groups),
    placeholderData: (previous) => previous,
  });
  const rows = (groups.data ?? []).filter((g) =>
    filter === "all" ? true : filter === "joined" ? g.is_member : activitySetting(g.activity_type) === filter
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
            <Chip label="Outdoor" icon="sunny" active={filter === "outdoor"} onPress={() => setFilter("outdoor")} />
            <Chip label="Indoor" icon="home" active={filter === "indoor"} onPress={() => setFilter("indoor")} />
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
  const [search, setSearch] = useState("");
  const [setting, setSetting] = useState<Setting | "all">("all");
  const [activity, setActivity] = useState<ActivityType | "all">("all");
  const q = useDeferredValue(search.trim());
  const searching = q.length >= 2 || activity !== "all";

  const friends = useQuery({ queryKey: keys.friends, queryFn: () => api.friends().then((r) => r.friendships) });
  const suggested = useQuery({ queryKey: keys.suggested, queryFn: () => api.suggestedPeople().then((r) => r.people), enabled: !searching });
  const a = activity === "all" ? "" : activity;
  const results = useQuery({
    queryKey: keys.people(q, a),
    queryFn: () => api.people(q, a).then((r) => r.people),
    enabled: searching,
    placeholderData: (previous) => previous,
  });

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.friends }),
    queryClient.invalidateQueries({ queryKey: ["people"] }),
  ]);
  const add = useMutation({ mutationFn: (id: string) => api.requestFriend(id), onSuccess: refresh });
  const answer = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "accept" | "reject" }) => api.answerFriend(id, decision),
    onSuccess: refresh,
  });

  const all = friends.data ?? [];
  const incoming = all.filter((f) => f.incoming && f.status === "pending");
  const accepted = all.filter((f) => f.status === "accepted");
  const sent = all.filter((f) => !f.incoming && f.status === "pending");
  const otherName = (f: Friendship) => (f.requester_id === userId ? f.addressee_name : f.requester_name);

  const person = (p: Person, subtitle: string) => {
    const open = () => router.push({ pathname: "/person/[id]", params: { id: p.id } });
    const linked = p.friendship === "accepted" || p.friendship === "pending";
    return (
      <Row key={p.id} title={p.display_name} subtitle={subtitle} leading={<Initials name={p.display_name} />} onPress={open}
        trailing={
          <View style={styles.answer}>
            <IconButton icon="person-circle-outline" label={`View ${p.display_name}'s profile`} onPress={open} />
            {linked ? (
              <IconButton icon="checkmark" label={p.friendship === "accepted" ? "Friends" : "Request sent"} active onPress={open} />
            ) : (
              <IconButton icon="person-add" label={`Add ${p.display_name} as a friend`} onPress={() => add.mutate(p.id)} />
            )}
          </View>
        } />
    );
  };

  return (
    <ScrollView contentContainerStyle={styles.friends} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={friends.isRefetching} onRefresh={() => void refresh()} tintColor={color.muted} />}>
      <View style={[styles.controls, styles.friendsControls]}>
        <SearchField value={search} onChangeText={setSearch} placeholder="Search people by name" />
        <ActivityPicker setting={setting} activity={activity} anyLabel="Anyone" onChange={(st, ac) => { setSetting(st); setActivity(ac); }} />
      </View>

      {searching ? (
        <>
          <Section title={activity === "all" ? "People" : `Into ${activityLabel(activity)}`} />
          {(results.data ?? []).map((p) => person(p,
            p.friendship === "accepted" ? "Friend" : p.friendship === "pending" ? "Request pending" : activity === "all" ? "Not friends yet" : `Plays ${activityLabel(activity)}`))}
          {results.data?.length === 0 ? <Empty title="No one found" body="Try another name, or pick a different activity." /> : null}
        </>
      ) : (
        <>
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

          {suggested.data?.length ? <Section title="People you may know" /> : null}
          {(suggested.data ?? []).map((p) => person(p,
            p.shares_group ? `In ${p.shared_count === 1 ? "a group" : "groups"} with you` : `At ${p.shared_count === 1 ? "an event" : "events"} with you`))}

          <Section title={`Friends${accepted.length ? ` ${accepted.length}` : ""}`} />
          {accepted.length === 0 && !friends.isLoading ? (
            <Empty title="No friends yet" body="Search for the people you play with, or add someone from your groups." />
          ) : accepted.map((f) => (
            <Row key={`${f.requester_id}-${f.addressee_id}`} title={otherName(f)} subtitle="Friend" leading={<Initials name={otherName(f)} />} />
          ))}

          {sent.map((f) => (
            <Row key={f.addressee_id} title={f.addressee_name} subtitle="Request sent" leading={<Initials name={f.addressee_name} />} />
          ))}
        </>
      )}
    </ScrollView>
  );
}

const Section = ({ title }: { title: string }) => <Text style={[type.label, styles.section]}>{title}</Text>;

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
  friendsControls: { paddingHorizontal: 20 },
  section: { color: color.muted, paddingHorizontal: 20, paddingTop: 28, paddingBottom: 6 },
  answer: { flexDirection: "row", gap: 8 },
});
