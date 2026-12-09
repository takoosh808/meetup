import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { activities, activityIcon, type ActivityType, type Setting } from "@/lib/events";
import { color, radius, type } from "@/lib/theme";

// Every tappable thing presses the same way.
const pressed = ({ pressed: p }: { pressed: boolean }) => (p ? { opacity: 0.72, transform: [{ scale: 0.98 }] } : null);

export function Button({ label, onPress, variant = "primary", icon, busy, disabled, style }: {
  label: string; onPress: () => void; variant?: "primary" | "secondary" | "danger";
  icon?: ComponentProps<typeof Ionicons>["name"]; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const fg = variant === "primary" ? color.onAccent : variant === "danger" ? color.danger : color.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={(state) => [styles.button, variant === "primary" ? styles.primary : styles.secondary, (disabled || busy) && styles.disabled, pressed(state), style]}
    >
      {busy ? <ActivityIndicator color={fg} /> : (
        <>
          {icon ? <Ionicons name={icon} size={20} color={fg} /> : null}
          <Text style={[type.label, { color: fg, fontSize: 15 }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, active, style }: {
  icon: ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void; active?: boolean; style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={4} onPress={onPress}
      style={(state) => [styles.iconButton, active && styles.chipActive, pressed(state), style]}>
      <Ionicons name={icon} size={22} color={active ? color.accent : color.text} />
    </Pressable>
  );
}

export function Chip({ label, active, onPress, icon, caret }: {
  label: string; active?: boolean; onPress: () => void; icon?: ComponentProps<typeof Ionicons>["name"]; caret?: boolean;
}) {
  const fg = active ? color.accent : color.text;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress}
      style={(state) => [styles.chip, active && styles.chipActive, pressed(state)]}>
      {icon ? <Ionicons name={icon} size={16} color={fg} /> : null}
      <Text style={[type.label, { color: fg }]}>{label}</Text>
      {caret ? <Ionicons name="caret-down" size={12} color={fg} /> : null}
    </Pressable>
  );
}

export function SearchField({ value, onChangeText, placeholder, style }: {
  value: string; onChangeText: (v: string) => void; placeholder: string; style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.search, style]}>
      <Ionicons name="search" size={20} color={color.muted} />
      <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={color.muted}
        accessibilityLabel={placeholder} returnKeyType="search" autoCorrect={false} style={[type.body, styles.searchInput]} />
      {value ? <IconButton icon="close-circle" label="Clear search" onPress={() => onChangeText("")} style={styles.clear} /> : null}
    </View>
  );
}

export function ScreenHeader({ title, count, action }: { title: string; count?: number; action?: ReactNode }) {
  return (
    <View style={styles.header}>
      <View style={styles.headerTitle}>
        <Text style={type.title} accessibilityRole="header">{title}</Text>
        {count !== undefined ? <Text style={styles.count}>{count}</Text> : null}
      </View>
      {action}
    </View>
  );
}

export function ActivityBadge({ activity, size = 48, highlighted }: { activity: string; size?: number; highlighted?: boolean }) {
  return (
    <View style={[styles.badge, { width: size, height: size }, highlighted && { backgroundColor: color.accentSoft, borderColor: color.accent }]}>
      <MaterialCommunityIcons name={activityIcon(activity) as never} size={size * 0.5} color={highlighted ? color.accent : color.text} />
    </View>
  );
}

export function Row({ title, subtitle, leading, trailing, onPress }: {
  title: string; subtitle?: string; leading?: ReactNode; trailing?: ReactNode; onPress?: PressableProps["onPress"];
}) {
  return (
    <Pressable accessibilityRole={onPress ? "button" : undefined} disabled={!onPress} onPress={onPress}
      style={(state) => [styles.row, onPress && pressed(state)]}>
      {leading}
      <View style={styles.rowText}>
        <Text style={[type.body, styles.rowTitle]} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={type.meta} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      {trailing}
    </Pressable>
  );
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <Text style={type.heading}>{title}</Text>
      <Text style={[type.meta, styles.emptyBody]}>{body}</Text>
      {action}
    </View>
  );
}

