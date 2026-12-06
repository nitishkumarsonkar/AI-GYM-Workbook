import React, { useMemo, useState, useRef } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  KeyboardAvoidingView,
  Platform,
  Animated,
  Pressable
} from "react-native";
import { Stack, useRouter } from "expo-router";
import { useAuth } from "../context/AuthContext";
import { logger } from "../utils/logger";
import { signIn, signUp } from "./services/authService";
import { Colors, Radii, SharedStyles } from "../constants/theme";

type AuthAction = "signIn" | "signUp" | "guest" | null;

export default function SignInScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  
  const [emailFocused, setEmailFocused] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  
  const { refreshSession } = useAuth();
  const [actionLoading, setActionLoading] = useState<AuthAction>(null);

  const scaleAnim = useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    Animated.spring(scaleAnim, {
      toValue: 0.97,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scaleAnim, {
      toValue: 1,
      useNativeDriver: true,
    }).start();
  };

  const isLoading = actionLoading !== null;
  const isFormValid = useMemo(
    () => email.trim().length > 0 && password.length > 0,
    [email, password],
  );

  const navigateHome = () => {
    router.replace("/");
  };

  const handleSubmit = async () => {
    if (!isFormValid) {
      setErrorMessage("Please enter both email and password.");
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);
    setActionLoading(mode);

    const action = mode === "signIn" ? signIn : signUp;
    const { data, error } = await action(email.trim(), password);

    if (error) {
      setActionLoading(null);
      setErrorMessage(
        error.message ||
          `Could not ${mode === "signIn" ? "sign in" : "sign up"} right now.`,
      );
      logger.error("Auth action failed", { mode, error: error.message });
      return;
    }

    await refreshSession();
    setActionLoading(null);
    logger.info("Auth action successful", { mode, userId: data.user?.id });

    if (mode === "signUp" && !data.session) {
      setStatusMessage(
        "Sign-up successful. Check your email to confirm your account.",
      );
      logger.info("Sign-up confirmation required", { email });
      return;
    }

    navigateHome();
  };

  const primaryLabel = mode === "signIn" ? "Sign In" : "Create Account";

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.heroSection}>
        <Text style={styles.heroEmoji}>💪</Text>
        <Text style={styles.heroTitle}>GYM Workbook</Text>
        <Text style={styles.heroTagline}>Your AI-Powered Fitness Companion</Text>
      </View>

      <View style={styles.card}>
        <View style={styles.dragHandle} />

        <View style={styles.toggleContainer}>
          <TouchableOpacity
            style={styles.toggleTab}
            onPress={() => setMode("signIn")}
          >
            <Text
              style={[
                styles.toggleText,
                mode === "signIn" && styles.toggleTextActive,
              ]}
            >
              Sign In
            </Text>
            {mode === "signIn" && <View style={styles.activeUnderline} />}
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.toggleTab}
            onPress={() => setMode("signUp")}
          >
            <Text
              style={[
                styles.toggleText,
                mode === "signUp" && styles.toggleTextActive,
              ]}
            >
              Sign Up
            </Text>
            {mode === "signUp" && <View style={styles.activeUnderline} />}
          </TouchableOpacity>
        </View>

        <View style={styles.formContainer}>
          <TextInput
            style={[
              styles.input,
              emailFocused && styles.inputFocused,
            ]}
            value={email}
            onChangeText={setEmail}
            onFocus={() => setEmailFocused(true)}
            onBlur={() => setEmailFocused(false)}
            placeholder="Email"
            placeholderTextColor="#9ca3af"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!isLoading}
          />

          <TextInput
            style={[
              styles.input,
              passwordFocused && styles.inputFocused,
            ]}
            value={password}
            onChangeText={setPassword}
            onFocus={() => setPasswordFocused(true)}
            onBlur={() => setPasswordFocused(false)}
            placeholder="Password"
            placeholderTextColor="#9ca3af"
            secureTextEntry
            autoCapitalize="none"
            editable={!isLoading}
          />

          {errorMessage ? (
            <View style={styles.errorContainer}>
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          ) : null}
          {statusMessage ? (
            <View style={[styles.errorContainer, styles.statusContainer]}>
              <Text style={styles.statusText}>{statusMessage}</Text>
            </View>
          ) : null}

          <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
            <Pressable
              style={[
                styles.primaryButton,
                (isLoading || !isFormValid) && styles.buttonDisabled,
              ]}
              onPress={handleSubmit}
              onPressIn={handlePressIn}
              onPressOut={handlePressOut}
              disabled={isLoading || !isFormValid}
            >
              {isLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryButtonText}>{primaryLabel}</Text>
              )}
            </Pressable>
          </Animated.View>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.navy,
  },
  heroSection: {
    height: '42%',
    backgroundColor: Colors.navy,
    justifyContent: 'center',
    alignItems: 'center',
  },
  heroEmoji: {
    fontSize: 52,
    marginBottom: 8,
  },
  heroTitle: {
    color: Colors.white,
    fontSize: 32,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginBottom: 4,
  },
  heroTagline: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 14,
  },
  card: {
    flex: 1,
    backgroundColor: Colors.canvas,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 12,
    paddingHorizontal: 24,
    paddingBottom: 40,
  },
  dragHandle: {
    width: 44,
    height: 4,
    backgroundColor: Colors.cobalt,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 28,
  },
  toggleContainer: {
    flexDirection: 'row',
    marginBottom: 24,
    gap: 24,
  },
  toggleTab: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 8,
    position: 'relative',
  },
  toggleText: {
    fontSize: 18,
    fontWeight: '500',
    color: Colors.slate,
  },
  toggleTextActive: {
    fontWeight: '700',
    color: Colors.navy,
  },
  activeUnderline: {
    position: 'absolute',
    bottom: 0,
    width: 32,
    height: 2,
    backgroundColor: Colors.cobalt,
    borderRadius: 1,
  },
  formContainer: {
    flex: 1,
    gap: 16,
  },
  input: {
    height: 52,
    borderRadius: Radii.tile,
    borderWidth: 1.5,
    borderColor: Colors.borderStrong,
    paddingHorizontal: 16,
    fontSize: 15,
    color: Colors.navy,
    backgroundColor: Colors.surface,
  },
  inputFocused: {
    borderColor: Colors.cobalt,
  },
  errorContainer: {
    backgroundColor: Colors.dangerTint,
    borderRadius: Radii.pill,
    padding: 10,
  },
  errorText: {
    color: Colors.danger,
    fontSize: 14,
    textAlign: 'center',
  },
  statusContainer: {
    backgroundColor: Colors.successTint,
  },
  statusText: {
    color: Colors.success,
    fontSize: 14,
    textAlign: 'center',
  },
  primaryButton: {
    height: 52,
    borderRadius: Radii.tile,
    backgroundColor: Colors.cobalt,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    ...SharedStyles.ctaShadow,
  },
  primaryButtonText: {
    color: Colors.white,
    fontSize: 16,
    fontWeight: '700',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});
