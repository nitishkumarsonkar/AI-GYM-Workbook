import React, { useEffect, useState, useMemo } from "react";
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Image } from "react-native";
import { Stack } from "expo-router";
import { useAuth } from "../context/AuthContext";
import { Colors, Radii, SharedStyles } from "../constants/theme";
import { useWorkout } from "../context/WorkoutContext";
import { fetchAllWorkoutLogs } from "./services/workoutLogService";
import { WorkoutLog, Exercise } from "./types";
import { logger } from "../utils/logger";

interface LogWithExercise extends WorkoutLog {
  exerciseDetails?: Exercise;
}

export default function HistoryScreen() {
  const { user } = useAuth();
  const { state } = useWorkout();
  
  const [logs, setLogs] = useState<LogWithExercise[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadLogs() {
      if (!user?.id) return;
      
      try {
        setIsLoading(true);
        setError(null);
        const data = await fetchAllWorkoutLogs({ userId: user.id });
        
        // Enhance logs with exercise details from global state
        const enhancedLogs = data.map(log => ({
          ...log,
          exerciseDetails: state.exercises.find(e => e.id === log.exercise_id)
        }));
        
        setLogs(enhancedLogs);
      } catch (err) {
        logger.error("Failed to load history", { error: err });
        setError("Could not load your workout history.");
      } finally {
        setIsLoading(false);
      }
    }
    
    loadLogs();
  }, [user?.id, state.exercises]);

  // Group logs by date
  const groupedLogs = useMemo(() => {
    const groups: Record<string, LogWithExercise[]> = {};
    for (const log of logs) {
      if (!groups[log.performed_at]) {
        groups[log.performed_at] = [];
      }
      groups[log.performed_at].push(log);
    }
    return groups;
  }, [logs]);

  const sortedDates = Object.keys(groupedLogs).sort((a, b) => 
    new Date(b).getTime() - new Date(a).getTime()
  );

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: "Workout History" }} />

      {!user ? (
        <View style={styles.centerContainer}>
          <Text style={styles.emptyText}>Please sign in to view your history.</Text>
        </View>
      ) : isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={Colors.cobalt} />
          <Text style={styles.loadingText}>Loading history...</Text>
        </View>
      ) : error ? (
        <View style={styles.centerContainer}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : logs.length === 0 ? (
        <View style={[styles.centerContainer, { minHeight: 300 }]}>
          <Text style={{ fontSize: 48 }}>📋</Text>
          <Text style={styles.emptyTitle}>No workout history yet</Text>
          <Text style={styles.emptySubTitle}>Complete exercises to see them here.</Text>
        </View>
      ) : (
        sortedDates.map((date) => {
          const dayName = new Date(date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' });
          const dateStr = new Date(date + 'T12:00:00').toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
          const numExercises = groupedLogs[date].length;
          
          return (
            <View key={date} style={styles.dateGroup}>
              <View style={styles.dateHeaderRow}>
                <View style={styles.dateHeaderLeft}>
                  <View style={styles.dateAccentBar} />
                  <View>
                    <Text style={styles.dayName}>{dayName}</Text>
                    <Text style={styles.dateText}>{dateStr}</Text>
                  </View>
                </View>
                <View style={styles.sessionStatBadge}>
                  <Text style={styles.sessionStatText}>{numExercises} exercises logged</Text>
                </View>
              </View>
              <View style={styles.separator} />
              
              {groupedLogs[date].map((log, idx) => {
                const imageUrl = log.exerciseDetails?.image_url || log.exerciseDetails?.supabase_gif_path;
                
                let intensityStyle = styles.intensityBadgeLow;
                let intensityTextStyle = styles.intensityTextLow;
                if (log.intensity === 'moderate') {
                  intensityStyle = styles.intensityBadgeModerate;
                  intensityTextStyle = styles.intensityTextModerate;
                } else if (log.intensity === 'high') {
                  intensityStyle = styles.intensityBadgeHigh;
                  intensityTextStyle = styles.intensityTextHigh;
                }
                
                return (
                  <View key={`${date}-${idx}`} style={styles.logCard}>
                    <View style={styles.imageContainer}>
                      {imageUrl ? (
                        <Image 
                          source={{ uri: imageUrl }} 
                          style={styles.cardImage} 
                          resizeMode="cover"
                        />
                      ) : (
                        <View style={styles.placeholderImage}>
                           <Text style={{ fontSize: 24 }}>🏋️</Text>
                        </View>
                      )}
                    </View>
                    <View style={styles.cardContent}>
                      <Text style={styles.exerciseName} numberOfLines={1}>
                        {log.exerciseDetails?.name || `Exercise #${log.exercise_id}`}
                      </Text>
                      <Text style={styles.setsRepsText}>
                        Sets: {log.sets ?? (log.exerciseDetails?.sets || "-")}  ·  Reps: {log.reps || "-"}
                      </Text>
                      {log.intensity && (
                        <View style={[styles.intensityBadge, intensityStyle]}>
                          <Text style={[styles.intensityText, intensityTextStyle]}>
                            {log.intensity}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  content: {
    padding: 20,
    paddingBottom: 112,
  },
  centerContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: Colors.canvas,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 15,
    color: Colors.slate,
  },
  errorText: {
    fontSize: 15,
    color: Colors.danger,
    textAlign: "center",
  },
  emptyText: {
    fontSize: 17,
    fontWeight: "600",
    color: Colors.slate,
    textAlign: "center",
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: Colors.navy,
    marginTop: 16,
  },
  emptySubTitle: {
    fontSize: 14,
    color: Colors.slate,
    marginTop: 6,
  },
  dateGroup: {
    marginBottom: 24,
  },
  dateHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateAccentBar: {
    width: 3,
    height: 40,
    backgroundColor: Colors.cobalt,
    borderRadius: 2,
    marginRight: 12,
  },
  dayName: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.navy,
  },
  dateText: {
    fontSize: 12,
    color: Colors.slate,
    fontWeight: '600',
  },
  sessionStatBadge: {
    backgroundColor: Colors.cobaltTint,
    borderRadius: Radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  sessionStatText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.cobalt,
  },
  separator: {
    height: 1,
    backgroundColor: Colors.divider,
    marginTop: 10,
    marginBottom: 16,
  },
  logCard: {
    ...SharedStyles.surfaceCard,
    flexDirection: 'row',
    overflow: 'hidden',
    marginBottom: 12,
  },
  imageContainer: {
    width: 88,
    alignSelf: 'stretch',
  },
  cardImage: {
    width: '100%',
    height: '100%',
  },
  placeholderImage: {
    width: '100%',
    height: '100%',
    backgroundColor: Colors.tintSubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardContent: {
    flex: 1,
    padding: 14,
  },
  exerciseName: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.navy,
  },
  setsRepsText: {
    fontSize: 13,
    color: Colors.slate,
    fontWeight: '500',
    marginTop: 4,
    marginBottom: 8,
  },
  intensityBadge: {
    alignSelf: 'flex-start',
    borderRadius: Radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 'auto',
  },
  intensityText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  intensityBadgeLow: { backgroundColor: Colors.successTint },
  intensityTextLow: { color: Colors.success },
  intensityBadgeModerate: { backgroundColor: Colors.warningTint },
  intensityTextModerate: { color: Colors.warning },
  intensityBadgeHigh: { backgroundColor: Colors.dangerTint },
  intensityTextHigh: { color: Colors.danger },
});
