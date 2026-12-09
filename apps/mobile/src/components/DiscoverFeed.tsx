import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { memo, useState } from "react";
import { Alert, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type Post, type StoryEvent } from "@/lib/api";
import { useAuth, useRequireUser } from "@/lib/auth";
import { activityIcon, formatWhen, storyLabel, type Phase } from "@/lib/events";
import { keys, useToggleGoing } from "@/lib/queries";
import { color, radius, type } from "@/lib/theme";
import { ActivityBadge, Button, Chip, Counts, Empty, IconButton, Initials } from "./ui";

const filters: { id: Phase | "all"; label: string }[] = [
  { id: "all", label: "All" }, { id: "before", label: "Upcoming" }, { id: "during", label: "Live" }, { id: "after", label: "Recaps" },
];

const ago = (iso: string, now: number) => {
  const m = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.round(m / 60)}h`;
  return `${Math.round(m / 1440)}d`;
};

// Full-screen stories, one per swipe: live ones first, then what's starting soonest, then recaps.
export function DiscoverFeed() {
  const requireUser = useRequireUser();
  const [filter, setFilter] = useState<Phase | "all">("all");
  const [height, setHeight] = useState(0);
  const posts = useQuery({ queryKey: keys.posts, queryFn: () => api.posts().then((r) => r.posts), refetchInterval: 60_000 });
  const stories = (posts.data ?? []).filter((p) => filter === "all" || p.phase === filter || (filter === "after" && p.phase === "update"));
  const now = posts.dataUpdatedAt;

  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {filters.map((f) => <Chip key={f.id} label={f.label} active={filter === f.id} onPress={() => setFilter(f.id)} />)}
        </ScrollView>
        <IconButton icon="add" label="New story" active onPress={requireUser(() => router.push("/post/new"))} />
      </View>
      <View style={styles.pager} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
        {height > 0 ? (
          <FlatList
            data={stories}
            keyExtractor={(p) => p.id}
            pagingEnabled
            showsVerticalScrollIndicator={false}
            decelerationRate="fast"
            getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
            refreshControl={<RefreshControl refreshing={posts.isRefetching} onRefresh={() => void posts.refetch()} tintColor={color.muted} />}
            renderItem={({ item }) => <Story post={item} now={now} height={height} />}
            ListEmptyComponent={posts.isLoading ? undefined : (
              <Empty
                title={filter === "all" ? "No stories yet" : "Nothing here right now"}
                body="Hype your next game, show it while it's live, and post a recap after so people come next time."
                action={<Button label="Post a story" icon="add" onPress={requireUser(() => router.push("/post/new"))} />}
              />
            )}
          />
        ) : null}
      </View>
    </View>
  );
}

const Story = memo(function Story({ post, now, height }: { post: Post; now: number; height: number }) {
  const { user } = useAuth();
  const requireUser = useRequireUser();
  const queryClient = useQueryClient();
  const toggleGoing = useToggleGoing();
  const act = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.posts }),
    onError: (e: Error) => Alert.alert("That didn't work", e.message),
  });
  const mine = user?.id === post.author_id;
  const live = post.phase === "during";
  // After an event, the button is about the next one.
  const target: StoryEvent | null = post.phase === "after" ? post.next_session : post.session;
  const shown = post.session;

  const more = () => Alert.alert(post.author_name, undefined, mine
    ? [
        { text: "Delete story", style: "destructive", onPress: () => act.mutate(() => api.deletePost(post.id)) },
        { text: "Cancel", style: "cancel" },
      ]
    : [
        { text: "Report story", onPress: requireUser(() => act.mutate(() => api.reportPost(post.id))) },
        { text: `Block ${post.author_name}`, style: "destructive", onPress: requireUser(() => act.mutate(() => api.blockUser(post.author_id))) },
        { text: "Cancel", style: "cancel" },
      ]);

  const going = target?.current_user_is_heading_there === true;
  return (
    <View style={{ height, padding: 12, paddingTop: 4 }}>
      <View style={[styles.card, live && styles.cardLive]}>
        <MaterialCommunityIcons name={activityIcon(shown?.activity_type ?? "other") as never} size={340}
          color={live ? color.accent : color.text} style={styles.art} />

        <View style={styles.head}>
          <Pressable accessibilityRole="button" accessibilityLabel={`View ${post.author_name}'s profile`} style={styles.author}
            onPress={requireUser(() => router.push({ pathname: "/person/[id]", params: { id: post.author_id } }))}>
            <Initials name={post.author_name} />
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { fontWeight: "700" }]} numberOfLines={1}>{post.author_name}</Text>
              <Text style={type.meta}>{ago(post.created_at, now)}</Text>
            </View>
          </Pressable>
          <IconButton icon="ellipsis-horizontal" label="Story options" onPress={more} style={styles.clear} />
        </View>

        <View style={[styles.badge, live && styles.badgeLive]}>
          {live ? <View style={styles.dot} /> : <Ionicons name={post.phase === "after" ? "sparkles" : post.phase === "before" ? "time" : "chatbubble"} size={14} color={color.text} />}
          <Text style={[type.label, { fontSize: 12, color: live ? color.onAccent : color.text }]}>{storyLabel(post.phase, shown, now)}</Text>
        </View>

        <Text style={styles.body}>{post.body}</Text>

        {shown ? (
          <View style={styles.event}>
            <View style={styles.eventTop}>
              <ActivityBadge activity={shown.activity_type} size={44} highlighted={live} />
              <View style={{ flex: 1 }}>
                <Text style={[type.body, { fontWeight: "700" }]} numberOfLines={1}>{shown.title}</Text>
                <Text style={type.meta}>{post.phase === "after"
                  ? `${shown.checked_in_count ?? 0} came` + (target ? ` · Next: ${formatWhen(target, now)}` : "")
                  : formatWhen(shown, now)}</Text>
              </View>
            </View>
            {post.phase === "after" ? null : <Counts interested={shown.heading_there_count} here={shown.checked_in_count} />}
            {target ? (
              <Button
                label={going ? "Going" : post.phase === "after" ? "I'm in next time" : "I'm going"}
                icon={going ? "checkmark" : "star"} variant={going ? "secondary" : "primary"}
                onPress={requireUser(() => toggleGoing.mutate({ id: target.id, current_user_is_heading_there: going }))}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 16, paddingRight: 16, paddingBottom: 8 },
  chips: { gap: 8 },
  pager: { flex: 1 },
  card: { flex: 1, backgroundColor: color.surface, borderRadius: radius.card + 8, padding: 20, gap: 18, overflow: "hidden", justifyContent: "flex-end" },
  cardLive: { backgroundColor: color.accentSoft, borderWidth: 1.5, borderColor: color.accent },
  art: { position: "absolute", top: 40, right: -90, opacity: 0.07, transform: [{ rotate: "-15deg" }] },
  head: { position: "absolute", top: 16, left: 16, right: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  author: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  clear: { backgroundColor: "transparent" },
  badge: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: color.raised, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 7 },
  badgeLive: { backgroundColor: color.accent },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.onAccent },
  body: { color: color.text, fontSize: 30, fontWeight: "800", letterSpacing: -0.5, lineHeight: 36 },
  event: { backgroundColor: color.bg, borderRadius: radius.tile, padding: 14, gap: 12 },
  eventTop: { flexDirection: "row", alignItems: "center", gap: 12 },
});
