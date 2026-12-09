import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing, FadeOut, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { color, type } from "@/lib/theme";

const icons = ["basketball", "volleyball", "soccer", "chess-knight"] as const;
const STEP_MS = 1100;

// Each icon spins in, swells, then shrinks into the next one while it grows. One shared clock drives all four.
function MorphIcon({ index, clock, still }: { index: number; clock: SharedValue<number>; still: boolean }) {
  const style = useAnimatedStyle(() => {
    // Where this icon is in its own turn: 0 = fully in, 1 = handed over; the last 0.2 before 0 overlaps the previous icon.
    const n = icons.length;
    const t = ((((clock.value - index + 0.2) % n) + n) % n) - 0.2;
    const opacity = interpolate(t, [-0.2, 0, 0.8, 1], [0, 1, 1, 0], "clamp");
    if (still) return { opacity };
    return {
      opacity,
      transform: [
        { rotate: `${interpolate(t, [-0.2, 1], [-120, 360], "clamp")}deg` },
        { scale: interpolate(t, [-0.2, 0, 0.55, 0.8, 1], [0.3, 0.95, 1.3, 1.15, 0.3], "clamp") },
      ],
    };
  });
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.center, style]}>
      <MaterialCommunityIcons name={icons[index]} size={72} color={color.accent} />
    </Animated.View>
  );
}

export function Loader({ label = "Finding games near you" }: { label?: string }) {
  const clock = useSharedValue(0);
  const still = useReducedMotion();
  useEffect(() => {
    clock.value = withRepeat(withTiming(icons.length, { duration: STEP_MS * icons.length, easing: Easing.linear }), -1, false);
  }, [clock]);

  return (
    <Animated.View exiting={FadeOut.duration(250)} style={[StyleSheet.absoluteFill, styles.screen]}
      accessible accessibilityRole="progressbar" accessibilityLabel={label}>
      <View style={styles.stage}>
        {icons.map((name, i) => <MorphIcon key={name} index={i} clock={clock} still={still} />)}
      </View>
      <Text style={type.heading}>Meetup</Text>
      <Text style={type.meta}>{label}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.bg, alignItems: "center", justifyContent: "center", gap: 8, zIndex: 10 },
  stage: { width: 140, height: 140, marginBottom: 24 },
  center: { alignItems: "center", justifyContent: "center" },
});