export const Counts = ({ interested = 0, here = 0 }: { interested?: number; here?: number }) => (
  <View style={styles.counts} accessible accessibilityLabel={`${interested} interested, ${here} here now`}>
    <Ionicons name="star" size={15} color={color.muted} />
    <Text style={type.meta}><Text style={styles.countStrong}>{interested}</Text> interested</Text>
    <View style={styles.dot} />
    <Text style={type.meta}><Text style={[styles.countStrong, { color: color.accent }]}>{here}</Text> here</Text>
  </View>
);

export const Initials = ({ name }: { name: string }) => (
  <View style={styles.initials}>
    <Text style={styles.initialsText}>{name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</Text>
  </View>
);

const settings = [
  { id: "outdoor", label: "Outdoor", icon: "sunny" },
  { id: "indoor", label: "Indoor", icon: "home" },
] as const;

// Indoor or outdoor first, then that side's activities. `anyLabel` adds "any" choices (filters).
export function ActivityPicker({ setting, activity, onChange, anyLabel }: {
  setting: Setting | "all"; activity: ActivityType | "all";
  onChange: (setting: Setting | "all", activity: ActivityType | "all") => void; anyLabel?: string;
}) {
  return (
    <View style={styles.picker}>
      <View style={styles.wrap}>
        {anyLabel ? <Chip label={anyLabel} active={setting === "all"} onPress={() => onChange("all", "all")} /> : null}
        {settings.map((s) => (
          <Chip key={s.id} label={s.label} icon={s.icon} active={setting === s.id} onPress={() => onChange(s.id, "all")} />
        ))}
      </View>
      {setting === "all" ? null : (
        <Animated.View key={setting} entering={FadeInDown.duration(220)} style={styles.wrap}>
          {anyLabel ? <Chip label={`Any ${setting}`} active={activity === "all"} onPress={() => onChange(setting, "all")} /> : null}
          {activities.filter((a) => a.setting === setting).map((a) => (
            <Chip key={a.id} label={a.label} active={activity === a.id} onPress={() => onChange(setting, a.id)} />
          ))}
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  picker: { gap: 12 },
  initials: { width: 48, height: 48, borderRadius: 24, backgroundColor: color.raised, alignItems: "center", justifyContent: "center" },
  initialsText: { color: color.text, fontWeight: "800", fontSize: 16 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  button: { minHeight: 52, borderRadius: radius.pill, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 22 },
  primary: { backgroundColor: color.accent },
  secondary: { backgroundColor: color.raised },
  disabled: { opacity: 0.45 },
  iconButton: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" },
  chip: { minHeight: 44, borderRadius: radius.pill, backgroundColor: color.surface, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 18, borderWidth: 1.5, borderColor: "transparent" },
  chipActive: { backgroundColor: color.accentSoft, borderColor: color.accent },
  search: { minHeight: 56, borderRadius: radius.pill, backgroundColor: color.surface, flexDirection: "row", alignItems: "center", paddingLeft: 20, gap: 12 },
  searchInput: { flex: 1, minHeight: 56 },
  clear: { backgroundColor: "transparent" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16 },
  headerTitle: { flexDirection: "row", alignItems: "center", gap: 12 },
  count: { color: color.muted, backgroundColor: color.raised, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, fontSize: 15, fontWeight: "600", overflow: "hidden" },
  badge: { borderRadius: radius.pill, backgroundColor: color.raised, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "transparent" },
  row: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontWeight: "700", fontSize: 18 },
  empty: { alignItems: "center", paddingHorizontal: 32, paddingVertical: 48, gap: 8 },
  emptyBody: { textAlign: "center", marginBottom: 12 },
  counts: { flexDirection: "row", alignItems: "center", gap: 6 },
  countStrong: { color: color.text, fontWeight: "700" },
  dot: { width: 3, height: 3, borderRadius: 2, backgroundColor: color.muted, marginHorizontal: 4 },
});
