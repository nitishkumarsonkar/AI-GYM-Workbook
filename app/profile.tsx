import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from "react-native";
import { Stack } from "expo-router";
import { useAuth } from "../context/AuthContext";
import { UserProfile } from "./services/authService";
import { logger } from "../utils/logger";
import { showAlert } from "../utils/alert";
import { Colors, Radii, SharedStyles } from "../constants/theme";
import { formatTitleCase } from "./utils/formatters";

const genderOptions: NonNullable<UserProfile["gender"]>[] = [
  "male",
  "female",
  "non_binary",
  "prefer_not_to_say",
];

const fitnessLevelOptions: NonNullable<UserProfile["fitness_level"]>[] = [
  "beginner",
  "intermediate",
  "advanced",
];

const goalOptions: { value: string; label: string }[] = [
  { value: "mass_gain", label: "Mass Gain" },
  { value: "fat_loss", label: "Fat Loss" },
  { value: "muscle_gain", label: "Muscle Gain" },
  { value: "strength", label: "Strength" },
  { value: "endurance", label: "Endurance" },
  { value: "mobility", label: "Mobility" },
];

const getInitials = (displayName: string | null | undefined, email: string | null | undefined) => {
  if (displayName) {
    const parts = displayName.split(" ").filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    } else if (parts.length === 1) {
      return parts[0].substring(0, 2).toUpperCase();
    }
  }
  if (email) {
    return email.substring(0, 1).toUpperCase();
  }
  return "?";
};

