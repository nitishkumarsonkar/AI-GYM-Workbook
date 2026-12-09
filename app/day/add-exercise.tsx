import React, { useState, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ScrollView,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, Stack, useRouter } from "expo-router";
import { useWorkout } from "../../context/WorkoutContext";
import { useAuth } from "../../context/AuthContext";
import { Exercise } from "../types";
import { Colors, Radii, SharedStyles } from "../../constants/theme";

export default function AddExerciseScreen() {
  const { day } = useLocalSearchParams<{ day: string }>();
  const dayName = day || "Monday";
  const { state, addExerciseToDay, getUniqueTags } = useWorkout();
  const router = useRouter();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [activeTag, setActiveTag] = useState<string | null>(null);

  const currentPlan = state.dayPlan[dayName] || [];
  const tags = getUniqueTags();

  const availableExercises = useMemo(() => {
    let exercises = state.exercises.filter(
      (ex) => !currentPlan.includes(ex.id),
    );
    if (activeTag) {
      exercises = exercises.filter((ex) => ex.tags.includes(activeTag));
    }
    return exercises;
  }, [currentPlan, activeTag]);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAdd = () => {
    selectedIds.forEach((id) => addExerciseToDay(dayName, id));
    router.back();
  };

  const BOTTOM_NAV_HEIGHT = Platform.select({
    ios: 88,
    android: 72,
    default: 72,
  });
  const navOffset = user ? BOTTOM_NAV_HEIGHT : 0;
  const bottomInset = Math.max(insets.bottom, 12);
  const footerPadding = bottomInset + navOffset;
  const footerHeight = 80 + footerPadding; // ensures list scrolls past CTA

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
    >
      <Stack.Screen options={{ title: `Add to ${dayName}` }} />

      <View style={styles.contentWrapper}>
        {/* Tag Filter */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tagRow}
        >
          <TouchableOpacity
            style={[styles.tagPill, !activeTag && styles.activeTag]}
            onPress={() => setActiveTag(null)}
          >
            <Text style={[styles.tagText, !activeTag && styles.activeTagText]}>
              All
            </Text>
          </TouchableOpacity>
          {tags.map((tag) => (
            <TouchableOpacity
              key={tag}
              style={[styles.tagPill, activeTag === tag && styles.activeTag]}
              onPress={() => setActiveTag(activeTag === tag ? null : tag)}
            >
              <Text
                style={[
                  styles.tagText,
                  activeTag === tag && styles.activeTagText,
                ]}
              >
                {tag}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Exercise List */}
        <FlatList
          data={availableExercises}
          keyExtractor={(item) => item.id.toString()}
          renderItem={({ item }) => {
            const isSelected = selectedIds.has(item.id);
            return (
              <TouchableOpacity
                style={[styles.card, isSelected && styles.cardSelected]}
                onPress={() => toggleSelect(item.id)}
              >
                <View
                  style={[
                    styles.checkbox,
                    isSelected && styles.checkboxSelected,
                  ]}
                >
                  {isSelected && <Text style={styles.checkmark}>✓</Text>}
                </View>
                <View style={styles.info}>
                  <Text style={styles.name}>{item.name}</Text>
                  <Text style={styles.sets}>{item.sets}</Text>
                  <View style={styles.exerciseTagRow}>
                    <View
                      style={[
                        styles.categoryBadge,
                        item.category === "cardio"
                          ? styles.cardioBadge
                          : styles.gymBadge,
                      ]}
                    >
                      <Text style={styles.categoryText}>{item.category}</Text>
                    </View>
                    {item.tags.slice(0, 2).map((tag) => (
                      <View key={tag} style={styles.miniTag}>
                        <Text style={styles.miniTagText}>{tag}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              </TouchableOpacity>
            );
          }}
          contentContainerStyle={[styles.list, { paddingBottom: footerHeight }]}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyText}>All exercises already added!</Text>
            </View>
          }
        />
      </View>

      {/* Add Button */}
      <View
        style={[
          styles.footer,
          { bottom: navOffset, paddingBottom: bottomInset },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.addButton,
            selectedIds.size === 0 && styles.addButtonDisabled,
          ]}
          onPress={handleAdd}
          disabled={selectedIds.size === 0}
        >
          <Text style={styles.addButtonText}>
            {selectedIds.size === 0
              ? "Select exercises to add"
              : `Add ${selectedIds.size} Exercise${selectedIds.size > 1 ? "s" : ""}`}
          </Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  contentWrapper: {
    flex: 1,
  },
  tagRow: {
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  tagPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radii.full,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    marginRight: 8,
  },
  activeTag: {
    backgroundColor: Colors.cobaltTint,
    borderColor: Colors.highlightBorder,
  },
  tagText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.slate,
    textTransform: "capitalize",
  },
  activeTagText: {
    color: Colors.cobalt,
    fontWeight: "700",
  },
  list: {
    paddingHorizontal: 20,
  },
  card: {
    ...SharedStyles.surfaceCard,
    borderRadius: Radii.tile,
    padding: 14,
    marginBottom: 10,
    flexDirection: "row",
    alignItems: "center",
  },
  cardSelected: {
    borderWidth: 2,
    borderColor: Colors.cobalt,
    backgroundColor: Colors.cobaltTintRow,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: Colors.borderStrong,
    marginRight: 12,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: Colors.surface,
  },
  checkboxSelected: {
    backgroundColor: Colors.cobalt,
    borderColor: Colors.cobalt,
  },
  checkmark: {
    color: Colors.white,
    fontSize: 13,
    fontWeight: "bold",
  },
  info: {
    flex: 1,
  },
  name: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.navy,
    marginBottom: 2,
  },
  sets: {
    fontSize: 12,
    color: Colors.slate,
    marginBottom: 4,
  },
  exerciseTagRow: {
    flexDirection: "row",
  },
  categoryBadge: {
    borderRadius: Radii.pill,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginRight: 4,
  },
  cardioBadge: {
    backgroundColor: Colors.cobaltTint,
  },
  gymBadge: {
    backgroundColor: Colors.tintSubtle,
  },
  categoryText: {
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
    color: Colors.navy,
  },
  miniTag: {
    backgroundColor: Colors.cobaltTint,
    borderRadius: Radii.pill,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginRight: 4,
  },
  miniTagText: {
    fontSize: 10,
    color: Colors.cobalt,
    fontWeight: "600",
    textTransform: "capitalize",
  },
  empty: {
    padding: 40,
    alignItems: "center",
  },
  emptyText: {
    fontSize: 14,
    color: Colors.slate,
  },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 12,
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  addButton: {
    backgroundColor: Colors.cobalt,
    paddingVertical: 15,
    borderRadius: Radii.tile,
    alignItems: "center",
    ...SharedStyles.ctaShadow,
  },
  addButtonDisabled: {
    backgroundColor: Colors.periwinkle,
    shadowOpacity: 0,
    elevation: 0,
  },
  addButtonText: {
    color: Colors.white,
    fontSize: 16,
    fontWeight: "700",
  },
});
