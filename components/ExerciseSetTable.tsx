import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Dimensions,
  Modal,
  PanResponder,
  Pressable,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import { Link } from "expo-router";
import { Exercise, PlannedSet, WeightUnit } from "../app/types";
import { Colors, Radii, SharedStyles } from "../constants/theme";

const KG_PER_LB = 1 / 2.2046226218;

const WEIGHT_UNIT_OPTIONS: { value: WeightUnit; label: string }[] = [
  { value: "kg", label: "Kilograms (kg)" },
  { value: "lbs", label: "Pounds (lbs)" },
];

function formatWeightForUnit(weightKg: string, unit: WeightUnit): string {
  if (!weightKg.trim()) return "";
  const value = Number(weightKg);
  if (!Number.isFinite(value)) return weightKg;
  if (unit === "kg") return weightKg;
  return String(Number((value / KG_PER_LB).toFixed(1)));
}

function toStoredKg(displayValue: string, unit: WeightUnit): string {
  const trimmed = displayValue.trim();
  if (!trimmed) return "";
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return displayValue;
  if (unit === "kg") return displayValue;
  return String(Number((value * KG_PER_LB).toFixed(4)));
}

const SWIPE_THRESHOLD = 10;

function SwipeField({
  children,
  inputRef,
  isFocused,
  onSwipe,
  onSwipeActiveChange,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  inputRef: React.RefObject<TextInput | null>;
  isFocused: boolean;
  onSwipe: (direction: "up" | "down") => void;
  onSwipeActiveChange?: (active: boolean) => void;
  accessibilityLabel: string;
}) {
  const [swipeDir, setSwipeDir] = useState<"up" | "down" | null>(null);
  const stateRef = useRef({
    isFocused,
    onSwipe,
    onSwipeActiveChange,
    inputRef,
  });
  stateRef.current = {
    isFocused,
    onSwipe,
    onSwipeActiveChange,
    inputRef,
  };

  useEffect(() => {
    return () => {
      stateRef.current.onSwipeActiveChange?.(false);
    };
  }, []);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: () => !stateRef.current.isFocused,
        onMoveShouldSetPanResponderCapture: (_, gesture) =>
          Math.abs(gesture.dy) >= SWIPE_THRESHOLD &&
          Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          stateRef.current.onSwipeActiveChange?.(true);
        },
        onPanResponderMove: (_, gesture) => {
          const isVertical =
            Math.abs(gesture.dy) >= SWIPE_THRESHOLD &&
            Math.abs(gesture.dy) > Math.abs(gesture.dx);
          if (isVertical) {
            setSwipeDir(gesture.dy < 0 ? "up" : "down");
          } else {
            setSwipeDir(null);
          }
        },
        onPanResponderRelease: (_, gesture) => {
          stateRef.current.onSwipeActiveChange?.(false);
          setSwipeDir(null);
          const isVertical =
            Math.abs(gesture.dy) >= SWIPE_THRESHOLD &&
            Math.abs(gesture.dy) > Math.abs(gesture.dx);
          if (isVertical) {
            stateRef.current.onSwipe(gesture.dy < 0 ? "up" : "down");
            return;
          }
          if (
            !stateRef.current.isFocused &&
            Math.abs(gesture.dx) < SWIPE_THRESHOLD &&
            Math.abs(gesture.dy) < SWIPE_THRESHOLD
          ) {
            stateRef.current.inputRef.current?.focus();
          }
        },
        onPanResponderTerminate: () => {
          stateRef.current.onSwipeActiveChange?.(false);
          setSwipeDir(null);
        },
      }),
    [],
  );

  return (
    <View
      style={styles.inputCol}
      {...panResponder.panHandlers}
      accessibilityHint={`Swipe up to increase or swipe down to decrease ${accessibilityLabel}`}
    >
      <View
        style={styles.swipeInputWrapper}
        pointerEvents={isFocused ? "auto" : "none"}
      >
        {children}
        {swipeDir ? (
          <View style={styles.swipeActiveOverlay} pointerEvents="none">
            <Text style={styles.swipeDirectionText}>
              {swipeDir === "up" ? "▲" : "▼"}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function WeightInput({
  weightKg,
  unit,
  rowNumber,
  onCommit,
  onSwipeActiveChange,
}: {
  weightKg: string;
  unit: WeightUnit;
  rowNumber: number;
  onCommit: (value: string) => void;
  onSwipeActiveChange?: (active: boolean) => void;
}) {
  const inputRef = useRef<TextInput>(null);
  const [draft, setDraft] = useState(() => formatWeightForUnit(weightKg, unit));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(formatWeightForUnit(weightKg, unit));
  }, [weightKg, unit, focused]);

  const handleChangeText = (next: string) => {
    setDraft(next);
    onCommit(toStoredKg(next, unit));
  };

  const commit = () => {
    const trimmed = draft.trim();
    const normalized =
      trimmed.endsWith(".") && Number.isFinite(Number(trimmed))
        ? String(Number(trimmed))
        : draft;
    if (normalized !== draft) setDraft(normalized);
    onCommit(toStoredKg(normalized, unit));
    setFocused(false);
  };

  const adjust = (direction: "up" | "down") => {
    const current = Number(draft);
    const currentValue = Number.isFinite(current) && current >= 0 ? current : 0;
    const nextValue = Math.max(0, currentValue + (direction === "up" ? 1 : -1));
    const next = String(Number(nextValue.toFixed(4)));
    setDraft(next);
    onCommit(toStoredKg(next, unit));
  };

  return (
    <SwipeField
      inputRef={inputRef}
      isFocused={focused}
      onSwipe={adjust}
      onSwipeActiveChange={onSwipeActiveChange}
      accessibilityLabel={`set ${rowNumber} weight`}
    >
      <TextInput
        ref={inputRef}
        style={styles.input}
        value={draft}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChangeText={handleChangeText}
        onEndEditing={commit}
        keyboardType="decimal-pad"
        placeholder="0"
        placeholderTextColor={Colors.slate}
        returnKeyType="done"
        accessibilityLabel={`Set ${rowNumber} weight in ${unit}`}
      />
    </SwipeField>
  );
}

function RepsInput({
  value,
  rowNumber,
  onChangeText,
  onSwipe,
  onSwipeActiveChange,
}: {
  value: string;
  rowNumber: number;
  onChangeText: (value: string) => void;
  onSwipe: (direction: "up" | "down") => void;
  onSwipeActiveChange?: (active: boolean) => void;
}) {
  const inputRef = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);

  return (
    <SwipeField
      inputRef={inputRef}
      isFocused={focused}
      onSwipe={onSwipe}
      onSwipeActiveChange={onSwipeActiveChange}
      accessibilityLabel={`set ${rowNumber} reps`}
    >
      <TextInput
        ref={inputRef}
        style={styles.input}
        value={value}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChangeText={onChangeText}
        keyboardType="number-pad"
        placeholder="0"
        placeholderTextColor={Colors.slate}
        returnKeyType="done"
        accessibilityLabel={`Set ${rowNumber} reps`}
      />
    </SwipeField>
  );
}

