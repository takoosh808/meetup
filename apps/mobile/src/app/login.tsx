import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { color, radius, type } from "@/lib/theme";

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const submit = useMutation({
    mutationFn: () => mode === "in" ? api.login(email.trim(), password) : api.signup(email.trim(), password, name.trim()),
    onSuccess: ({ token, user }) => signIn(token, user),
  });

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView style={styles.inner} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.intro}>
          <Text style={styles.mark}>meetup</Text>
          <Text style={type.title}>See who’s playing near you, right now.</Text>
          <Text style={type.meta}>Tap “I’m going” and you’re checked in automatically when you get there.</Text>
        </View>
        <View style={styles.form}>
          {mode === "up" ? (
            <TextInput value={name} onChangeText={setName} placeholder="Display name" placeholderTextColor={color.muted}
              style={styles.input} textContentType="nickname" accessibilityLabel="Display name" />
          ) : null}
          <TextInput value={email} onChangeText={setEmail} placeholder="Email" placeholderTextColor={color.muted} style={styles.input}
            autoCapitalize="none" keyboardType="email-address" textContentType="emailAddress" autoComplete="email" accessibilityLabel="Email" />
          <TextInput value={password} onChangeText={setPassword} placeholder="Password" placeholderTextColor={color.muted} style={styles.input}
            secureTextEntry textContentType={mode === "up" ? "newPassword" : "password"} accessibilityLabel="Password"
            onSubmitEditing={() => submit.mutate()} />
          {submit.error ? <Text style={styles.error} accessibilityRole="alert">{submit.error.message}</Text> : null}
          <Button label={mode === "in" ? "Sign in" : "Create account"} busy={submit.isPending} onPress={() => submit.mutate()} />
          <Pressable accessibilityRole="button" onPress={() => { setMode(mode === "in" ? "up" : "in"); submit.reset(); }} style={styles.switch}>
            <Text style={type.meta}>{mode === "in" ? "New here? " : "Have an account? "}
              <Text style={{ color: color.accent, fontWeight: "700" }}>{mode === "in" ? "Create an account" : "Sign in"}</Text>
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  inner: { flex: 1, justifyContent: "space-between", padding: 24 },
  intro: { gap: 12, paddingTop: 48 },
  mark: { ...type.label, color: color.accent, fontSize: 15 },
  form: { gap: 12 },
  input: { ...type.body, backgroundColor: color.surface, borderRadius: radius.tile, paddingHorizontal: 16, minHeight: 56 },
  error: { color: color.danger, fontSize: 15 },
  switch: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});
