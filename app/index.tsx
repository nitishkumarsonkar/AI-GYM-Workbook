import React from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import { Link, Stack, useRouter } from "expo-router";
import { FontAwesome6 } from "@expo/vector-icons";
import {
  FitnessLevel,
  GoalRecommendation,
  GoalType,
  getTodayName,
  DAY_FOCUS,
} from "./types";
import {
  getGoalRecommendations,
  getWorkoutCritique,
  getRestDaySuggestions,
} from "./services/recommendationService";
import { logger } from "../utils/logger";
import { useAuth } from "../context/AuthContext";
import { useWorkout } from "../context/WorkoutContext";
import { fetchWorkoutLogsLast7Days } from "./services/workoutLogService";
import {
  recommendToday,
  TodayRecommendation,
} from "./recommendation/recommendationEngine";
import {
  Colors,
  Radii,
  SharedStyles,
  Spacing,
  Typography,
} from "../constants/theme";
import {
  DarkBanner,
  HeroGradientCard,
  PrimaryButton,
  SectionLabel,
  StatsStrip,
} from "../components/ui/WidgetPrimitives";

// ─── Quick Access Tile ────────────────────────────────────────────────────────

type QuickTileProps = {
  title: string;
  icon: string;
  href:
    | "/todays-workout"
    | "/exercise-library"
    | "/weekly-planner"
    | "/history";
  highlighted?: boolean;
};

function QuickTile({ title, icon, href, highlighted }: QuickTileProps) {
  return (
    <Link href={href} asChild>
      <TouchableOpacity
        activeOpacity={0.8}
        style={[styles.quickTile, highlighted && styles.quickTileHighlighted]}
      >
        <FontAwesome6
          name={icon as any}
          size={18}
          color={highlighted ? Colors.cobalt : Colors.navy}
        />
        <Text
          style={[
            styles.quickTileText,
            highlighted && styles.quickTileTextHighlighted,
          ]}
          numberOfLines={1}
        >
          {title}
        </Text>
      </TouchableOpacity>
    </Link>
  );
}

// ─── Home Screen ──────────────────────────────────────────────────────────────

type WorkoutCritique = {
  strengths: string[];
  gaps: string[];
  suggestions: string[];
};

