// One system: one accent (mint, the existing brand), one radius scale, one type scale.
export const color = {
  bg: "#0B0B0C",
  surface: "#1C1C1E",
  raised: "#2C2C2E",
  line: "#2A2A2D",
  text: "#F5F5F7",
  muted: "#9A9AA0",
  accent: "#49DDA9",
  onAccent: "#04261B",
  accentSoft: "#0E3A2C",
  danger: "#FF6B5E",
} as const;

export const radius = { pill: 999, card: 22, tile: 18 } as const;

export const type = {
  title: { fontSize: 34, fontWeight: "800", color: color.text, letterSpacing: -0.6 },
  heading: { fontSize: 22, fontWeight: "700", color: color.text, letterSpacing: -0.3 },
  body: { fontSize: 17, color: color.text },
  meta: { fontSize: 15, color: color.muted },
  label: { fontSize: 13, fontWeight: "800", letterSpacing: 1.2, textTransform: "uppercase", color: color.text },
} as const;

// Explore hides the tab bar during the loader and puts this back.
export const tabBar = { backgroundColor: color.bg, borderTopColor: color.line, height: 88, paddingTop: 10 } as const;

// Every text field in the app.
export const field = { ...type.body, backgroundColor: color.surface, borderRadius: radius.tile, paddingHorizontal: 16, minHeight: 52 } as const;

// Apple Maps follows the dark scheme on iOS; Android's Google map needs this style.
export const darkMapStyle = [
  { elementType: "geometry", stylers: [{ color: "#1d1d1f" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#8a8a8e" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#1d1d1f" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#2c2c2e" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#0e1626" }] },
];
