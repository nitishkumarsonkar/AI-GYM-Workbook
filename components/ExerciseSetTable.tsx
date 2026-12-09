import React from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import { Link } from "expo-router";
import { Exercise, PlannedSet } from "../app/types";
import { Colors, Radii, SharedStyles } from "../constants/theme";

type ExerciseSetTableProps = {
  exercise: Exercise;
  index: number;
  sets: PlannedSet[];
  onChangeSets: (nextSets: PlannedSet[]) => void;
  onRemoveExercise: (exercise: Exercise) => void;
};

/**
 * Displays an exercise card with a compact header (tappable name -> exercise detail)
 * and an editable Set / Weight (kg) / Reps table.
 */
export default function ExerciseSetTable({
  exercise,
  index,
  sets,
  onChangeSets,
  onRemoveExercise,
}: ExerciseSetTableProps) {
  const handleFieldChange = (
    rowIndex: number,
    field: "weight" | "reps",
    value: string,
  ) => {
    const nextSets = sets.map((row, idx) =>
      idx === rowIndex ? { ...row, [field]: value } : row,
    );
    onChangeSets(nextSets);
  };

  const handleAddSet = () => {
    const lastSet = sets[sets.length - 1];
    const nextSet: PlannedSet = {
      set: sets.length + 1,
      weight: lastSet ? lastSet.weight : "",
      reps: lastSet ? lastSet.reps : "",
    };
    onChangeSets([...sets, nextSet]);
  };

  const handleRemoveSet = (rowIndex: number) => {
    if (sets.length <= 1) return;
    const nextSets = sets
      .filter((_, idx) => idx !== rowIndex)
      .map((row, idx) => ({ ...row, set: idx + 1 }));
    onChangeSets(nextSets);
  };

  return (
    <View style={styles.cardContainer}>
      {/* Compact Header (No Thumbnail) */}
      <View style={styles.cardHeader}>
        <View style={styles.indexBadge}>
          <Text style={styles.indexText}>{index + 1}</Text>
        </View>

        <Link href={`/exercise/${exercise.id}`} asChild>
          <TouchableOpacity
            style={styles.nameButton}
            activeOpacity={0.7}
            accessibilityRole="link"
            accessibilityLabel={`View details for ${exercise.name}`}
          >
            <Text style={styles.exerciseName} numberOfLines={2}>
              {exercise.name}
            </Text>
            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
        </Link>

        <TouchableOpacity
          style={styles.removeButton}
          onPress={() => onRemoveExercise(exercise)}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${exercise.name}`}
        >
          <Text style={styles.removeButtonText}>✕</Text>
        </TouchableOpacity>
      </View>

      {/* Set / Weight / Reps Table */}
      <View style={styles.table}>
        <View style={styles.tableHeaderRow}>
          <Text style={[styles.headerCell, styles.setCol]}>SET</Text>
          <Text style={[styles.headerCell, styles.inputCol]}>WEIGHT (kg)</Text>
          <Text style={[styles.headerCell, styles.inputCol]}>REPS</Text>
          <View style={styles.actionCol} />
        </View>

        {sets.map((row, rowIndex) => (
          <View
            key={`${exercise.id}-set-${rowIndex}`}
            style={[
              styles.tableRow,
              rowIndex % 2 === 1 && styles.tableRowAlt,
            ]}
          >
            <View style={styles.setCol}>
              <View style={styles.setPill}>
                <Text style={styles.setNumber}>{row.set}</Text>
              </View>
            </View>

            <View style={styles.inputCol}>
              <TextInput
                style={styles.input}
                value={row.weight}
                onChangeText={(val) =>
                  handleFieldChange(rowIndex, "weight", val)
                }
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={Colors.slate}
                returnKeyType="done"
                accessibilityLabel={`Set ${row.set} weight in kg`}
              />
            </View>

            <View style={styles.inputCol}>
              <TextInput
                style={styles.input}
                value={row.reps}
                onChangeText={(val) =>
                  handleFieldChange(rowIndex, "reps", val)
                }
                keyboardType="number-pad"
                placeholder="0"
                placeholderTextColor={Colors.slate}
                returnKeyType="done"
                accessibilityLabel={`Set ${row.set} reps`}
              />
            </View>

            <View style={styles.actionCol}>
              {sets.length > 1 ? (
                <TouchableOpacity
                  style={styles.removeRowBtn}
                  onPress={() => handleRemoveSet(rowIndex)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove set ${row.set}`}
                >
                  <Text style={styles.removeRowText}>−</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        ))}

        <TouchableOpacity
          style={styles.addSetButton}
          onPress={handleAddSet}
          activeOpacity={0.75}
          accessibilityRole="button"
        >
          <Text style={styles.addSetText}>+ Add Set</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cardContainer: {
    ...SharedStyles.surfaceCard,
    padding: 16,
    marginBottom: 14,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
    gap: 10,
  },
  indexBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.cobaltTint,
    justifyContent: "center",
    alignItems: "center",
  },
  indexText: {
    color: Colors.cobalt,
    fontWeight: "700",
    fontSize: 13,
    fontVariant: ["tabular-nums"],
  },
  nameButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  exerciseName: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: "700",
    color: Colors.navy,
    textTransform: "capitalize",
  },
  chevron: {
    fontSize: 20,
    fontWeight: "600",
    color: Colors.cobalt,
    lineHeight: 22,
  },
  removeButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.surface,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: Colors.border,
  },
  removeButtonText: {
    color: Colors.danger,
    fontSize: 12,
    fontWeight: "700",
  },
  table: {
    borderRadius: Radii.tile,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
    backgroundColor: Colors.surface,
  },
  tableHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.tintSubtle,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  headerCell: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.slate,
    letterSpacing: 0.6,
    textAlign: "center",
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  tableRowAlt: {
    backgroundColor: "rgba(37, 56, 91, 0.02)",
  },
  setCol: {
    width: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  inputCol: {
    flex: 1,
    paddingHorizontal: 6,
  },
  actionCol: {
    width: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  setPill: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.tintSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  setNumber: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.navy,
    fontVariant: ["tabular-nums"],
  },
  input: {
    height: 36,
    borderRadius: Radii.pill,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.canvas,
    textAlign: "center",
    fontSize: 14,
    fontWeight: "600",
    color: Colors.navy,
    fontVariant: ["tabular-nums"],
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  removeRowBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.dangerTint,
    alignItems: "center",
    justifyContent: "center",
  },
  removeRowText: {
    color: Colors.danger,
    fontSize: 15,
    fontWeight: "700",
    lineHeight: 17,
  },
  addSetButton: {
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.cobaltTintRow,
  },
  addSetText: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.cobalt,
  },
});