export default function HomeScreen() {
  const router = useRouter();
  const { user, profile } = useAuth();
  const { state, isOffline } = useWorkout();

  const todayName = getTodayName();
  const todayFocus = DAY_FOCUS[todayName] ?? "Full Body";
  const isRestDay = todayFocus.toLowerCase().includes("rest");

  // ── Goal Recommendations (Gemini) ──
  const [selectedGoal, setSelectedGoal] = React.useState<GoalType | null>(null);
  const [recommendations, setRecommendations] = React.useState<GoalRecommendation[]>([]);
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // ── Stats ──
  const [streak, setStreak] = React.useState(0);
  const [weeklyLogsCount, setWeeklyLogsCount] = React.useState(0);

  // ── Local Engine Recommendations ──
  const [todayEngineRecs, setTodayEngineRecs] = React.useState<TodayRecommendation[]>([]);
  const [engineLoading, setEngineLoading] = React.useState(false);
  const [engineError, setEngineError] = React.useState<string | null>(null);

  // ── Workout Critique (Gemini) ──
  const [critique, setCritique] = React.useState<WorkoutCritique | null>(null);
  const [critiqueLoading, setCritiqueLoading] = React.useState(false);
  const [critiqueError, setCritiqueError] = React.useState<string | null>(null);
  const [critiqueLoaded, setCritiqueLoaded] = React.useState(false);

  // ── Rest Day Suggestions (Gemini) ──
  const [restSuggestions, setRestSuggestions] = React.useState<GoalRecommendation[]>([]);
  const [restLoading, setRestLoading] = React.useState(false);
  const [restError, setRestError] = React.useState<string | null>(null);

  const GOALS: Array<{ key: GoalType; label: string }> = [
    { key: "mass_gain", label: "Mass Gain" },
    { key: "fat_loss", label: "Fat Loss" },
    { key: "muscle_gain", label: "Muscle Gain" },
    { key: "strength", label: "Strength" },
    { key: "endurance", label: "Endurance" },
    { key: "mobility", label: "Mobility" },
  ];

  // Count exercises planned for today
  const todaysExerciseCount = (state.dayPlan[todayName] ?? []).length;

  // ── Load Goal Recommendations (Gemini) ──
  const loadRecommendations = React.useCallback(
    async (goal: GoalType) => {
      try {
        setSelectedGoal(goal);
        setIsLoading(true);
        setError(null);
        setRecommendations([]);

        let recentWorkouts: string[] = [];
        const fitnessLevel = profile?.fitness_level as string | undefined;
        const bio = profile?.bio as string | undefined;

        if (user?.id) {
          const logs = await fetchWorkoutLogsLast7Days({
            userId: user.id,
            today: new Date(),
          });

          recentWorkouts = logs.map((log) => {
            const exerciseName =
              state.exercises.find((e) => e.id === log.exercise_id)?.name ??
              `Exercise #${log.exercise_id}`;
            return `${log.performed_at}: ${exerciseName} (Intensity: ${log.intensity ?? "unknown"})`;
          });
        }

        const recs = await getGoalRecommendations({
          goal,
          count: 5,
          fitnessLevel,
          bio,
          recentWorkouts,
        });
        setRecommendations(recs);
        logger.info("Goal recommendations loaded", { goal, count: recs.length });
      } catch (e) {
        logger.error("Goal recommendations failed", { goal, error: e });
        setError("Could not load recommendations. Please try again.");
      } finally {
        setIsLoading(false);
      }
    },
    [user?.id, profile, state.exercises],
  );

  // ── Load Local Engine Recommendations ──
  const loadTodayEngineRecs = React.useCallback(async () => {
    if (!user?.id) return;

    try {
      setEngineLoading(true);
      setEngineError(null);

      const profileGoal = profile?.goals?.[0] as GoalType | undefined;
      const goal: GoalType = selectedGoal ?? profileGoal ?? "fat_loss";
      const fitnessLevel: FitnessLevel =
        (profile?.fitness_level as FitnessLevel | undefined) ?? "beginner";

      const logs = await fetchWorkoutLogsLast7Days({
        userId: user.id,
        today: new Date(),
      });
      setWeeklyLogsCount(logs.length);

      const todayDate = new Date();
      let newStreak = 0;
      for (let i = 0; i < 7; i++) {
        const d = new Date(todayDate);
        d.setDate(d.getDate() - i);
        const dateStr = d.toISOString().slice(0, 10);
        if (logs.some((l) => l.performed_at === dateStr)) {
          newStreak++;
        } else {
          break;
        }
      }
      setStreak(newStreak);

      const recs = recommendToday({
        goal,
        fitnessLevel,
        logsLast7d: logs,
        exercises: state.exercises,
        today: new Date(),
      });

      setTodayEngineRecs(recs);
    } catch (e) {
      logger.error("Failed to load engine recommendations", { error: e });
      setEngineError("Could not load today's recommendations.");
    } finally {
      setEngineLoading(false);
    }
  }, [
    user?.id,
    profile?.goals,
    profile?.fitness_level,
    selectedGoal,
    state.exercises,
  ]);

  React.useEffect(() => {
    loadTodayEngineRecs();
  }, [loadTodayEngineRecs]);

  // ── Load Workout Critique ──
  const loadCritique = React.useCallback(async () => {
    if (!user?.id) return;
    try {
      setCritiqueLoading(true);
      setCritiqueError(null);

      const logs = await fetchWorkoutLogsLast7Days({
        userId: user.id,
        today: new Date(),
      });

      const recentWorkouts = logs.map((log) => {
        const exerciseName =
          state.exercises.find((e) => e.id === log.exercise_id)?.name ??
          `Exercise #${log.exercise_id}`;
        return `${log.performed_at}: ${exerciseName} (Intensity: ${log.intensity ?? "unknown"})`;
      });

      const result = await getWorkoutCritique({
        recentWorkouts,
        fitnessLevel: profile?.fitness_level ?? undefined,
        bio: profile?.bio ?? undefined,
      });

      setCritique(result);
      setCritiqueLoaded(true);
      logger.info("Workout critique loaded");
    } catch (e) {
      logger.error("Failed to load workout critique", { error: e });
      setCritiqueError("Could not load your weekly analysis. Try again later.");
    } finally {
      setCritiqueLoading(false);
    }
  }, [user?.id, profile, state.exercises]);

  // ── Load Rest Day Suggestions ──
  const loadRestDaySuggestions = React.useCallback(async () => {
    if (!user?.id) return;
    try {
      setRestLoading(true);
      setRestError(null);

      const logs = await fetchWorkoutLogsLast7Days({
        userId: user.id,
        today: new Date(),
      });
      const today = new Date();
      const recentMuscles = new Set<string>();
      logs.forEach((log) => {
        const daysAgo =
          (today.getTime() - new Date(log.performed_at + "T00:00:00Z").getTime()) /
          (1000 * 60 * 60 * 24);
        if (daysAgo <= 2) {
          const ex = state.exercises.find((e) => e.id === log.exercise_id);
          ex?.tags.forEach((t) => recentMuscles.add(t));
          if (ex?.target_muscle) recentMuscles.add(ex.target_muscle);
        }
      });

      const recs = await getRestDaySuggestions({
        musclesWorkedRecently: Array.from(recentMuscles),
        fitnessLevel: profile?.fitness_level ?? undefined,
      });
      setRestSuggestions(recs);
      logger.info("Rest day suggestions loaded", { count: recs.length });
    } catch (e) {
      logger.error("Failed to load rest day suggestions", { error: e });
      setRestError("Could not load recovery suggestions.");
    } finally {
      setRestLoading(false);
    }
  }, [user?.id, profile, state.exercises]);

  React.useEffect(() => {
    if (isRestDay && user?.id) {
      loadRestDaySuggestions();
    }
  }, [isRestDay, user?.id]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const displayName =
    profile?.display_name || user?.email?.split("@")[0] || "Athlete";

  const today = new Date();
  const days = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const dateString = `${days[today.getDay()]}, ${today.getDate()} ${months[today.getMonth()]}`;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Stack.Screen
        options={{
          title: "AI GYM Workbook",
          headerBackVisible: false,
          headerLeft: () => null,
        }}
      />

      {/* ── Top Location / Greeting Header ── */}
      <View style={styles.topHeader}>
        <View style={styles.topHeaderLeft}>
          <Text style={Typography.screenTitle} numberOfLines={1}>
            Good {greeting}, {displayName}
          </Text>
          <Text style={Typography.bodyMuted}>{dateString}</Text>
        </View>
        <Link href="/profile" asChild>
          <TouchableOpacity style={styles.profilePill} activeOpacity={0.8}>
            <FontAwesome6 name="circle-user" size={16} color={Colors.navy} />
            <Text style={styles.profilePillText}>Profile</Text>
          </TouchableOpacity>
        </Link>
      </View>

      {/* ── Dark Navy Status / Offline Banner ── */}
      {isOffline ? (
        <DarkBanner
          icon="wifi"
          text="Offline mode — showing cached workout data"
          style={styles.bannerSpacing}
        />
      ) : isRestDay ? (
        <DarkBanner
          icon="bed"
          text="Rest Day scheduled — focus on active recovery & mobility"
          onPress={() => router.push("/todays-workout")}
          style={styles.bannerSpacing}
        />
      ) : null}

      {/* ── Hero Pastel Gradient Card ── */}
      <HeroGradientCard
        style={styles.heroSpacing}
        footer={
          <TouchableOpacity
            style={styles.heroFooterRow}
            onPress={() => router.push("/todays-workout")}
            activeOpacity={0.75}
          >
            <View style={styles.heroFooterLeft}>
              <FontAwesome6
                name={isRestDay ? "spa" : "bolt"}
                size={14}
                color={Colors.cobalt}
              />
              <Text style={styles.heroFooterText}>
                {isRestDay
                  ? "View recovery checklist"
                  : `${todaysExerciseCount} exercises queued for ${todayName}`}
              </Text>
            </View>
            <FontAwesome6 name="arrow-right" size={13} color={Colors.cobalt} />
          </TouchableOpacity>
        }
      >
        <View style={styles.heroTopRow}>
          <View style={styles.heroTextCol}>
            <Text style={styles.heroEyebrow}>TODAY'S FOCUS</Text>
            <Text style={Typography.heroDisplay} numberOfLines={2}>
              {todayFocus}
            </Text>
            <Text style={styles.heroSubtext}>
              {streak >= 1
                ? `${streak}-day active training streak`
                : "Ready to start your streak today"}
            </Text>
          </View>
          <View style={styles.heroIconWrap}>
            <FontAwesome6
              name={isRestDay ? "heart-pulse" : "dumbbell"}
              size={38}
              color={Colors.navy}
            />
          </View>
        </View>
      </HeroGradientCard>

      {/* ── 3-Column Stats Strip ── */}
      <StatsStrip
        style={styles.sectionSpacing}
        items={[
          {
            icon: "fire-flame-curved",
            value: `${streak}d`,
            label: "Streak",
            accent: streak >= 1,
          },
          {
            icon: "check-double",
            value: weeklyLogsCount,
            label: "7d Logs",
          },
          {
            icon: "list-check",
            value: todaysExerciseCount,
            label: "Planned",
          },
        ]}
      />

      {/* ── Quick Access Horizontal Strip ── */}
      <View style={styles.sectionSpacing}>
        <SectionLabel>QUICK ACCESS</SectionLabel>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.quickStrip}
        >
          <QuickTile
            title="Today"
            icon="play"
            href="/todays-workout"
            highlighted
          />
          <QuickTile title="Library" icon="book-open" href="/exercise-library" />
          <QuickTile title="Planner" icon="calendar-days" href="/weekly-planner" />
          <QuickTile title="History" icon="clock-rotate-left" href="/history" />
        </ScrollView>
      </View>

      {/* ── Primary Floating-Style CTA ── */}
      <PrimaryButton
        label={isRestDay ? "Open Recovery Session" : "Start Today's Workout"}
        iconRight="arrow-right"
        onPress={() => router.push("/todays-workout")}
        style={styles.sectionSpacing}
      />

      {/* ── Rest Day: Active Recovery ── */}
      {isRestDay && user && (
        <View style={[SharedStyles.surfaceCard, styles.cardSection]}>
          <SectionLabel>ACTIVE RECOVERY</SectionLabel>
          <Text style={styles.cardSub}>
            Recovery exercises tailored to your recent workouts.
          </Text>

          {restLoading && (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={Colors.cobalt} />
              <Text style={styles.loadingText}>Getting recovery suggestions…</Text>
            </View>
          )}

          {restError && <Text style={styles.errorText}>{restError}</Text>}

          {!restLoading && restSuggestions.length > 0 && (
            <View style={styles.dividerList}>
              {restSuggestions.map((rec, idx) => (
                <View
                  key={`rest-${idx}`}
                  style={[
                    styles.listRow,
                    idx < restSuggestions.length - 1 && styles.listRowBorder,
                  ]}
                >
                  <View style={styles.recommendationHeader}>
                    <Text style={styles.recommendationName}>{rec.name}</Text>
                    <View style={styles.categoryBadge}>
                      <Text style={styles.categoryBadgeText}>{rec.category}</Text>
                    </View>
                  </View>
                  {rec.rationale ? (
                    <Text style={styles.recommendationRationale}>{rec.rationale}</Text>
                  ) : null}
                  {rec.duration ? (
                    <Text style={styles.recommendationMeta}>
                      Duration: {rec.duration}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          )}

          {!restLoading && restSuggestions.length === 0 && !restError && (
            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={loadRestDaySuggestions}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryButtonText}>
                Load Recovery Suggestions
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* ── Goal Selector & Gemini Recommendations ── */}
      <View style={[SharedStyles.surfaceCard, styles.cardSection]}>
        <SectionLabel>AI GOAL COACH</SectionLabel>
        <Text style={styles.cardTitle}>Choose Your Goal</Text>
        <Text style={styles.cardSub}>
          Select a target and Gemini will build tailored exercises.
        </Text>

        <View style={styles.goalGrid}>
          {GOALS.map((g) => {
            const active = g.key === selectedGoal;
            return (
              <TouchableOpacity
                key={g.key}
                style={[styles.goalChip, active && styles.goalChipActive]}
                onPress={() => loadRecommendations(g.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text
                  style={[
                    styles.goalChipText,
                    active && styles.goalChipTextActive,
                  ]}
                >
                  {g.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {selectedGoal ? (
          <View style={styles.recommendationsHeader}>
            <Text style={styles.recommendationsTitle}>
              {GOALS.find((g) => g.key === selectedGoal)?.label} Plan
            </Text>
            <TouchableOpacity
              style={styles.regenButton}
              onPress={() => loadRecommendations(selectedGoal)}
              disabled={isLoading}
              accessibilityRole="button"
            >
              <Text style={styles.regenButtonText}>
                {isLoading ? "Loading…" : "Regenerate"}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {isLoading ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={Colors.cobalt} />
            <Text style={styles.loadingText}>Getting recommendations…</Text>
          </View>
        ) : null}

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        {recommendations.length > 0 ? (
          <View style={styles.dividerList}>
            {recommendations.map((rec, idx) => (
              <View
                key={`${rec.name}-${idx}`}
                style={[
                  styles.listRow,
                  idx < recommendations.length - 1 && styles.listRowBorder,
                ]}
              >
                <View style={styles.recommendationHeader}>
                  <Text style={styles.recommendationName}>{rec.name}</Text>
                  <View style={styles.categoryBadge}>
                    <Text style={styles.categoryBadgeText}>{rec.category}</Text>
                  </View>
                </View>

                {rec.rationale ? (
                  <Text style={styles.recommendationRationale}>{rec.rationale}</Text>
                ) : null}

                {rec.sets ? (
                  <Text style={styles.recommendationMeta}>
                    Sets/Reps: {rec.sets}
                  </Text>
                ) : null}
                {rec.duration ? (
                  <Text style={styles.recommendationMeta}>
                    Duration: {rec.duration}
                  </Text>
                ) : null}

                {rec.steps?.length ? (
                  <View style={styles.stepsBlock}>
                    <Text style={styles.stepsTitle}>How to do it</Text>
                    {rec.steps.slice(0, 5).map((s, sIdx) => (
                      <Text key={sIdx} style={styles.stepItem}>
                        {sIdx + 1}. {s}
                      </Text>
                    ))}
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {/* ── Local Engine: Recommended for Today ── */}
      <View style={[SharedStyles.surfaceCard, styles.cardSection]}>
        <SectionLabel>SMART ENGINE</SectionLabel>
        <Text style={styles.cardTitle}>Recommended for Today</Text>
        <Text style={styles.cardSub}>
          Based on your last 7 days and recovery rules.
        </Text>

        {!user ? (
          <Text style={styles.loadingText}>
            Sign in to see personalized recommendations.
          </Text>
        ) : null}

        {engineLoading ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={Colors.cobalt} />
            <Text style={styles.loadingText}>Computing recommendations…</Text>
          </View>
        ) : null}

        {engineError ? <Text style={styles.errorText}>{engineError}</Text> : null}

        {todayEngineRecs.length > 0 ? (
          <View style={styles.dividerList}>
            {todayEngineRecs.map((r, idx) => (
              <View
                key={r.exercise.id}
                style={[
                  styles.listRow,
                  idx < todayEngineRecs.length - 1 && styles.listRowBorder,
                ]}
              >
                <View style={styles.recommendationHeader}>
                  <Text style={styles.recommendationName}>{r.exercise.name}</Text>
                  <View style={styles.categoryBadge}>
                    <Text style={styles.categoryBadgeText}>
                      {r.exercise.category}
                    </Text>
                  </View>
                </View>
                <Text style={styles.recommendationMeta}>{r.exercise.sets}</Text>
                {r.reasons.length > 0 && (
                  <Text style={styles.reasonText}>{r.reasons.join(" · ")}</Text>
                )}
                {r.alternative ? (
                  <Text style={styles.recommendationMeta}>
                    Alternative: {r.alternative.name}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {/* ── Weekly Analysis (Critique) ── */}
      {user && (
        <View style={[SharedStyles.surfaceCard, styles.cardSection]}>
          <SectionLabel>WEEKLY ANALYSIS</SectionLabel>
          <Text style={styles.cardTitle}>Training Critique</Text>
          <Text style={styles.cardSub}>
            AI-powered review of your recent training balance.
          </Text>

          {!critiqueLoaded && !critiqueLoading && (
            <TouchableOpacity
              style={styles.regenButton}
              onPress={loadCritique}
              accessibilityRole="button"
            >
              <Text style={styles.regenButtonText}>Analyse My Week</Text>
            </TouchableOpacity>
          )}

          {critiqueLoading && (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={Colors.cobalt} />
              <Text style={styles.loadingText}>Analysing your training…</Text>
            </View>
          )}

          {critiqueError && <Text style={styles.errorText}>{critiqueError}</Text>}

          {critique && (
            <View style={styles.critiqueWrap}>
              {critique.strengths?.length > 0 && (
                <View style={styles.critiqueBlock}>
                  <Text style={styles.critiqueLabel}>Strengths</Text>
                  {critique.strengths.map((s, i) => (
                    <Text key={i} style={styles.critiqueItem}>
                      • {s}
                    </Text>
                  ))}
                </View>
              )}
              {critique.gaps?.length > 0 && (
                <View style={styles.critiqueBlock}>
                  <Text style={styles.critiqueLabel}>Gaps</Text>
                  {critique.gaps.map((g, i) => (
                    <Text key={i} style={styles.critiqueItem}>
                      • {g}
                    </Text>
                  ))}
                </View>
              )}
              {critique.suggestions?.length > 0 && (
                <View style={styles.critiqueBlock}>
                  <Text style={styles.critiqueLabel}>Suggestions</Text>
                  {critique.suggestions.map((s, i) => (
                    <Text key={i} style={styles.critiqueItem}>
                      • {s}
                    </Text>
                  ))}
                </View>
              )}
              <TouchableOpacity
                style={[styles.regenButton, { marginTop: 8, alignSelf: "flex-start" }]}
                onPress={loadCritique}
                disabled={critiqueLoading}
                accessibilityRole="button"
              >
                <Text style={styles.regenButtonText}>
                  {critiqueLoading ? "Loading…" : "Refresh Analysis"}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      <View style={styles.footer}>
        <Text style={styles.footerText}>Stay consistent.</Text>
      </View>
    </ScrollView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  content: {
    paddingHorizontal: Spacing.screenX,
    paddingTop: 8,
    paddingBottom: Spacing.bottomClearance,
  },
  topHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 16,
  },
  topHeaderLeft: {
    flex: 1,
    gap: 2,
  },
  profilePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.full,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginTop: 4,
  },
  profilePillText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.navy,
  },
  bannerSpacing: {
    marginBottom: 16,
  },
  heroSpacing: {
    marginBottom: 16,
  },
  sectionSpacing: {
    marginBottom: 20,
  },
  heroTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
  },
  heroTextCol: {
    flex: 1,
    gap: 6,
  },
  heroEyebrow: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.slate,
    letterSpacing: 1,
  },
  heroSubtext: {
    fontSize: 14,
    fontWeight: "500",
    color: Colors.slate,
    marginTop: 2,
  },
  heroIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 20,
    backgroundColor: "rgba(255, 255, 255, 0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  heroFooterLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  heroFooterText: {
    fontSize: 14,
    fontWeight: "600",
    color: Colors.navy,
  },
  quickStrip: {
    gap: 10,
    paddingRight: 4,
  },
  quickTile: {
    width: 88,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderRadius: Radii.tile,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  quickTileHighlighted: {
    backgroundColor: Colors.cobaltTint,
    borderColor: Colors.highlightBorder,
  },
  quickTileText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.navy,
  },
  quickTileTextHighlighted: {
    color: Colors.cobalt,
    fontWeight: "700",
  },
  cardSection: {
    padding: Spacing.cardPad,
    marginBottom: 16,
  },
  cardTitle: {
    ...Typography.cardTitle,
    marginBottom: 4,
  },
  cardSub: {
    ...Typography.bodyMuted,
    marginBottom: 14,
  },
  goalGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  goalChip: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: Radii.tile,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
  },
  goalChipActive: {
    backgroundColor: Colors.cobaltTint,
    borderColor: Colors.highlightBorder,
  },
  goalChipText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.slate,
  },
  goalChipTextActive: {
    color: Colors.cobalt,
    fontWeight: "700",
  },
  recommendationsHeader: {
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  recommendationsTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: "700",
    color: Colors.navy,
  },
  regenButton: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: Radii.tile,
    backgroundColor: Colors.cobalt,
    minHeight: 36,
    justifyContent: "center",
    alignItems: "center",
    alignSelf: "flex-start",
  },
  regenButtonText: {
    color: Colors.white,
    fontWeight: "700",
    fontSize: 13,
  },
  secondaryButton: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: Radii.tile,
    backgroundColor: Colors.tintSubtle,
    alignSelf: "flex-start",
  },
  secondaryButtonText: {
    color: Colors.cobalt,
    fontWeight: "700",
    fontSize: 13,
  },
  loadingRow: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    color: Colors.slate,
    fontWeight: "500",
  },
  errorText: {
    marginTop: 12,
    color: Colors.danger,
    fontSize: 13,
    fontWeight: "600",
  },
  dividerList: {
    marginTop: 12,
  },
  listRow: {
    paddingVertical: 14,
  },
  listRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  recommendationHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  recommendationName: {
    flex: 1,
    fontSize: 15,
    fontWeight: "700",
    color: Colors.navy,
  },
  categoryBadge: {
    backgroundColor: Colors.cobaltTint,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.pill,
  },
  categoryBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.cobalt,
    textTransform: "uppercase",
  },
  recommendationRationale: {
    marginTop: 6,
    color: Colors.slate,
    fontSize: 13,
    lineHeight: 19,
  },
  recommendationMeta: {
    marginTop: 6,
    color: Colors.navy,
    fontSize: 12,
    fontWeight: "600",
  },
  reasonText: {
    marginTop: 4,
    fontSize: 12,
    color: Colors.cobalt,
    fontWeight: "500",
  },
  stepsBlock: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
  },
  stepsTitle: {
    fontSize: 13,
    fontWeight: "700",
    marginBottom: 4,
    color: Colors.navy,
  },
  stepItem: {
    fontSize: 12,
    color: Colors.slate,
    lineHeight: 18,
  },
  critiqueWrap: {
    marginTop: 4,
  },
  critiqueBlock: {
    marginBottom: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
  },
  critiqueLabel: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.navy,
    marginBottom: 4,
  },
  critiqueItem: {
    fontSize: 13,
    color: Colors.slate,
    lineHeight: 20,
  },
  footer: {
    marginTop: 16,
    alignItems: "center",
  },
  footerText: {
    fontSize: 13,
    color: Colors.slate,
  },
});
