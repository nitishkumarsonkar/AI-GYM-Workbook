import React, { useCallback, useEffect, useState, useRef } from "react";
import { logger } from '../../utils/logger';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  ActivityIndicator,
  TouchableOpacity,
  Platform,
  Animated,
} from "react-native";
import { useLocalSearchParams, Stack } from "expo-router";
import { useWorkout } from "../../context/WorkoutContext";
import {
  getExerciseDetailWithMedia,
  ExerciseMediaDetail,
} from "../services/exerciseMediaService";
import { fetchExerciseByIdFromDb } from "../services/workoutService";
import { Colors, Radii, SharedStyles } from "../../constants/theme";
import { formatSetsDisplay, formatTitleCase } from "../utils/formatters";

const getTagStyle = (tag: string) => {
  const t = tag.toLowerCase();
  if (['cardio', 'hiit', 'running', 'cycling'].some(k => t.includes(k)))
    return { bg: Colors.cobaltTint, text: Colors.cobalt };
  if (['mobility', 'flexibility', 'yoga', 'stretching'].some(k => t.includes(k)))
    return { bg: Colors.successTint, text: Colors.success };
  return { bg: Colors.tintSubtle, text: Colors.navy };
};

export default function ExerciseDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getExerciseById, upsertExercise } = useWorkout();
  const exercise = getExerciseById(Number(id));
  const [fetchingExercise, setFetchingExercise] = useState(false);
  const [detail, setDetail] = useState<ExerciseMediaDetail | null>(null);
  const [mediaUri, setMediaUri] = useState<string | null>(
    exercise?.image_url ?? null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pulseAnim = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {toValue: 0.9, duration: 800, useNativeDriver: true}),
        Animated.timing(pulseAnim, {toValue: 0.4, duration: 800, useNativeDriver: true})
      ])
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [pulseAnim]);

  const loadExercise = useCallback(
    async (forceRefresh = false) => {
      if (!exercise?.name) return;
      setLoading(true);
      setError(null);

      try {
        const result = await getExerciseDetailWithMedia(exercise.name, {
          forceRefresh,
        });

        if (result) {
          setDetail(result);
          const resolvedUri = result.mediaUri ?? exercise.image_url ?? null;
          logger.info('[ExerciseDetail] Media URI resolved', { mediaUri: resolvedUri });
          setMediaUri(resolvedUri);
          if (!resolvedUri) {
            setError(
              forceRefresh
                ? "No demonstration media found on ExerciseDB for this exercise."
                : "No image available for this exercise yet. Try Refresh Media.",
            );
          }
        } else {
          setMediaUri(exercise.image_url ?? null);
          setError(
            "We could not load the demonstration media for this exercise.",
          );
        }
      } catch (err) {
        logger.error('[ExerciseDetail] Error loading exercise', { error: err });
        setError("Something went wrong while loading this exercise.");
      } finally {
        setLoading(false);
      }
    },
    [exercise?.name, exercise?.image_url],
  );

  useEffect(() => {
    if (exercise) return;
    const numericId = Number(id);
    if (!Number.isFinite(numericId)) return;

    let active = true;
    setFetchingExercise(true);
    fetchExerciseByIdFromDb(numericId)
      .then((fetched) => {
        if (active && fetched) {
          upsertExercise(fetched);
        }
      })
      .finally(() => {
        if (active) setFetchingExercise(false);
      });

    return () => {
      active = false;
    };
  }, [exercise, id, upsertExercise]);

  useEffect(() => {
    loadExercise();
  }, [loadExercise]);

  if (!exercise) {
    return (
      <View style={styles.loadingContainer}>
        <Stack.Screen options={{ title: "Exercise" }} />
        {fetchingExercise ? (
          <ActivityIndicator size="small" color={Colors.cobalt} />
        ) : (
          <Text style={styles.loadingText}>Exercise not found</Text>
        )}
      </View>
    );
  }

  const instructions = detail?.exercise.instructions?.length
    ? detail.exercise.instructions
    : exercise.steps;
  const targetMuscle =
    detail?.exercise.target_muscle ??
    exercise.target_muscle ??
    exercise.tags?.[0];

  return (
    <ScrollView style={styles.container}>
      <Stack.Screen options={{ title: formatTitleCase(exercise.name) }} />

      {/* Image / GIF */}
      <View style={styles.mediaContainer}>
        {loading && !mediaUri ? (
          <Animated.View style={[styles.skeleton, { opacity: pulseAnim }]} />
        ) : mediaUri ? (
          Platform.OS === "web" ? (
            // Use native <img> on web for proper GIF animation support
            <img
              src={mediaUri}
              alt={exercise.name}
              style={{
                width: "100%",
                height: 250,
                objectFit: "contain",
                backgroundColor: "#f6f6f6",
              }}
              onError={() => {
                setMediaUri(null);
                setError("Unable to load the media file.");
              }}
            />
          ) : (
            <Image
              source={{ uri: mediaUri }}
              style={styles.image}
              resizeMode="contain"
              onError={() => {
                setMediaUri(null);
                setError("Unable to load the media file.");
              }}
            />
          )
        ) : (
          <Image
            source={require("../../assets/icon.png")}
            style={styles.placeholderImage}
            resizeMode="contain"
          />
        )}
      </View>

      <View style={styles.refreshRow}>
        <TouchableOpacity
          style={styles.refreshButton}
          onPress={() => loadExercise(true)}
          disabled={loading}
        >
          <Text style={styles.refreshText}>
            {loading ? "Refreshing..." : "Refresh Media"}
          </Text>
        </TouchableOpacity>
        {targetMuscle && (
          <View style={styles.targetBadge}>
            <Text style={styles.targetBadgeText}>🎯 {formatTitleCase(targetMuscle)}</Text>
          </View>
        )}
      </View>

      {error && <Text style={styles.errorText}>{error}</Text>}

      {/* Header Info */}
      <View style={styles.header}>
        <Text style={styles.title}>{formatTitleCase(exercise.name)}</Text>
        <View style={styles.metaRow}>
          <View
            style={[
              styles.categoryBadge,
              exercise.category === "cardio"
                ? styles.cardioBadge
                : styles.gymBadge,
            ]}
          >
            <Text style={styles.categoryText}>
              {exercise.category.toUpperCase()}
            </Text>
          </View>
          <Text style={styles.setsText}>{exercise.sets}</Text>
        </View>
        <View style={styles.tagRow}>
          {exercise.tags.map((tag) => {
            const tagStyle = getTagStyle(tag);
            return (
              <View key={tag} style={[styles.tag, { backgroundColor: tagStyle.bg }]}>
                <Text style={[styles.tagText, { color: tagStyle.text }]}>{tag}</Text>
              </View>
            );
          })}
        </View>
      </View>

      {/* Steps */}
      <View style={styles.stepsSection}>
        <Text style={styles.stepsTitle}>How to Perform</Text>
        {instructions.map((step, index) => (
          <View key={index}>
            <View style={styles.stepRow}>
              <View style={styles.stepOuterCircle}>
                <View style={styles.stepInnerCircle}>
                  <Text style={styles.stepNumber}>{index + 1}</Text>
                </View>
              </View>
              <Text style={styles.stepText}>{step}</Text>
            </View>
            {index < instructions.length - 1 && (
              <View style={styles.stepConnector} />
            )}
          </View>
        ))}
      </View>

      <View style={{ height: 100 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: Colors.canvas,
  },
  loadingText: {
    fontSize: 16,
    color: Colors.slate,
  },
  image: {
    width: "100%",
    height: 250,
    resizeMode: "contain",
    backgroundColor: Colors.surface,
  },
  mediaContainer: {
    position: "relative",
    width: "100%",
    height: 250,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  placeholderImage: {
    width: "100%",
    height: "100%",
    resizeMode: "contain",
  },
  skeleton: {
    width: '100%',
    height: 250,
    backgroundColor: Colors.tintSubtle,
  },
  header: {
    padding: 20,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    color: Colors.navy,
    marginBottom: 8,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  categoryBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.pill,
    marginRight: 10,
  },
  cardioBadge: {
    backgroundColor: Colors.cobaltTint,
  },
  gymBadge: {
    backgroundColor: Colors.tintSubtle,
  },
  categoryText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.navy,
  },
  setsText: {
    fontSize: 14,
    color: Colors.slate,
  },
  tagRow: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  tag: {
    borderRadius: Radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginRight: 6,
    marginBottom: 6,
  },
  tagText: {
    fontSize: 12,
    fontWeight: "600",
    textTransform: "capitalize",
  },
  stepsSection: {
    padding: 20,
    margin: 20,
    ...SharedStyles.surfaceCard,
  },
  stepsTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: Colors.navy,
    marginBottom: 16,
  },
  refreshRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  refreshButton: {
    backgroundColor: Colors.cobalt,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: Radii.tile,
  },
  refreshText: {
    color: Colors.white,
    fontWeight: "700",
  },
  targetBadge: {
    backgroundColor: Colors.navy,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radii.full,
  },
  targetBadgeText: {
    color: Colors.white,
    fontWeight: "700",
    fontSize: 13,
    textTransform: "capitalize",
  },
  errorText: {
    color: Colors.danger,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  stepRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  stepOuterCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.cobaltTint,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  stepInnerCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.cobalt,
    justifyContent: "center",
    alignItems: "center",
  },
  stepNumber: {
    color: Colors.white,
    fontWeight: "700",
    fontSize: 13,
  },
  stepConnector: {
    width: 2,
    height: 24,
    backgroundColor: Colors.highlightBorder,
    marginLeft: 19,
    marginVertical: -4,
  },
  stepText: {
    fontSize: 15,
    lineHeight: 22,
    color: Colors.navy,
    flex: 1,
    marginTop: 8,
  },
});
