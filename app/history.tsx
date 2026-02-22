import React, { useEffect, useState, useMemo } from "react";
import { View, Text, StyleSheet, ScrollView, ActivityIndicator } from "react-native";
import { Stack } from "expo-router";
import { useAuth } from "../context/AuthContext";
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
          <ActivityIndicator size="large" color="#f4511e" />
          <Text style={styles.loadingText}>Loading history...</Text>
        </View>
      ) : error ? (
        <View style={styles.centerContainer}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : logs.length === 0 ? (
        <View style={styles.centerContainer}>
          <Text style={styles.emptyText}>No workout history found yet.</Text>
          <Text style={styles.emptySubText}>Complete exercises to see them here.</Text>
        </View>
      ) : (
        sortedDates.map((date) => (
          <View key={date} style={styles.dateGroup}>
            <Text style={styles.dateHeader}>
              {new Date(date).toLocaleDateString(undefined, { 
                weekday: 'long', 
                year: 'numeric', 
                month: 'long', 
                day: 'numeric' 
              })}
            </Text>
            
            {groupedLogs[date].map((log, idx) => (
              <View key={`${date}-${idx}`} style={styles.logCard}>
                <View style={styles.logHeader}>
                  <Text style={styles.exerciseName}>
                    {log.exerciseDetails?.name || `Exercise #${log.exercise_id}`}
                  </Text>
                  {log.exerciseDetails?.category && (
                    <Text style={styles.categoryBadge}>
                      {log.exerciseDetails.category}
                    </Text>
                  )}
                </View>
                
                <View style={styles.logDetails}>
                  <Text style={styles.detailText}>
                    Sets: {log.sets ?? (log.exerciseDetails?.sets || "-")}
                  </Text>
                  {log.reps && (
                    <Text style={styles.detailText}>
                      Reps: {log.reps}
                    </Text>
                  )}
                  {log.intensity && (
                    <Text style={styles.intensityBadge}>
                      {log.intensity} intensity
                    </Text>
                  )}
                </View>
              </View>
            ))}
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f0f0f5",
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  centerContainer: {
    flex: 1,
    minHeight: 200,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: "#666",
  },
  errorText: {
    fontSize: 16,
    color: "#d32f2f",
    textAlign: "center",
  },
  emptyText: {
    fontSize: 18,
    fontWeight: "600",
    color: "#666",
    textAlign: "center",
    marginBottom: 8,
  },
  emptySubText: {
    fontSize: 14,
    color: "#999",
    textAlign: "center",
  },
  dateGroup: {
    marginBottom: 24,
  },
  dateHeader: {
    fontSize: 18,
    fontWeight: "700",
    color: "#333",
    marginBottom: 12,
    paddingLeft: 4,
  },
  logCard: {
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 16,
    marginBottom: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
    borderWidth: 1,
    borderColor: "#eee",
  },
  logHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  exerciseName: {
    fontSize: 16,
    fontWeight: "700",
    color: "#1a1a2e",
    flex: 1,
  },
  categoryBadge: {
    fontSize: 12,
    fontWeight: "600",
    color: "#f4511e",
    backgroundColor: "rgba(244, 81, 30, 0.1)",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    overflow: "hidden",
    textTransform: "uppercase",
  },
  logDetails: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
  },
  detailText: {
    fontSize: 14,
    color: "#555",
  },
  intensityBadge: {
    fontSize: 13,
    fontWeight: "600",
    color: "#4caf50",
    backgroundColor: "rgba(76, 175, 80, 0.1)",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: "hidden",
  }
});
