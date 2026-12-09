import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, IconButton } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { color, field, type } from "@/lib/theme";

// Same rules as the server, checked first so most mistakes never cost a round trip.
function check(mode: "in" | "up", email: string, password: string, name: string): string | null {
  if (mode === "up" && !name.trim()) return "Choose a display name.";
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) return "Enter a valid email address.";
  if (mode === "up" && password.length < 8) return "Password needs at least 8 characters.";
  if (!password) return "Enter your password.";
  return null;
}

export default function SignInScreen() {
  const { signIn } = useAuth();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const submit = useMutation({
    mutationFn: () => mode === "in" ? api.login(email.trim(), password) : api.signup(email.trim(), password, name.trim()),
    onSuccess: async ({ token, user }) => {
      await signIn(token, user);
      router.back();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        setMode("in");
        setProblem("That email already has an account. Sign in instead.");
      } else {
        setProblem(error.message);
      }
    },
  });

  const go = () => {
    const issue = check(mode, email, password, name);
    setProblem(issue);
    if (!issue) submit.mutate();
  };

  const switchMode = () => {
    setMode(mode === "in" ? "up" : "in");
    setProblem(null);
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.bar}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <View style={styles.intro}>
            <Text style={type.title}>{mode === "in" ? "Welcome back" : "Create your account"}</Text>
            <Text style={type.meta}>Sign in to say you’re going, host games and join groups. You’re checked in automatically when you arrive.</Text>
          </View>
          {mode === "up" ? (
            <TextInput value={name} onChangeText={setName} placeholder="Display name (friends find you by it)" placeholderTextColor={color.muted}
              style={styles.input} textContentType="nickname" autoCorrect={false} maxLength={60} accessibilityLabel="Display name" />
          ) : null}
          <TextInput value={email} onChangeText={setEmail} placeholder="Email" placeholderTextColor={color.muted} style={styles.input}
            autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="emailAddress" autoComplete="email"
            accessibilityLabel="Email" />
          <TextInput value={password} onChangeText={setPassword} placeholder={mode === "up" ? "Password (8+ characters)" : "Password"}
            placeholderTextColor={color.muted} style={styles.input} secureTextEntry autoCapitalize="none" autoCorrect={false}
            textContentType={mode === "up" ? "newPassword" : "password"} accessibilityLabel="Password" returnKeyType="go" onSubmitEditing={go} />
          {problem ? <Text style={styles.error} accessibilityRole="alert">{problem}</Text> : null}
          <Button label={mode === "in" ? "Sign in" : "Create account"} busy={submit.isPending} onPress={go} />
          <Pressable accessibilityRole="button" onPress={switchMode} style={styles.switch}>
            <Text style={type.meta}>{mode === "in" ? "New here? " : "Have an account? "}
              <Text style={{ color: color.accent, fontWeight: "700" }}>{mode === "in" ? "Create an account" : "Sign in"}</Text>
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  bar: { paddingHorizontal: 16, paddingVertical: 8 },
  body: { padding: 24, gap: 12 },
  intro: { gap: 10, paddingBottom: 16 },
  input: field,
  error: { color: color.danger, fontSize: 15 },
  switch: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});
