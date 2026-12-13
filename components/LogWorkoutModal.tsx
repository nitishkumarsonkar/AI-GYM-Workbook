import React from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Exercise, PlannedSet, WeightUnit } from "../app/types";
import { Colors, Radii, SharedStyles } from "../constants/theme";

type LogWorkoutModalProps = {
  visible: boolean;
  exercises: Exercise[];
  dayName: string;
  getExerciseSets: (day: string, exerciseId: number) => PlannedSet[];
  getWeightUnit?: (exerciseId: number) => WeightUnit;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  saving?: boolean;
};

function formatSetsSummary(sets: PlannedSet[], unit: WeightUnit): string {
  if (!sets.length) return "No sets configured";
  const parts = sets.map((s) => {
    const weightKg = Number(s.weight);
    const w = s.weight.trim()
      ? unit === "lbs" && Number.isFinite(weightKg)
        ? String(Number((weightKg * 2.2046226218).toFixed(1)))
        : s.weight.trim()
      : "";
    const r = s.reps.trim();
    if (w && r) return `${w}${unit}×${r}`;
    if (w) return `${w}${unit}`;
    if (r) return `${r} reps`;
    return `Set ${s.set}`;
  });
  return `${sets.length} sets · ${parts.join(", ")}`;
}

/**
 * Confirmation bottom-sheet modal for logging/updating all pending exercises for today.
 */
export default function LogWorkoutModal({
  visible,
  exercises,
  dayName,
  getExerciseSets,
  getWeightUnit = () => "kg",
  onClose,
  onConfirm,
  saving = false,
}: LogWorkoutModalProps) {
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
        <View style={styles.card}>
          <View style={styles.dragHandle} />

          <Text style={styles.title}>Log Today's Effort</Text>
          <Text style={styles.subtitle}>
            {exercises.length} exercise{exercises.length === 1 ? "" : "s"} to log for {dayName}
          </Text>

          <ScrollView
            style={styles.scrollArea}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.summaryList}>
              {exercises.map((ex, idx) => {
                const sets = getExerciseSets(dayName, ex.id);
                const unit = getWeightUnit(ex.id);
                return (
                  <View
                    key={ex.id}
                    style={[
                      styles.summaryRow,
                      idx < exercises.length - 1 && styles.summaryRowBorder,
                    ]}
                  >
                    <Text style={styles.summaryName} numberOfLines={1}>
                      {idx + 1}. {ex.name}
                    </Text>
                    <Text style={styles.summaryMeta}>
                      {formatSetsSummary(sets, unit)}
                    </Text>
                  </View>
                );
              })}
            </View>
          </ScrollView>

          <View style={styles.actions}>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={onClose}
              disabled={saving}
              accessibilityRole="button"
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.saveButton, saving && styles.saveButtonDisabled]}
              onPress={onConfirm}
              disabled={saving}
              accessibilityRole="button"
            >
              <Text style={styles.saveText}>
                {saving ? "Saving…" : `Log All (${exercises.length})`}
              </Text>
            </TouchableOpacity>
          </View>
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
  card: {
    backgroundColor: Colors.surface,
    padding: 20,
    paddingTop: 12,
    borderTopLeftRadius: Radii.card,
    borderTopRightRadius: Radii.card,
    maxHeight: "82%",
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
    fontSize: 15,
    fontWeight: "700",
    color: Colors.cobalt,
    textTransform: "capitalize",
    marginBottom: 14,
  },
  scrollArea: {
    maxHeight: 280,
    marginBottom: 18,
  },
  summaryList: {
    borderRadius: Radii.tile,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.canvas,
    paddingHorizontal: 12,
  },
  summaryRow: {
    paddingVertical: 10,
  },
  summaryRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  summaryName: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.navy,
    textTransform: "capitalize",
  },
  summaryMeta: {
    fontSize: 12,
    fontWeight: "500",
    color: Colors.slate,
    marginTop: 2,
  },
  actions: {
    flexDirection: "row",
    gap: 12,
  },
  cancelButton: {
    flex: 1,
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
  saveButton: {
    flex: 1,
    backgroundColor: Colors.cobalt,
    height: 48,
    borderRadius: Radii.tile,
    alignItems: "center",
    justifyContent: "center",
    ...SharedStyles.ctaShadow,
  },
  saveButtonDisabled: {
    opacity: 0.65,
  },
  saveText: {
    fontWeight: "700",
    color: Colors.white,
  },
});
