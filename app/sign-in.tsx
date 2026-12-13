import React, { useEffect, useMemo, useState, useRef } from "react";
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
  Pressable,
  ScrollView,
} from "react-native";
import { Stack } from "expo-router";
import { useAuth } from "../context/AuthContext";
import { logger } from "../utils/logger";
import {
  isEmailNotConfirmedError,
  resendSignupConfirmation,
  signIn,
  signUp,
  verifyEmailOtp,
} from "./services/authService";
import { Colors, Radii, SharedStyles } from "../constants/theme";

type AuthAction = "signIn" | "signUp" | "verifyOtp" | "resend" | null;

export default function SignInScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  
  const [emailFocused, setEmailFocused] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [otpFocused, setOtpFocused] = useState(false);
  
  const { refreshSession } = useAuth();
  const [actionLoading, setActionLoading] = useState<AuthAction>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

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
  const isOtpValid = useMemo(() => otpCode.trim().length === 6, [otpCode]);

  const handleEmailChange = (value: string) => {
    setEmail(value);
    if (errorMessage) setErrorMessage(null);
  };

  const handlePasswordChange = (value: string) => {
    setPassword(value);
    if (errorMessage) setErrorMessage(null);
  };

  const switchMode = (nextMode: "signIn" | "signUp") => {
    setMode(nextMode);
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const enterVerificationMode = (
    targetEmail: string,
    cooldownSeconds: number,
    message: string,
  ) => {
    setPendingEmail(targetEmail);
    setOtpCode("");
    setResendCooldown(cooldownSeconds);
    setErrorMessage(null);
    setStatusMessage(message);
  };

  const handleBackToSignIn = () => {
    setPendingEmail(null);
    setOtpCode("");
    setResendCooldown(0);
    setErrorMessage(null);
    setStatusMessage(null);
    setMode("signIn");
  };

  const handleOtpChange = (value: string) => {
    setOtpCode(value.replace(/\D/g, "").slice(0, 6));
  };

  const handleSubmit = async () => {
    if (!isFormValid) {
      setErrorMessage("Please enter both email and password.");
      return;
    }

    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage("Please enter a valid email address.");
      return;
    }
    if (mode === "signUp" && password.length < 6) {
      setErrorMessage("Password should be at least 6 characters.");
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);
    setActionLoading(mode);

    const action = mode === "signIn" ? signIn : signUp;
    const { data, error } = await action(trimmedEmail, password);

    if (error) {
      setActionLoading(null);
      if (mode === "signIn" && isEmailNotConfirmedError(error)) {
        logger.warn("Sign-in blocked pending email confirmation", {
          email: trimmedEmail,
        });
        enterVerificationMode(
          trimmedEmail,
          0,
          `Your email (${trimmedEmail}) is not confirmed yet. Enter the 6-digit code from your email or tap Resend Code.`,
        );
        return;
      }
      setErrorMessage(
        error.message ||
          `Could not ${mode === "signIn" ? "sign in" : "sign up"} right now.`,
      );
      logger.error("Auth action failed", { mode, error: error.message });
      return;
    }

    if (mode === "signUp") {
      const isExistingObfuscatedUser =
        data.user &&
        Array.isArray(data.user.identities) &&
        data.user.identities.length === 0;

      if (isExistingObfuscatedUser) {
        setActionLoading(null);
        setMode("signIn");
        setErrorMessage(
          "An account with this email already exists. Please sign in.",
        );
        logger.info("Sign-up matched existing confirmed account", {
          email: trimmedEmail,
        });
        return;
      }

      if (!data.session) {
        setActionLoading(null);
        enterVerificationMode(
          trimmedEmail,
          60,
          `We sent a 6-digit verification code to ${trimmedEmail}. Enter it below to confirm your account.`,
        );
        logger.info("Sign-up confirmation required", {
          email: trimmedEmail,
          userId: data.user?.id,
        });
        return;
      }
    }

    await refreshSession();
    setActionLoading(null);
    logger.info("Auth action successful", { mode, userId: data.user?.id });
  };

  const handleVerifyOtp = async () => {
    if (!pendingEmail) return;
    const cleanedOtp = otpCode.trim();
    if (cleanedOtp.length !== 6) {
      setErrorMessage("Please enter the 6-digit verification code.");
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);
    setActionLoading("verifyOtp");

    const { data, error } = await verifyEmailOtp(pendingEmail, cleanedOtp);

    if (error) {
      setActionLoading(null);
      setErrorMessage(error.message || "Invalid or expired verification code.");
      logger.error("Email OTP verification failed", {
        email: pendingEmail,
        error: error.message,
      });
      return;
    }

    await refreshSession();
    setActionLoading(null);
    logger.info("Email verified via OTP", {
      email: pendingEmail,
      userId: data.user?.id,
    });
  };

  const handleResendCode = async () => {
    if (!pendingEmail || resendCooldown > 0 || isLoading) return;

    setErrorMessage(null);
    setStatusMessage(null);
    setActionLoading("resend");

    const { error } = await resendSignupConfirmation(pendingEmail);
    setActionLoading(null);

    if (error) {
      setErrorMessage(
        error.message || "Could not resend verification code right now.",
      );
      logger.error("Resend confirmation failed", {
        email: pendingEmail,
        error: error.message,
      });
      return;
    }

    setResendCooldown(60);
    setStatusMessage(`A new verification code was sent to ${pendingEmail}.`);
    logger.info("Signup confirmation code resent", { email: pendingEmail });
  };

  const primaryLabel = mode === "signIn" ? "Sign In" : "Create Account";

  const renderFeedbackBanners = () => (
    <>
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
    </>
  );

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <Stack.Screen options={{ headerShown: false }} />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        <View style={styles.heroSection}>
          <Text style={styles.heroEmoji}>💪</Text>
          <Text style={styles.heroTitle}>GYM Workbook</Text>
          <Text style={styles.heroTagline}>Your AI-Powered Fitness Companion</Text>
        </View>

        <View style={styles.card}>
          <View style={styles.cardInner}>
            <View style={styles.dragHandle} />

        {pendingEmail ? (
          <View style={styles.formContainer}>
            <View style={styles.verifyHeader}>
              <Text style={styles.verifyTitle}>Verify Your Email</Text>
              <Text style={styles.verifySubtitle}>
                Enter the 6-digit code sent to{" "}
                <Text style={styles.verifyEmailText}>{pendingEmail}</Text>
              </Text>
            </View>

            <TextInput
              style={[
                styles.input,
                styles.otpInput,
                otpFocused && styles.inputFocused,
              ]}
              value={otpCode}
              onChangeText={handleOtpChange}
              onFocus={() => setOtpFocused(true)}
              onBlur={() => setOtpFocused(false)}
              placeholder="000000"
              placeholderTextColor="#9ca3af"
              keyboardType="number-pad"
              maxLength={6}
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              editable={!isLoading}
            />

            {renderFeedbackBanners()}

            <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
              <Pressable
                style={[
                  styles.primaryButton,
                  (isLoading || !isOtpValid) && styles.buttonDisabled,
                ]}
                onPress={handleVerifyOtp}
                onPressIn={handlePressIn}
                onPressOut={handlePressOut}
                disabled={isLoading || !isOtpValid}
              >
                {actionLoading === "verifyOtp" ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryButtonText}>Verify Email</Text>
                )}
              </Pressable>
            </Animated.View>

            <View style={styles.verifyActionsRow}>
              <TouchableOpacity
                style={styles.secondaryActionButton}
                onPress={handleResendCode}
                disabled={isLoading || resendCooldown > 0}
              >
                {actionLoading === "resend" ? (
                  <ActivityIndicator size="small" color={Colors.cobalt} />
                ) : (
                  <Text
                    style={[
                      styles.secondaryActionText,
                      (isLoading || resendCooldown > 0) &&
                        styles.secondaryActionDisabled,
                    ]}
                  >
                    {resendCooldown > 0
                      ? `Resend in ${resendCooldown}s`
                      : "Resend Code"}
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.secondaryActionButton}
                onPress={handleBackToSignIn}
                disabled={isLoading}
              >
                <Text style={styles.backActionText}>Back to Sign In</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <>
            <View style={styles.toggleContainer}>
              <TouchableOpacity
                style={styles.toggleTab}
                onPress={() => switchMode("signIn")}
                accessibilityRole="tab"
                accessibilityState={{ selected: mode === "signIn" }}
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
                onPress={() => switchMode("signUp")}
                accessibilityRole="tab"
                accessibilityState={{ selected: mode === "signUp" }}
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
                onChangeText={handleEmailChange}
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
                onChangeText={handlePasswordChange}
                onFocus={() => setPasswordFocused(true)}
                onBlur={() => setPasswordFocused(false)}
                placeholder="Password"
                placeholderTextColor="#9ca3af"
                secureTextEntry
                autoCapitalize="none"
                returnKeyType="done"
                onSubmitEditing={handleSubmit}
                editable={!isLoading}
              />

              {renderFeedbackBanners()}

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
                  accessibilityRole="button"
                >
                  {isLoading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryButtonText}>{primaryLabel}</Text>
                  )}
                </Pressable>
              </Animated.View>
            </View>
          </>
        )}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.navy,
  },
  scrollContent: {
    flexGrow: 1,
  },
  heroSection: {
    minHeight: 200,
    paddingVertical: 32,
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
  cardInner: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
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
    minHeight: 52,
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
  verifyHeader: {
    gap: 6,
    marginBottom: 4,
  },
  verifyTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.navy,
  },
  verifySubtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.slate,
  },
  verifyEmailText: {
    fontWeight: '600',
    color: Colors.navy,
  },
  otpInput: {
    textAlign: 'center',
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: 8,
  },
  verifyActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  secondaryActionButton: {
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  secondaryActionText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.cobalt,
  },
  secondaryActionDisabled: {
    color: Colors.slate,
    opacity: 0.6,
  },
  backActionText: {
    fontSize: 14,
    fontWeight: '500',
    color: Colors.slate,
  },
});
