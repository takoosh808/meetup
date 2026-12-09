import { memo } from "react";
import { Linking, Platform, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { activityLabel, describeRepeat, formatWhen, type Session } from "@/lib/events";
import { color, radius, type } from "@/lib/theme";
import { ActivityBadge, Button, Counts, IconButton } from "./ui";

async function openDirections(id: string) {
  const { anchor } = await api.directions(id);
  const ll = `${anchor.latitude},${anchor.longitude}`;
  Linking.openURL(Platform.OS === "ios" ? `maps://?daddr=${ll}` : `google.navigation:q=${ll}`);
}

export const EventCard = memo(function EventCard({ event, onToggleGoing, onClose }: {
  event: Session; onToggleGoing: (event: Session) => void; onClose?: () => void;
}) {
  const going = event.current_user_is_heading_there === true;
  const here = event.current_user_rsvp === "checked_in";
  const repeat = describeRepeat(event);
  const byline = [event.group_name, event.host_name && `Hosted by ${event.host_name}`].filter(Boolean).join(" · ");

  return (
    <View style={[styles.card, event.in_my_group && styles.highlighted]}>
      <View style={styles.top}>
        <ActivityBadge activity={event.activity_type} highlighted={event.in_my_group} />
        <View style={styles.titleBlock}>
          <Text style={[styles.when, event.status === "live" && { color: color.accent }]}>{formatWhen(event)}</Text>
          <Text style={type.heading} numberOfLines={2}>{event.title}</Text>
          {byline ? <Text style={type.meta} numberOfLines={1}>{byline}</Text> : null}
        </View>
      </View>

      <Counts interested={event.heading_there_count} here={event.checked_in_count} />

      <View style={styles.tags}>
        <Text style={styles.tag}>{activityLabel(event.activity_type)}</Text>
        <Text style={styles.tag}>{Math.round(event.duration_minutes / 6) / 10} hr</Text>
        {repeat ? <Text style={styles.tag}>{repeat}</Text> : null}
        {event.in_my_group ? <Text style={[styles.tag, styles.tagAccent]}>Your group</Text> : null}
      </View>

      <View style={styles.actions}>
        <Button
          style={styles.grow}
          label={here ? "You're here" : going ? "Going" : "I'm going"}
          icon={here ? "checkmark-done" : going ? "checkmark" : "star"}
          variant={going || here ? "secondary" : "primary"}
          onPress={() => onToggleGoing(event)}
        />
        {going || here ? <IconButton icon="navigate" label="Directions" onPress={() => openDirections(event.id).catch(() => undefined)} style={styles.round} /> : null}
        {onClose ? <IconButton icon="close" label="Close event" onPress={onClose} style={styles.round} /> : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: { backgroundColor: color.surface, borderRadius: radius.card, padding: 18, gap: 14, borderWidth: 1.5, borderColor: "transparent" },
  highlighted: { borderColor: color.accentSoft },
  top: { flexDirection: "row", gap: 14 },
  titleBlock: { flex: 1, gap: 2 },
  when: { ...type.label, color: color.muted, fontSize: 12 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tag: { color: color.text, backgroundColor: color.raised, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6, fontSize: 15, overflow: "hidden" },
  tagAccent: { color: color.accent, backgroundColor: color.accentSoft },
  actions: { flexDirection: "row", gap: 10, alignItems: "center" },
  grow: { flex: 1 },
  round: { width: 52, height: 52, backgroundColor: color.raised },
});