export default function ProfileScreen() {
  const { user, profile, profileLoading, upsertProfile, signOutUser } =
    useAuth();
  const [formState, setFormState] = useState<UserProfile>({});
  const [saving, setSaving] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setFormState(profile);
    }
  }, [profile]);

  const isEditable = Boolean(user);

  const handleChange = <K extends keyof UserProfile>(
    field: K,
    value: UserProfile[K],
  ) => {
    setFormError(null);
    setFormState((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleGoalToggle = (goal: string) => {
    setFormState((prev) => {
      const currentGoals = prev.goals || [];
      if (currentGoals.includes(goal)) {
        return { ...prev, goals: currentGoals.filter((g) => g !== goal) };
      } else {
        return { ...prev, goals: [...currentGoals, goal] };
      }
    });
  };

  const handleSave = async () => {
    if (!user?.id) return;

    const trimmedName = formState.display_name?.trim() ?? "";
    if (!trimmedName) {
      setFormError("Display Name cannot be empty.");
      return;
    }

    if (formState.age !== null && formState.age !== undefined) {
      if (!Number.isInteger(formState.age) || formState.age < 13 || formState.age > 120) {
        setFormError("Age must be a whole number between 13 and 120.");
        return;
      }
    }

    setFormError(null);
    setSaving(true);
    try {
      const payload: UserProfile = {
        display_name: trimmedName,
        age: formState.age ?? null,
        gender: formState.gender ?? null,
        bio: formState.bio?.trim() ?? null,
        note: formState.note?.trim() ? formState.note.trim() : null,
        fitness_level: formState.fitness_level ?? null,
        goals: formState.goals ?? null,
      };
      await upsertProfile(payload);
      showAlert("Profile updated");
      logger.info("Profile saved via UI", { userId: user.id });
      setIsEditOpen(false); // Close edit form on save
    } catch (error) {
      showAlert("Unable to save profile", "Please try again later.");
      logger.error("Profile save failed", { error, userId: user.id });
    } finally {
      setSaving(false);
    }
  };

  const infoItems = useMemo(() => {
    const goalsList = profile?.goals?.map(g => goalOptions.find(o => o.value === g)?.label || g).join(", ") || "Not set";
    const fitnessLevel = profile?.fitness_level ? profile.fitness_level.charAt(0).toUpperCase() + profile.fitness_level.slice(1) : "Not set";

    return [
      { label: "Email", value: user?.email ?? "-" },
      { label: "Name", value: profile?.display_name?.trim() || "Not set" },
      {
        label: "Age",
        value: profile?.age ? `${profile.age} years` : "Not set",
      },
      {
        label: "Gender",
        value: profile?.gender ? formatTitleCase(profile.gender) : "Not set",
      },
      {
        label: "Fitness Level",
        value: fitnessLevel,
      },
      {
        label: "Goals",
        value: goalsList,
      },
    ];
  }, [profile, user?.email]);

  const initials = getInitials(profile?.display_name, user?.email);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 80 : 0}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Stack.Screen options={{ title: "Your Profile" }} />
        
        {/* Avatar Section */}
        <View style={styles.avatarContainer}>
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarInitials}>{initials}</Text>
          </View>
          <Text style={styles.avatarName}>{profile?.display_name?.trim() || user?.email || "User"}</Text>
          {Boolean(profile?.display_name?.trim()) && (
            <Text style={styles.avatarEmail}>{user?.email}</Text>
          )}
        </View>

        <View style={styles.headerRow}>
          <Text style={styles.heading}>About You</Text>
          <TouchableOpacity
            onPress={() => setIsEditOpen(!isEditOpen)}
            style={styles.pencilButton}
          >
            <Text style={styles.pencilIcon}>✎</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.subheading}>
          Manage the info we use to personalize your experience.
        </Text>

        {!isEditOpen && (
          <View style={styles.card}>
            {infoItems.map((item) => (
              <View key={item.label} style={styles.infoRow}>
                <Text style={styles.infoLabel}>{item.label}</Text>
                <View style={styles.infoValuePill}>
                  <Text style={styles.infoValue}>{item.value}</Text>
                </View>
              </View>
            ))}
          </View>
        )}

        <View style={styles.card}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle}>Bio</Text>
            <View style={styles.sectionDivider} />
          </View>
          {isEditOpen ? (
            <TextInput
              style={[styles.input, styles.textArea]}
              value={formState.bio ?? ""}
              onChangeText={(text) => handleChange("bio", text)}
              placeholder="Tell us about your goals..."
              multiline
              numberOfLines={4}
              editable={isEditable}
            />
          ) : (
            <Text style={styles.noteText}>
              {profile?.bio || "No bio added."}
            </Text>
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle}>Note</Text>
            <View style={styles.sectionDivider} />
          </View>
          {isEditOpen ? (
            <TextInput
              style={[styles.input, styles.textArea, { height: 80 }]}
              value={formState.note ?? ""}
              onChangeText={(text) => handleChange("note", text)}
              placeholder="Add a personal note..."
              multiline
              numberOfLines={3}
              editable={isEditable}
            />
          ) : (
            <Text style={styles.noteText}>
              {profile?.note || "No note added."}
            </Text>
          )}
        </View>

        {isEditOpen && (
          <View style={styles.card}>
            <View style={styles.sectionTitleRow}>
              <Text style={styles.sectionTitle}>Edit Details</Text>
              <View style={styles.sectionDivider} />
            </View>

            <Text style={styles.inputLabel}>Display Name</Text>
            <TextInput
              style={styles.input}
              value={formState.display_name ?? ""}
              onChangeText={(text) => handleChange("display_name", text)}
              placeholder="e.g. Alex Strong"
              editable={isEditable}
            />

            <Text style={styles.inputLabel}>Age</Text>
            <TextInput
              style={styles.input}
              value={formState.age != null ? String(formState.age) : ""}
              onChangeText={(text) => {
                const digits = text.replace(/[^0-9]/g, "");
                handleChange("age", digits ? Number(digits) : null);
              }}
              keyboardType="numeric"
              placeholder="25"
              editable={isEditable}
            />

            <Text style={styles.inputLabel}>Gender</Text>
            <View style={styles.genderRow}>
              {genderOptions.map((option) => {
                const isSelected = formState.gender === option;
                return (
                  <TouchableOpacity
                    key={option}
                    style={[
                      styles.genderChip,
                      isSelected && styles.genderChipSelected,
                    ]}
                    onPress={() => handleChange("gender", option)}
                    disabled={!isEditable}
                  >
                    <Text
                      style={[
                        styles.genderChipText,
                        isSelected && styles.genderChipTextSelected,
                      ]}
                    >
                      {formatTitleCase(option)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.inputLabel}>Fitness Level</Text>
            <View style={styles.chipRow}>
              {fitnessLevelOptions.map((option) => {
                const isSelected = formState.fitness_level === option;
                return (
                  <TouchableOpacity
                    key={option}
                    style={[
                      styles.chip,
                      isSelected && styles.chipSelected,
                    ]}
                    onPress={() => handleChange("fitness_level", option)}
                    disabled={!isEditable}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        isSelected && styles.chipTextSelected,
                      ]}
                    >
                      {option.charAt(0).toUpperCase() + option.slice(1)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.inputLabel}>Goals</Text>
            <View style={styles.chipRow}>
              {goalOptions.map((option) => {
                const isSelected = formState.goals?.includes(option.value);
                return (
                  <TouchableOpacity
                    key={option.value}
                    style={[
                      styles.chip,
                      isSelected && styles.chipSelected,
                    ]}
                    onPress={() => handleGoalToggle(option.value)}
                    disabled={!isEditable}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        isSelected && styles.chipTextSelected,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

          </View>
        )}

        {isEditOpen && formError ? (
          <Text style={styles.formErrorText}>{formError}</Text>
        ) : null}

        {isEditOpen && isEditable && (
          <TouchableOpacity
            style={[
              styles.primaryButton,
              (saving || profileLoading) && styles.buttonDisabled,
            ]}
            onPress={handleSave}
            disabled={saving || profileLoading}
          >
            {saving || profileLoading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryButtonText}>Save Changes</Text>
            )}
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={signOutUser}
        >
          <Text style={styles.secondaryButtonText}>Sign Out</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  content: {
    padding: 20,
    paddingBottom: 140,
  },
  avatarContainer: {
    alignItems: 'center',
    marginBottom: 24,
  },
  avatarCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: Colors.cobalt,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  avatarInitials: {
    color: Colors.white,
    fontSize: 28,
    fontWeight: '700',
  },
  avatarName: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.navy,
    textAlign: 'center',
  },
  avatarEmail: {
    fontSize: 13,
    color: Colors.slate,
    textAlign: 'center',
    marginTop: 4,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  pencilButton: {
    padding: 6,
  },
  pencilIcon: {
    fontSize: 22,
    color: Colors.cobalt,
  },
  heading: {
    fontSize: 28,
    fontWeight: "700",
    color: Colors.navy,
  },
  subheading: {
    fontSize: 14,
    color: Colors.slate,
    marginBottom: 20,
  },
  card: {
    ...SharedStyles.surfaceCard,
    padding: 20,
    marginBottom: 20,
  },
  infoRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: 'center',
    marginBottom: 12,
  },
  infoLabel: {
    color: Colors.slate,
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  infoValuePill: {
    backgroundColor: Colors.tintSubtle,
    borderRadius: Radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  infoValue: {
    color: Colors.navy,
    fontWeight: "600",
    fontSize: 14,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: Colors.navy,
  },
  sectionDivider: {
    flex: 1,
    height: 1,
    backgroundColor: Colors.divider,
    marginLeft: 10,
  },
  noteText: {
    fontSize: 15,
    color: Colors.slate,
    lineHeight: 22,
    fontStyle: "italic",
  },

  inputLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: Colors.navy,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.tile,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: Colors.navy,
    backgroundColor: Colors.surface,
    marginBottom: 14,
  },
  textArea: {
    height: 100,
    textAlignVertical: "top",
  },
  genderRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 14,
  },
  genderChip: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.full,
    paddingHorizontal: 14,
    paddingVertical: 7,
    backgroundColor: Colors.surface,
  },
  genderChipSelected: {
    backgroundColor: Colors.cobaltTint,
    borderColor: Colors.highlightBorder,
  },
  genderChipText: {
    fontSize: 13,
    color: Colors.slate,
    textTransform: "capitalize",
  },
  genderChipTextSelected: {
    color: Colors.cobalt,
    fontWeight: "700",
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 14,
  },
  chip: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.full,
    paddingHorizontal: 14,
    paddingVertical: 7,
    backgroundColor: Colors.surface,
  },
  chipSelected: {
    backgroundColor: Colors.cobaltTint,
    borderColor: Colors.highlightBorder,
  },
  chipText: {
    fontSize: 13,
    color: Colors.slate,
  },
  chipTextSelected: {
    color: Colors.cobalt,
    fontWeight: "700",
  },
  primaryButton: {
    backgroundColor: Colors.cobalt,
    borderRadius: Radii.tile,
    paddingVertical: 16,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
    width: "100%",
    ...SharedStyles.ctaShadow,
  },
  primaryButtonText: {
    color: Colors.white,
    fontSize: 16,
    fontWeight: "700",
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  formErrorText: {
    color: Colors.danger,
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 10,
    textAlign: "center",
  },
  secondaryButton: {
    paddingVertical: 16,
    alignItems: "center",
    marginTop: 8,
  },
  secondaryButtonText: {
    color: Colors.danger,
    fontSize: 15,
    fontWeight: "700",
  },
});