function adjustReps(value: string, direction: "up" | "down"): string {
  const delta = direction === "up" ? 1 : -1;
  const trimmed = value.trim();
  const range = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
  if (range) {
    const lower = Math.max(0, Number(range[1]) + delta);
    const upper = Math.max(0, Number(range[2]) + delta);
    return `${lower}-${upper}`;
  }
  const current = Number(trimmed);
  const currentValue = Number.isFinite(current) && current >= 0 ? current : 0;
  return String(Math.max(0, currentValue + delta));
}

type ExerciseSetTableProps = {
  exercise: Exercise;
  index: number;
  sets: PlannedSet[];
  weightUnit?: WeightUnit;
  onChangeSets: (nextSets: PlannedSet[]) => void;
  onWeightUnitChange?: (unit: WeightUnit) => void;
  onRemoveExercise?: (exercise: Exercise) => void;
  onSwipeActiveChange?: (active: boolean) => void;
  showLogButton?: boolean;
  isLogged?: boolean;
  needsUpdate?: boolean;
  logging?: boolean;
  onPressLog?: (exercise: Exercise) => void;
};

/**
 * Displays an exercise card with a compact header (tappable name -> exercise detail),
 * an editable Set / Weight (kg) / Reps table, and an optional Today log button.
 */
export default function ExerciseSetTable({
  exercise,
  index,
  sets,
  weightUnit = "kg",
  onChangeSets,
  onWeightUnitChange,
  onRemoveExercise,
  onSwipeActiveChange,
  showLogButton = false,
  isLogged = false,
  needsUpdate = false,
  logging = false,
  onPressLog,
}: ExerciseSetTableProps) {
  const [dropdownVisible, setDropdownVisible] = useState(false);
  const [dropdownPos, setDropdownPos] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const unitButtonRef = useRef<View>(null);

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

  const handleOpenUnitDropdown = () => {
    if (unitButtonRef.current?.measureInWindow) {
      unitButtonRef.current.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0) {
          const screenWidth = Dimensions.get("window").width;
          const menuWidth = Math.max(width, 168);
          const clampedLeft = Math.max(
            12,
            Math.min(x, screenWidth - menuWidth - 12),
          );
          setDropdownPos({
            top: y + height + 4,
            left: clampedLeft,
            width: menuWidth,
          });
        } else {
          setDropdownPos(null);
        }
        setDropdownVisible(true);
      });
      return;
    }
    setDropdownPos(null);
    setDropdownVisible(true);
  };

  const handleSelectWeightUnit = (nextUnit: WeightUnit) => {
    setDropdownVisible(false);
    if (nextUnit === weightUnit) return;
    onWeightUnitChange?.(nextUnit);
  };

  const adjustRepsForSet = (rowIndex: number, direction: "up" | "down") => {
    handleFieldChange(
      rowIndex,
      "reps",
      adjustReps(sets[rowIndex]?.reps ?? "", direction),
    );
  };

  const isButtonDisabled = (isLogged && !needsUpdate) || logging;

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

        {isLogged ? (
          <View
            style={[
              styles.loggedBadge,
              needsUpdate && styles.updatedBadge,
            ]}
          >
            <Text
              style={[
                styles.loggedBadgeText,
                needsUpdate && styles.updatedBadgeText,
              ]}
            >
              {needsUpdate ? "Edited" : "✓ Logged"}
            </Text>
          </View>
        ) : null}

        {onRemoveExercise ? (
          <TouchableOpacity
            style={styles.removeButton}
            onPress={() => onRemoveExercise(exercise)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${exercise.name}`}
          >
            <Text style={styles.removeButtonText}>✕</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Set / Weight / Reps Table */}
      <View style={styles.table}>
        <View style={styles.tableHeaderRow}>
          <Text style={[styles.headerCell, styles.setCol]}>SET</Text>
          <View
            ref={unitButtonRef}
            collapsable={false}
            style={styles.inputCol}
          >
            <TouchableOpacity
              style={styles.weightUnitButton}
              onPress={handleOpenUnitDropdown}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ expanded: dropdownVisible }}
              accessibilityLabel={`Change weight unit, currently ${weightUnit}`}
              accessibilityHint="Opens a dropdown to choose between kilograms and pounds"
            >
              <Text style={styles.headerCell}>WEIGHT ({weightUnit})</Text>
              <Text style={styles.dropdownChevron}>
                {dropdownVisible ? "▴" : "▾"}
              </Text>
            </TouchableOpacity>
          </View>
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

            <WeightInput
              key={`${exercise.id}-${rowIndex}-${weightUnit}`}
              weightKg={row.weight}
              unit={weightUnit}
              rowNumber={row.set}
              onCommit={(value) => handleFieldChange(rowIndex, "weight", value)}
              onSwipeActiveChange={onSwipeActiveChange}
            />

            <RepsInput
              value={row.reps}
              rowNumber={row.set}
              onChangeText={(val) =>
                handleFieldChange(rowIndex, "reps", val)
              }
              onSwipe={(direction) => adjustRepsForSet(rowIndex, direction)}
              onSwipeActiveChange={onSwipeActiveChange}
            />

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

      {showLogButton ? (
        <TouchableOpacity
          style={[
            styles.logButton,
            isLogged && !needsUpdate && styles.logButtonLogged,
            logging && styles.logButtonSaving,
          ]}
          onPress={() => !isButtonDisabled && onPressLog?.(exercise)}
          disabled={isButtonDisabled}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={
            isLogged && !needsUpdate
              ? `${exercise.name} logged`
              : isLogged && needsUpdate
                ? `Update log for ${exercise.name}`
                : `Log ${exercise.name}`
          }
        >
          <Text
            style={[
              styles.logButtonText,
              isLogged && !needsUpdate && styles.logButtonTextLogged,
            ]}
          >
            {logging
              ? "Saving…"
              : isLogged && !needsUpdate
                ? "Logged ✓"
                : isLogged && needsUpdate
                  ? "↻ Update Log"
                  : "✓ Log Exercise"}
          </Text>
        </TouchableOpacity>
      ) : null}

      <Modal
        visible={dropdownVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setDropdownVisible(false)}
      >
        <View style={styles.dropdownOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setDropdownVisible(false)}
            accessibilityLabel="Close weight unit menu"
          />
          <View
            style={[
              styles.dropdownMenu,
              dropdownPos
                ? {
                    position: "absolute",
                    top: dropdownPos.top,
                    left: dropdownPos.left,
                    width: dropdownPos.width,
                  }
                : styles.dropdownMenuCentered,
            ]}
          >
            {WEIGHT_UNIT_OPTIONS.map((option, idx) => {
              const isSelected = option.value === weightUnit;
              return (
                <TouchableOpacity
                  key={option.value}
                  style={[
                    styles.dropdownItem,
                    idx > 0 && styles.dropdownItemBorder,
                    isSelected && styles.dropdownItemSelected,
                  ]}
                  onPress={() => handleSelectWeightUnit(option.value)}
                  activeOpacity={0.7}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected: isSelected }}
                >
                  <Text
                    style={[
                      styles.dropdownItemText,
                      isSelected && styles.dropdownItemTextSelected,
                    ]}
                  >
                    {option.label}
                  </Text>
                  {isSelected ? (
                    <Text style={styles.dropdownCheck}>✓</Text>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </Modal>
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
  weightUnitButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    minHeight: 20,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: Radii.pill,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  dropdownChevron: {
    fontSize: 10,
    color: Colors.cobalt,
    fontWeight: "700",
  },
  dropdownOverlay: {
    flex: 1,
    backgroundColor: "rgba(37, 56, 91, 0.12)",
  },
  dropdownMenu: {
    backgroundColor: Colors.surface,
    borderRadius: Radii.tile,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    overflow: "hidden",
    shadowColor: Colors.navy,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 8,
  },
  dropdownMenuCentered: {
    alignSelf: "center",
    marginTop: "40%",
    width: 200,
  },
  dropdownItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  dropdownItemBorder: {
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
  },
  dropdownItemSelected: {
    backgroundColor: Colors.cobaltTint,
  },
  dropdownItemText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.navy,
  },
  dropdownItemTextSelected: {
    color: Colors.cobalt,
    fontWeight: "700",
  },
  dropdownCheck: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.cobalt,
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
  swipeInputWrapper: {
    position: "relative",
  },
  swipeActiveOverlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: Radii.pill,
    borderWidth: 1.5,
    borderColor: Colors.cobalt,
    backgroundColor: Colors.cobaltTint,
    justifyContent: "center",
    alignItems: "flex-end",
    paddingRight: 8,
  },
  swipeDirectionText: {
    fontSize: 10,
    fontWeight: "700",
    color: Colors.cobalt,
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
  loggedBadge: {
    backgroundColor: Colors.successTint,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radii.pill,
  },
  loggedBadgeText: {
    color: Colors.success,
    fontSize: 11,
    fontWeight: "700",
  },
  updatedBadge: {
    backgroundColor: Colors.warningTint,
  },
  updatedBadgeText: {
    color: Colors.warning,
  },
  logButton: {
    marginTop: 12,
    minHeight: 44,
    borderRadius: Radii.tile,
    backgroundColor: Colors.cobalt,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
  },
  logButtonSaving: {
    opacity: 0.7,
  },
  logButtonLogged: {
    backgroundColor: Colors.successTint,
    borderWidth: 1,
    borderColor: "rgba(22, 163, 74, 0.25)",
  },
  logButtonText: {
    color: Colors.white,
    fontSize: 14,
    fontWeight: "700",
  },
  logButtonTextLogged: {
    color: Colors.success,
  },
});
