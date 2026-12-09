import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Chip, IconButton } from "@/components/ui";
import { api } from "@/lib/api";
import { formatWhen, hostTab, type Session } from "@/lib/events";
import { keys, useMine } from "@/lib/queries";
import { color, field, type } from "@/lib/theme";

export default function NewPost() {
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");
  const [now] = useState(Date.now);
  // Upcoming and live events to hype, plus ones that ended in the last two days to recap.
  const recent = (s: Session) => hostTab(s) !== "past" || new Date(s.ended_at ?? s.scheduled_at).getTime() > now - 48 * 3_600_000;
  const events = (useMine().data ?? []).filter(recent);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const post = useMutation({
    mutationFn: () => api.createPost(body.trim(), sessionId ?? undefined),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: keys.posts }); router.back(); },
  });

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.bar}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} />
        <Text style={type.heading}>New story</Text>
        <View style={{ width: 48 }} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <TextInput value={body} onChangeText={setBody} placeholder="Need two more for doubles at 6. Beginners welcome!"
            placeholderTextColor={color.muted} style={[field, styles.input]} multiline maxLength={500} autoFocus accessibilityLabel="Post" />
          <Text style={[type.meta, styles.count]}>{body.length}/500</Text>
          {events.length ? (
            <View style={styles.attach}>
              <Text style={[type.label, { color: color.muted }]}>Attach your event</Text>
              <View style={styles.wrap}>
                <Chip label="None" active={sessionId === null} onPress={() => setSessionId(null)} />
                {events.map((s) => (
                  <Chip key={s.id} label={hostTab(s) === "past" ? `Recap: ${s.title}` : `${s.title} · ${formatWhen(s)}`} active={sessionId === s.id} onPress={() => setSessionId(s.id)} />
                ))}
              </View>
              <Text style={type.meta}>Before and during, people tap “I’m going” right from your story. A recap points them to the next one.</Text>
            </View>
          ) : null}
          {post.error ? <Text style={styles.error} accessibilityRole="alert">{post.error.message}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>
      <View style={styles.footer}>
        <Button label="Share story" busy={post.isPending} disabled={!body.trim()} onPress={() => post.mutate()} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 8 },
  body: { paddingHorizontal: 20, paddingBottom: 32, gap: 16 },
  input: { minHeight: 140, paddingTop: 14, textAlignVertical: "top" },
  count: { alignSelf: "flex-end", marginTop: -8 },
  attach: { gap: 10 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  error: { color: color.danger, fontSize: 15 },
  footer: { paddingHorizontal: 20, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
});
