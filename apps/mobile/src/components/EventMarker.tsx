import { MaterialCommunityIcons } from "@expo/vector-icons";
import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Marker } from "react-native-maps";
import { activityIcon, type Session } from "@/lib/events";
import { color, radius } from "@/lib/theme";

export const EventMarker = memo(function EventMarker({ event, selected, onPress }: {
  event: Session; selected: boolean; onPress: (id: string) => void;
}) {
  if (event.map_latitude === undefined || event.map_longitude === undefined) return null;
  const mine = event.in_my_group === true;
  const fg = mine ? color.onAccent : color.text;
  const interested = event.heading_there_count ?? 0;
  const here = event.checked_in_count ?? 0;
  return (
    <Marker
      // Static snapshot for performance; the key changes whenever what it draws changes.
      key={`${event.id}-${interested}-${here}-${selected}-${mine}-${event.status}`}
      coordinate={{ latitude: event.map_latitude, longitude: event.map_longitude }}
      tracksViewChanges={false}
      onPress={() => onPress(event.id)}
      accessibilityLabel={`${event.title}, ${interested} interested, ${here} here`}
      zIndex={selected ? 3 : mine ? 2 : 1}
    >
      <View style={[styles.pill, mine && styles.mine, selected && styles.selected]}>
        <MaterialCommunityIcons name={activityIcon(event.activity_type) as never} size={18} color={fg} />
        <Text style={[styles.num, { color: fg }]}>{interested}</Text>
        <View style={[styles.divider, { backgroundColor: mine ? color.onAccent : color.line }]} />
        {event.status === "live" ? <View style={[styles.live, mine && { backgroundColor: color.onAccent }]} /> : null}
        <Text style={[styles.num, { color: mine ? color.onAccent : color.accent }]}>{here}</Text>
      </View>
    </Marker>
  );
});

const styles = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: color.bg, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1.5, borderColor: color.raised },
  mine: { backgroundColor: color.accent, borderColor: color.accent },
  selected: { borderColor: color.text, transform: [{ scale: 1.12 }] },
  num: { fontSize: 16, fontWeight: "800" },
  divider: { width: 1, height: 14 },
  live: { width: 7, height: 7, borderRadius: 4, backgroundColor: color.accent },
});
