import React from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Alert, Platform, KeyboardAvoidingView } from 'react-native';
import { useLocalSearchParams, Stack, useRouter } from 'expo-router';
import { useWorkout } from '../../context/WorkoutContext';
import { Colors, Radii, SharedStyles, Spacing } from '../../constants/theme';
import { DAY_FOCUS, Exercise } from '../types';
import { logger } from '../../utils/logger';
import ExerciseSetTable from '../../components/ExerciseSetTable';

export default function DayDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const dayName = id || 'Monday';
  const { state, removeExerciseFromDay, getExercisesByIds, getExerciseSets, updateExerciseSets } = useWorkout();
  const router = useRouter();

  const exercises = getExercisesByIds(state.dayPlan[dayName] || []);

  const handleRemove = (exercise: Exercise) => {
    logger.info('Cross icon clicked to remove exercise', { dayName, exerciseId: exercise.id, exerciseName: exercise.name });
    Alert.alert(
      'Remove Exercise',
      `Remove "${exercise.name}" from ${dayName}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            logger.info('Removing exercise from day', { dayName, exerciseId: exercise.id, exerciseName: exercise.name });
            removeExerciseFromDay(dayName, exercise.id);
          },
        },
      ]
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      <Stack.Screen
        options={{
          title: '', // Custom header title
          headerStyle: { backgroundColor: Colors.canvas },
          headerShadowVisible: false,
          headerTintColor: Colors.cobalt,
          headerRight: () => (
            <TouchableOpacity
              onPress={() => router.push(`/day/add-exercise?day=${dayName}`)}
              style={styles.addButton}
            >
              <Text style={styles.addButtonText}>+ Add Exercise</Text>
            </TouchableOpacity>
          ),
        }}
      />
      
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>{dayName}</Text>
          <View style={styles.focusBadge}>
             <Text style={styles.focusText}>{DAY_FOCUS[dayName] || 'Rest & Recovery'}</Text>
          </View>
        </View>
        <View style={styles.statsBadge}>
          <Text style={styles.statsCount}>{exercises.length}</Text>
          <Text style={styles.statsLabel}>Exercises</Text>
        </View>
      </View>

      {exercises.length === 0 ? (
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconCircle}>
            <Text style={styles.emptyEmoji}>🧘</Text>
          </View>
          <Text style={styles.emptyTitle}>Rest Day</Text>
          <Text style={styles.emptySubtitle}>No exercises scheduled for today.</Text>
          <Text style={styles.emptySubtitle}>Enjoy your recovery!</Text>
          <TouchableOpacity
            style={styles.emptyAddButton}
            onPress={() => router.push(`/day/add-exercise?day=${dayName}`)}
          >
            <Text style={styles.emptyAddButtonText}>Add Workout</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={exercises}
          keyExtractor={(item) => item.id.toString()}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item, index }) => (
            <ExerciseSetTable
              exercise={item}
              index={index}
              sets={getExerciseSets(dayName, item.id)}
              onChangeSets={(nextSets) => updateExerciseSets(dayName, item.id, nextSets)}
              onRemoveExercise={handleRemove}
            />
          )}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
        />
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  headerTitle: {
    fontSize: 30,
    fontWeight: '700',
    color: Colors.navy,
    marginBottom: 8,
    letterSpacing: -0.5,
  },
  focusBadge: {
    backgroundColor: Colors.cobaltTint,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    alignSelf: 'flex-start',
  },
  focusText: {
    color: Colors.cobalt,
    fontSize: 13,
    fontWeight: '600',
  },
  statsBadge: {
    ...SharedStyles.surfaceCard,
    borderRadius: Radii.tile,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
  },
  statsCount: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.navy,
    fontVariant: ['tabular-nums'],
  },
  statsLabel: {
    fontSize: 10,
    color: Colors.slate,
    fontWeight: '600',
    marginTop: 2,
    textTransform: 'uppercase',
  },
  addButton: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: Colors.cobalt,
    borderRadius: Radii.full,
    marginRight: 8,
  },
  addButtonText: {
    color: Colors.white,
    fontWeight: '700',
    fontSize: 13,
  },
  list: {
    padding: 20,
    paddingTop: 0,
    paddingBottom: Spacing.bottomClearance,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
    marginTop: 40,
  },
  emptyIconCircle: {
    ...SharedStyles.surfaceCard,
    width: 100,
    height: 100,
    borderRadius: 50,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
  },
  emptyEmoji: {
    fontSize: 40,
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.navy,
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 15,
    color: Colors.slate,
    textAlign: 'center',
    lineHeight: 22,
  },
  emptyAddButton: {
    backgroundColor: Colors.cobalt,
    paddingHorizontal: 28,
    paddingVertical: 15,
    borderRadius: Radii.tile,
    marginTop: 28,
    ...SharedStyles.ctaShadow,
  },
  emptyAddButtonText: {
    color: Colors.white,
    fontWeight: '700',
    fontSize: 16,
  },
});
