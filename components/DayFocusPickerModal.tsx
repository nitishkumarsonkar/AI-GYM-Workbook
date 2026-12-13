import React, { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { DAY_FOCUS_PRESETS } from "../app/types";
import { Colors, Radii, SharedStyles } from "../constants/theme";

type DayFocusPickerModalProps = {
  visible: boolean;
  dayName: string;
  currentFocus: string;
  onClose: () => void;
  onSelectFocus: (focus: string) => void | Promise<unknown>;
};

/**
 * Bottom-sheet picker allowing users to switch a weekday's focus between
 * preset splits (Push, Pull, Legs, Back & Biceps, Rest Day, etc.) or a custom label.
 */
export default function DayFocusPickerModal({
  visible,
  dayName,
  currentFocus,
  onClose,
  onSelectFocus,
}: DayFocusPickerModalProps) {
  const [customFocus, setCustomFocus] = useState("");

  useEffect(() => {
    if (!visible) return;
    const isPreset = DAY_FOCUS_PRESETS.some(
      (preset) => preset.toLowerCase() === currentFocus.trim().toLowerCase(),
    );
    setCustomFocus(isPreset ? "" : currentFocus);
  }, [visible, currentFocus]);

  const handleSelect = (focus: string) => {
    const trimmed = focus.trim();
    if (!trimmed) return;
    onSelectFocus(trimmed);
    onClose();
  };

  const trimmedCustom = customFocus.trim();
  const canSaveCustom = trimmedCustom.length > 0;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Pressable style={styles.backdropDismiss} onPress={onClose} />

        <View style={styles.card}>
          <View style={styles.dragHandle} />

          <Text style={styles.title}>Change Day Focus</Text>
          <Text style={styles.subtitle}>
            {dayName} · Currently {currentFocus}
          </Text>

          <ScrollView
            style={styles.scrollArea}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.sectionLabel}>PRESET SPLITS</Text>
            <View style={styles.chipsWrap}>
              {DAY_FOCUS_PRESETS.map((preset) => {
                const isSelected =
                  preset.toLowerCase() === currentFocus.trim().toLowerCase();
                return (
                  <TouchableOpacity
                    key={preset}
                    style={[styles.chip, isSelected && styles.chipSelected]}
                    onPress={() => handleSelect(preset)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        isSelected && styles.chipTextSelected,
                      ]}
                    >
                      {preset}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.sectionLabel}>OR CUSTOM FOCUS</Text>
            <View style={styles.customRow}>
              <TextInput
                value={customFocus}
                onChangeText={setCustomFocus}
                placeholder="e.g. Shoulders & Traps"
                placeholderTextColor={Colors.slate}
                maxLength={60}
                returnKeyType="done"
                onSubmitEditing={() => {
                  if (canSaveCustom) handleSelect(trimmedCustom);
                }}
                style={styles.input}
              />
              <TouchableOpacity
                style={[
                  styles.saveCustomButton,
                  !canSaveCustom && styles.saveCustomButtonDisabled,
                ]}
                onPress={() => handleSelect(trimmedCustom)}
                disabled={!canSaveCustom}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                <Text style={styles.saveCustomText}>Save</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>

          <TouchableOpacity
            style={styles.cancelButton}
            onPress={onClose}
            accessibilityRole="button"
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(37,56,91,0.45)",
    justifyContent: "flex-end",
  },
  backdropDismiss: {
    flex: 1,
  },
  card: {
    backgroundColor: Colors.surface,
    padding: 20,
    paddingTop: 12,
    borderTopLeftRadius: Radii.card,
    borderTopRightRadius: Radii.card,
    maxHeight: "84%",
  },
  dragHandle: {
    width: 36,
    height: 4,
    backgroundColor: Colors.borderStrong,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: "700",
    color: Colors.navy,
  },
  subtitle: {
    marginTop: 4,
    fontSize: 14,
    fontWeight: "600",
    color: Colors.cobalt,
    marginBottom: 14,
  },
  scrollArea: {
    maxHeight: 360,
    marginBottom: 16,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.slate,
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  chipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 18,
  },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: Radii.full,
    backgroundColor: Colors.canvas,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  chipSelected: {
    backgroundColor: Colors.cobaltTint,
    borderColor: Colors.cobalt,
  },
  chipText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.navy,
  },
  chipTextSelected: {
    color: Colors.cobalt,
    fontWeight: "700",
  },
  customRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 4,
  },
  input: {
    flex: 1,
    height: 46,
    borderRadius: Radii.tile,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.canvas,
    paddingHorizontal: 14,
    fontSize: 14,
    fontWeight: "500",
    color: Colors.navy,
  },
  saveCustomButton: {
    height: 46,
    paddingHorizontal: 18,
    borderRadius: Radii.tile,
    backgroundColor: Colors.cobalt,
    alignItems: "center",
    justifyContent: "center",
    ...SharedStyles.ctaShadow,
  },
  saveCustomButtonDisabled: {
    opacity: 0.45,
    shadowOpacity: 0,
    elevation: 0,
  },
  saveCustomText: {
    color: Colors.white,
    fontWeight: "700",
    fontSize: 14,
  },
  cancelButton: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    height: 48,
    borderRadius: Radii.tile,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.surface,
  },
  cancelText: {
    fontWeight: "700",
    color: Colors.navy,
  },
});
