import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useWorkout } from "../../context/WorkoutContext";
import { useAuth } from "../../context/AuthContext";
import { DAYS_OF_WEEK, Exercise } from "../types";
import { Colors, Radii, SharedStyles, Spacing } from "../../constants/theme";
import ExerciseSearchBar from "../../components/ExerciseSearchBar";
import { fetchExercisesPage } from "../services/workoutService";
import {
  resolveExerciseForLibraryOpen,
  searchAndCacheExercises,
} from "../services/exerciseLibrarySearchService";
import { ExerciseDbExercise } from "../services/exerciseDbService";
import { logger } from "../../utils/logger";
import { showAlert } from "../../utils/alert";

const PAGE_SIZE = 10;

type CategoryFilter = "all" | "gym" | "cardio";

type AddExerciseDisplayItem =
  | { kind: "cached"; key: string; exercise: Exercise }
  | { kind: "uncached"; key: string; exercise: ExerciseDbExercise };

function ExerciseThumbnail({
  exercise,
  onPress,
}: {
  exercise: Exercise;
  onPress: () => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  return (
    <TouchableOpacity
      style={styles.thumbnailButton}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`View details for ${exercise.name}`}
    >
      {exercise.image_url && !imageFailed ? (
        <Image
          source={{ uri: exercise.image_url }}
          style={styles.thumbnail}
          resizeMode="cover"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <View style={styles.thumbnailPlaceholder}>
          <Text style={styles.thumbnailPlaceholderIcon}>🏋️</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

export default function AddExerciseScreen() {
  const { day } = useLocalSearchParams<{ day: string }>();
  const dayName = day && DAYS_OF_WEEK.includes(day) ? day : "Monday";
  const { state, addExerciseToDay, getUniqueTags, upsertExercise, upsertExercises } =
    useWorkout();
  const router = useRouter();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [isAdding, setIsAdding] = useState(false);
  const isAddingRef = useRef(false);
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>("all");
  const [activeTag, setActiveTag] = useState<string | null>(null);

  // Paginated browse state (10 exercises per page)
  const [browseItems, setBrowseItems] = useState<Exercise[]>([]);
  const [nextCursorId, setNextCursorId] = useState<number | null>(null);
  const [hasMoreBrowse, setHasMoreBrowse] = useState(false);
  const [isLoadingPage, setIsLoadingPage] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [usingOfflineSlice, setUsingOfflineSlice] = useState(false);

  // Search state (local instant filter + ExerciseDB remote search & caching)
  const [searchQuery, setSearchQuery] = useState("");
  const [hasRemoteSearched, setHasRemoteSearched] = useState(false);
  const [remoteSearchItems, setRemoteSearchItems] = useState<AddExerciseDisplayItem[]>([]);
  const [searchVisibleCount, setSearchVisibleCount] = useState(PAGE_SIZE);
  const [searchOffset, setSearchOffset] = useState(0);
  const [hasMoreRemoteSearch, setHasMoreRemoteSearch] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingMoreSearch, setIsLoadingMoreSearch] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [openingUncachedId, setOpeningUncachedId] = useState<string | null>(null);

  const listRef = useRef<FlatList<AddExerciseDisplayItem>>(null);
  const browseRequestSeqRef = useRef(0);
  const searchRequestSeqRef = useRef(0);
  const isLoadingMoreBrowseRef = useRef(false);
  const isLoadingMoreSearchRef = useRef(false);
  const hasUserScrolledRef = useRef(false);
  const activeSearchQueryRef = useRef("");

  const currentPlan = useMemo(
    () => (state.dayPlan[dayName] || []).map(Number),
    [state.dayPlan, dayName],
  );
  const currentPlanSet = useMemo(() => new Set(currentPlan), [currentPlan]);
  const planKey = currentPlan.join(",");

  const exercisesRef = useRef<Exercise[]>(state.exercises);
  exercisesRef.current = state.exercises;
  const currentPlanRef = useRef<number[]>(currentPlan);
  currentPlanRef.current = currentPlan;

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const isSearchActive = trimmedQuery.length > 0;

  const tags = useMemo(
    () => getUniqueTags(activeCategory === "all" ? undefined : activeCategory),
    [activeCategory, getUniqueTags],
  );

  const getLocalFilteredExercises = useCallback(
    (category: CategoryFilter, tag: string | null, query: string) => {
      const planSet = new Set(currentPlanRef.current);
      return exercisesRef.current.filter((ex) => {
        if (planSet.has(ex.id)) return false;
        if (category !== "all" && ex.category !== category) return false;
        if (tag && !ex.tags.includes(tag)) return false;
        if (query) {
          const matchesName = ex.name.toLowerCase().includes(query);
          const matchesTarget = (ex.target_muscle ?? "").toLowerCase().includes(query);
          const matchesTag = ex.tags.some((t) => t.toLowerCase().includes(query));
          if (!matchesName && !matchesTarget && !matchesTag) return false;
        }
        return true;
      });
    },
    [],
  );

  const loadInitialBrowsePage = useCallback(
    async (category: CategoryFilter, tag: string | null) => {
      const requestSeq = ++browseRequestSeqRef.current;
      isLoadingMoreBrowseRef.current = false;
      hasUserScrolledRef.current = false;
      setIsLoadingPage(true);
      setIsLoadingMore(false);
      setBrowseError(null);
      setUsingOfflineSlice(false);
      setBrowseItems([]);
      setNextCursorId(null);
      setHasMoreBrowse(false);

      listRef.current?.scrollToOffset({ offset: 0, animated: false });

      try {
        const page = await fetchExercisesPage({
          category: category === "all" ? null : category,
          tag,
          afterId: null,
          excludeIds: currentPlanRef.current,
          limit: PAGE_SIZE,
        });

        if (requestSeq !== browseRequestSeqRef.current) return;

        setBrowseItems(page.items);
        setNextCursorId(page.nextCursorId);
        setHasMoreBrowse(page.hasMore);
        if (page.items.length > 0) {
          upsertExercises(page.items);
        }
      } catch (error) {
        if (requestSeq !== browseRequestSeqRef.current) return;

        logger.warn("AddExercise falling back to local exercises slice", {
          error,
          category,
          tag,
        });

        const localFiltered = getLocalFilteredExercises(category, tag, "");
        const firstSlice = localFiltered.slice(0, PAGE_SIZE);
        setBrowseItems(firstSlice);
        setNextCursorId(firstSlice.length > 0 ? firstSlice[firstSlice.length - 1].id : null);
        setHasMoreBrowse(localFiltered.length > PAGE_SIZE);
        setUsingOfflineSlice(true);

        if (localFiltered.length === 0) {
          setBrowseError("Could not load exercises right now.");
        }
      } finally {
        if (requestSeq === browseRequestSeqRef.current) {
          setIsLoadingPage(false);
        }
      }
    },
    [getLocalFilteredExercises, upsertExercises],
  );

  useEffect(() => {
    if (isSearchActive) return;
    loadInitialBrowsePage(activeCategory, activeTag);
  }, [isSearchActive, activeCategory, activeTag, planKey, loadInitialBrowsePage]);

  useEffect(() => {
    if (!usingOfflineSlice || isSearchActive || browseItems.length > 0) return;
    const localFiltered = getLocalFilteredExercises(activeCategory, activeTag, "");
    if (localFiltered.length === 0) return;
    const firstSlice = localFiltered.slice(0, PAGE_SIZE);
    setBrowseItems(firstSlice);
    setNextCursorId(firstSlice[firstSlice.length - 1]?.id ?? null);
    setHasMoreBrowse(localFiltered.length > PAGE_SIZE);
    setBrowseError(null);
  }, [
    usingOfflineSlice,
    isSearchActive,
    browseItems.length,
    state.exercises,
    activeCategory,
    activeTag,
    getLocalFilteredExercises,
  ]);

  const handleLoadMoreBrowse = useCallback(async () => {
    if (isLoadingPage || isLoadingMoreBrowseRef.current || !hasMoreBrowse) return;

    if (usingOfflineSlice) {
      const localFiltered = getLocalFilteredExercises(activeCategory, activeTag, "");
      const nextSlice = localFiltered.slice(0, browseItems.length + PAGE_SIZE);
      setBrowseItems(nextSlice);
      setNextCursorId(nextSlice[nextSlice.length - 1]?.id ?? null);
      setHasMoreBrowse(localFiltered.length > nextSlice.length);
      return;
    }

    const requestSeq = browseRequestSeqRef.current;
    isLoadingMoreBrowseRef.current = true;
    setIsLoadingMore(true);
    setBrowseError(null);

    try {
      const page = await fetchExercisesPage({
        category: activeCategory === "all" ? null : activeCategory,
        tag: activeTag,
        afterId: nextCursorId,
        excludeIds: currentPlanRef.current,
        limit: PAGE_SIZE,
      });

      if (requestSeq !== browseRequestSeqRef.current) return;

      setBrowseItems((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const appended = page.items.filter((item) => !seen.has(item.id));
        return [...prev, ...appended];
      });
      setNextCursorId(page.nextCursorId);
      setHasMoreBrowse(page.hasMore);
      if (page.items.length > 0) {
        upsertExercises(page.items);
      }
    } catch (error) {
      if (requestSeq !== browseRequestSeqRef.current) return;
      logger.error("Failed to load more exercises in AddExercise", {
        error,
        category: activeCategory,
        tag: activeTag,
        nextCursorId,
      });
      setBrowseError("Could not load more exercises. Please try again.");
    } finally {
      if (requestSeq === browseRequestSeqRef.current) {
        isLoadingMoreBrowseRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [
    isLoadingPage,
    hasMoreBrowse,
    usingOfflineSlice,
    getLocalFilteredExercises,
    activeCategory,
    activeTag,
    browseItems.length,
    nextCursorId,
    upsertExercises,
  ]);

  const toAddSearchDisplayItems = useCallback(
    (exercises: Exercise[], uncached: ExerciseDbExercise[], planSet: Set<number>): AddExerciseDisplayItem[] => [
      ...exercises
        .filter((ex) => !planSet.has(ex.id))
        .map((exercise) => ({
          kind: "cached" as const,
          key: `cached-${exercise.id}`,
          exercise,
        })),
      ...uncached.map((exercise) => ({
        kind: "uncached" as const,
        key: `uncached-${exercise.id}`,
        exercise,
      })),
    ],
    [],
  );

  const handleSearch = async () => {
    const normalized = searchQuery.trim();
    if (!normalized) return;

    activeSearchQueryRef.current = normalized;
    const requestSeq = ++searchRequestSeqRef.current;
    hasUserScrolledRef.current = false;
    isLoadingMoreSearchRef.current = false;
    setHasRemoteSearched(true);
    setIsSearching(true);
    setIsLoadingMoreSearch(false);
    setSearchError(null);
    setSearchNotice(null);
    setSearchOffset(0);
    setHasMoreRemoteSearch(false);
    setSearchVisibleCount(PAGE_SIZE);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });

    try {
      const result = await searchAndCacheExercises(normalized, {
        offset: 0,
        limit: PAGE_SIZE,
      });
      if (requestSeq !== searchRequestSeqRef.current) return;
      if (result.exercises.length > 0) {
        upsertExercises(result.exercises);
      }

      const planSet = new Set(currentPlanRef.current);
      setRemoteSearchItems(
        toAddSearchDisplayItems(result.exercises, result.uncachedResults, planSet),
      );
      setHasMoreRemoteSearch(result.hasMoreRemote);

      if (result.warning) {
        setSearchNotice(result.warning);
      } else if (result.newlyCachedCount > 0) {
        setSearchNotice(
          `Saved ${result.newlyCachedCount} new ${
            result.newlyCachedCount === 1 ? "exercise" : "exercises"
          } to your library.`,
        );
      } else if (result.source === "exercisedb_unauthenticated" && result.uncachedResults.length > 0) {
        setSearchNotice("Sign in to cache and select ExerciseDB results.");
      }
    } catch (error) {
      if (requestSeq !== searchRequestSeqRef.current) return;
      logger.error("Search failed in AddExercise", { error, query: normalized });
      setSearchError("Search failed. Showing local matches.");
      setRemoteSearchItems([]);
      setHasRemoteSearched(false);
      setHasMoreRemoteSearch(false);
    } finally {
      if (requestSeq === searchRequestSeqRef.current) {
        setIsSearching(false);
      }
    }
  };

  const resetSearchState = () => {
    searchRequestSeqRef.current++;
    activeSearchQueryRef.current = "";
    hasUserScrolledRef.current = false;
    isLoadingMoreSearchRef.current = false;
    setHasRemoteSearched(false);
    setRemoteSearchItems([]);
    setSearchError(null);
    setSearchNotice(null);
    setSearchOffset(0);
    setHasMoreRemoteSearch(false);
    setIsLoadingMoreSearch(false);
    setSearchVisibleCount(PAGE_SIZE);
  };

  const localSearchItems = useMemo<AddExerciseDisplayItem[]>(() => {
    if (!isSearchActive || hasRemoteSearched) return [];
    return state.exercises
      .filter((ex) => {
        if (currentPlanSet.has(ex.id)) return false;
        if (activeCategory !== "all" && ex.category !== activeCategory) return false;
        if (activeTag && !ex.tags.includes(activeTag)) return false;
        const matchesName = ex.name.toLowerCase().includes(trimmedQuery);
        const matchesTarget = (ex.target_muscle ?? "").toLowerCase().includes(trimmedQuery);
        const matchesTag = ex.tags.some((t) => t.toLowerCase().includes(trimmedQuery));
        return matchesName || matchesTarget || matchesTag;
      })
      .map((exercise) => ({
        kind: "cached" as const,
        key: `local-${exercise.id}`,
        exercise,
      }));
  }, [
    isSearchActive,
    hasRemoteSearched,
    state.exercises,
    currentPlanSet,
    activeCategory,
    activeTag,
    trimmedQuery,
  ]);

  const filteredRemoteSearchItems = useMemo(() => {
    if (!hasRemoteSearched) return [];
    return remoteSearchItems.filter((item) => {
      if (item.kind !== "cached") {
        return activeCategory === "all" && !activeTag;
      }
      if (currentPlanSet.has(item.exercise.id)) return false;
      if (activeCategory !== "all" && item.exercise.category !== activeCategory) return false;
      if (activeTag && !item.exercise.tags.includes(activeTag)) return false;
      return true;
    });
  }, [hasRemoteSearched, remoteSearchItems, currentPlanSet, activeCategory, activeTag]);

  const activeSearchPool = hasRemoteSearched ? filteredRemoteSearchItems : localSearchItems;
  const visibleSearchItems = useMemo(
    () => activeSearchPool.slice(0, searchVisibleCount),
    [activeSearchPool, searchVisibleCount],
  );
  const hasMoreSearch =
    searchVisibleCount < activeSearchPool.length ||
    (hasRemoteSearched && hasMoreRemoteSearch);

  const handleLoadMoreSearch = useCallback(async () => {
    if (isSearching || isLoadingMoreSearchRef.current) return;

    if (searchVisibleCount < activeSearchPool.length) {
      setSearchVisibleCount((prev) => prev + PAGE_SIZE);
      return;
    }

    const activeQuery = activeSearchQueryRef.current || searchQuery.trim();
    if (!hasRemoteSearched || !hasMoreRemoteSearch || !activeQuery) return;

    const requestSeq = searchRequestSeqRef.current;
    isLoadingMoreSearchRef.current = true;
    setIsLoadingMoreSearch(true);
    setSearchError(null);

    try {
      const nextOffset = searchOffset + PAGE_SIZE;
      const result = await searchAndCacheExercises(activeQuery, {
        offset: nextOffset,
        limit: PAGE_SIZE,
      });
      if (requestSeq !== searchRequestSeqRef.current) return;

      if (result.exercises.length > 0) {
        upsertExercises(result.exercises);
      }

      const planSet = new Set(currentPlanRef.current);
      const incoming = toAddSearchDisplayItems(
        result.exercises,
        result.uncachedResults,
        planSet,
      );
      let appendedCount = 0;
      setRemoteSearchItems((prev) => {
        const seen = new Set(prev.map((item) => item.key));
        const appended = incoming.filter((item) => !seen.has(item.key));
        appendedCount = appended.length;
        return [...prev, ...appended];
      });
      setSearchVisibleCount((prev) => prev + Math.max(appendedCount, PAGE_SIZE));
      setSearchOffset(nextOffset);
      setHasMoreRemoteSearch(result.hasMoreRemote);

      if (result.warning) {
        setSearchNotice(result.warning);
      } else if (result.newlyCachedCount > 0) {
        setSearchNotice(
          `Saved ${result.newlyCachedCount} more ${
            result.newlyCachedCount === 1 ? "exercise" : "exercises"
          } to your library.`,
        );
      }
    } catch (error) {
      logger.error("Failed to load more search results in AddExercise", {
        error,
        query: activeQuery,
        searchOffset,
      });
      setSearchError("Could not load more search results. Please try again.");
    } finally {
      isLoadingMoreSearchRef.current = false;
      setIsLoadingMoreSearch(false);
    }
  }, [
    isSearching,
    searchVisibleCount,
    activeSearchPool.length,
    searchQuery,
    hasRemoteSearched,
    hasMoreRemoteSearch,
    searchOffset,
    upsertExercises,
    toAddSearchDisplayItems,
  ]);

  const displayData = useMemo<AddExerciseDisplayItem[]>(() => {
    if (isSearchActive) {
      return visibleSearchItems;
    }
    return browseItems.map((exercise) => ({
      kind: "cached" as const,
      key: `browse-${exercise.id}`,
      exercise,
    }));
  }, [isSearchActive, visibleSearchItems, browseItems]);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleUncachedPress = async (exercise: ExerciseDbExercise) => {
    setOpeningUncachedId(exercise.id);
    try {
      const resolved = await resolveExerciseForLibraryOpen(exercise);
      if (resolved.status === "auth_required") {
        if (Platform.OS === "web") {
          showAlert("Sign in required", "Sign in to save this exercise and add it to your plan.");
          router.push("/sign-in");
        } else {
          Alert.alert(
            "Sign in required",
            "Sign in to save this exercise and add it to your plan.",
            [
              { text: "Cancel", style: "cancel" },
              { text: "Sign In", onPress: () => router.push("/sign-in") },
            ],
          );
        }
        return;
      }
      if (resolved.status === "error") {
        showAlert("Unable to save exercise", resolved.message);
        return;
      }

      upsertExercise(resolved.exercise);
      setRemoteSearchItems((prev) =>
        prev.map((item) =>
          item.kind === "uncached" && item.exercise.id === exercise.id
            ? { kind: "cached", key: `cached-${resolved.exercise.id}`, exercise: resolved.exercise }
            : item,
        ),
      );
      toggleSelect(resolved.exercise.id);
    } finally {
      setOpeningUncachedId(null);
    }
  };

  const handleAdd = async () => {
    if (isAddingRef.current) return;
    isAddingRef.current = true;
    setIsAdding(true);
    try {
      const ids = Array.from(selectedIds);
      const results = await Promise.all(
        ids.map((id) =>
          addExerciseToDay(dayName, id).catch((error) => {
            logger.error("Failed to add exercise to plan", { error, dayName, id });
            return false;
          }),
        ),
      );
      const failedIds = ids.filter((_, idx) => !results[idx]);
      if (failedIds.length === 0) {
        router.back();
        return;
      }
      // Keep only the failed ones selected so the user can retry.
      setSelectedIds(new Set(failedIds));
      showAlert(
        "Could not add exercises",
        `${failedIds.length} of ${ids.length} could not be saved to ${dayName}. Check your connection and try again.`,
      );
    } finally {
      isAddingRef.current = false;
      setIsAdding(false);
    }
  };

  // Match BottomNav.tsx height (55px content + safeBottom) so footer sits flush above BottomNav.
  const safeBottom = insets.bottom || Platform.select({ ios: 20, default: 10 });
  const navOffset = user ? 55 + safeBottom : 0;
  const footerPaddingBottom = user ? 12 : Math.max(insets.bottom, 12);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
    >
      <Stack.Screen options={{ title: `Add to ${dayName}` }} />

      {/* Non-shrinking Header: Search + Category Tabs + Tag Pills */}
      <View style={styles.headerContainer}>
        <ExerciseSearchBar
          value={searchQuery}
          onChangeText={(text) => {
            setSearchQuery(text);
            setSearchVisibleCount(PAGE_SIZE);
            if (!text.trim() || hasRemoteSearched) {
              resetSearchState();
            }
          }}
          onSubmit={handleSearch}
          onClear={() => {
            setSearchQuery("");
            resetSearchState();
          }}
          placeholder="Search exercises (local & ExerciseDB)"
          isLoading={isSearching}
          style={styles.searchBarSpacing}
        />

        <View style={styles.tabRow}>
          {(
            [
              { key: "all", label: "All" },
              { key: "gym", label: "🏋️ Gym" },
              { key: "cardio", label: "🫀 Cardio" },
            ] as const
          ).map((tab, idx, arr) => {
            const isActive = activeCategory === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[
                  styles.tab,
                  idx === arr.length - 1 && styles.lastTab,
                  isActive && styles.activeTab,
                ]}
                onPress={() => {
                  hasUserScrolledRef.current = false;
                  setActiveCategory(tab.key);
                  setActiveTag(null);
                  setSearchVisibleCount(PAGE_SIZE);
                }}
              >
                <Text style={[styles.tabText, isActive && styles.activeTabText]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.tagScroll}
          contentContainerStyle={styles.tagRow}
        >
          <TouchableOpacity
            style={[styles.tagPill, !activeTag && styles.activeTag]}
            onPress={() => {
              hasUserScrolledRef.current = false;
              setActiveTag(null);
              setSearchVisibleCount(PAGE_SIZE);
            }}
          >
            <Text style={[styles.tagText, !activeTag && styles.activeTagText]}>
              All
            </Text>
          </TouchableOpacity>
          {tags.map((tag) => (
            <TouchableOpacity
              key={tag}
              style={[styles.tagPill, activeTag === tag && styles.activeTag]}
              onPress={() => {
                hasUserScrolledRef.current = false;
                setActiveTag(activeTag === tag ? null : tag);
                setSearchVisibleCount(PAGE_SIZE);
              }}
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
      </View>

      {/* Exercise List */}
      <FlatList
        ref={listRef}
        style={styles.listContainer}
        data={displayData}
        extraData={{
          isLoadingMore,
          isLoadingMoreSearch,
          hasMoreBrowse,
          hasMoreSearch,
          selectedCount: selectedIds.size,
          count: displayData.length,
        }}
        removeClippedSubviews={false}
        onScrollBeginDrag={() => {
          hasUserScrolledRef.current = true;
        }}
        onScroll={(e) => {
          if (e.nativeEvent.contentOffset.y > 10) {
            hasUserScrolledRef.current = true;
          }
        }}
        scrollEventThrottle={16}
        onEndReachedThreshold={0.25}
        onEndReached={() => {
          if (!hasUserScrolledRef.current) return;
          if (isSearchActive) {
            if (hasMoreSearch) handleLoadMoreSearch();
          } else if (hasMoreBrowse) {
            handleLoadMoreBrowse();
          }
        }}
        keyExtractor={(item) => item.key}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          isSearchActive ? (
            <>
              {searchError ? <Text style={styles.errorText}>{searchError}</Text> : null}
              {searchNotice ? <Text style={styles.noticeText}>{searchNotice}</Text> : null}
            </>
          ) : browseError ? (
            <Text style={styles.errorText}>{browseError}</Text>
          ) : null
        }
        renderItem={({ item }) => {
          if (item.kind === "uncached") {
            const isOpening = openingUncachedId === item.exercise.id;
            return (
              <TouchableOpacity
                style={styles.card}
                onPress={() => handleUncachedPress(item.exercise)}
                disabled={isOpening}
              >
                <View style={styles.checkbox}>
                  {isOpening ? (
                    <ActivityIndicator size="small" color={Colors.cobalt} />
                  ) : (
                    <Text style={styles.plusSign}>+</Text>
                  )}
                </View>
                <View style={styles.info}>
                  <Text style={styles.name}>{item.exercise.name}</Text>
                  <Text style={styles.sets}>
                    {[item.exercise.bodyPart, item.exercise.target]
                      .filter(Boolean)
                      .join(" • ") || "ExerciseDB result"}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          }

          const ex = item.exercise;
          const isSelected = selectedIds.has(ex.id);
          const openExerciseDetails = () => router.push(`/exercise/${ex.id}`);
          return (
            <View style={[styles.card, isSelected && styles.cardSelected]}>
              <TouchableOpacity
                style={styles.selectableCardContent}
                onPress={() => toggleSelect(ex.id)}
                activeOpacity={0.85}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isSelected }}
                accessibilityLabel={`Select ${ex.name}`}
              >
                <View
                  style={[
                    styles.checkbox,
                    isSelected && styles.checkboxSelected,
                  ]}
                >
                  {isSelected ? <Text style={styles.checkmark}>✓</Text> : null}
                </View>
                <View style={styles.info}>
                  <Text style={styles.name}>{ex.name}</Text>
                  <Text style={styles.sets}>{ex.sets}</Text>
                  <View style={styles.exerciseTagRow}>
                    <View
                      style={[
                        styles.categoryBadge,
                        ex.category === "cardio"
                          ? styles.cardioBadge
                          : styles.gymBadge,
                      ]}
                    >
                      <Text style={styles.categoryText}>{ex.category}</Text>
                    </View>
                    {ex.tags.slice(0, 3).map((tag) => (
                      <View key={tag} style={styles.miniTag}>
                        <Text style={styles.miniTagText}>{tag}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              </TouchableOpacity>
              <View style={styles.cardActions}>
                <ExerciseThumbnail exercise={ex} onPress={openExerciseDetails} />
                <TouchableOpacity
                  style={styles.detailsButton}
                  onPress={openExerciseDetails}
                  activeOpacity={0.75}
                  accessibilityRole="link"
                  accessibilityLabel={`How to perform ${ex.name}`}
                >
                  <Text style={styles.detailsButtonText}>How to</Text>
                  <Text style={styles.detailsChevron}>›</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          isSearchActive ? (
            isSearching ? (
              <View style={styles.loadingState}>
                <ActivityIndicator size="small" color={Colors.cobalt} />
                <Text style={styles.emptyText}>Searching ExerciseDB...</Text>
              </View>
            ) : (
              <View style={styles.empty}>
                <Text style={styles.emptyText}>
                  No matching exercises found. Tap Search to query ExerciseDB.
                </Text>
              </View>
            )
          ) : isLoadingPage ? (
            <View style={styles.loadingState}>
              <ActivityIndicator size="small" color={Colors.cobalt} />
              <Text style={styles.emptyText}>Loading exercises...</Text>
            </View>
          ) : (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>
                {activeTag
                  ? `No remaining exercises for "${activeTag}".`
                  : "All exercises already added!"}
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          isSearchActive ? (
            hasMoreSearch ? (
              <View style={styles.footerWrap}>
                <TouchableOpacity
                  style={[styles.loadMoreButton, isLoadingMoreSearch && styles.loadMoreButtonDisabled]}
                  onPress={handleLoadMoreSearch}
                  disabled={isLoadingMoreSearch}
                  activeOpacity={0.85}
                >
                  {isLoadingMoreSearch ? (
                    <ActivityIndicator size="small" color={Colors.white} />
                  ) : (
                    <Text style={styles.loadMoreButtonText}>
                      {searchVisibleCount < activeSearchPool.length
                        ? `Load More (${Math.min(PAGE_SIZE, activeSearchPool.length - visibleSearchItems.length)} more)`
                        : "Load More"}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : null
          ) : hasMoreBrowse ? (
            <View style={styles.footerWrap}>
              <TouchableOpacity
                style={[styles.loadMoreButton, isLoadingMore && styles.loadMoreButtonDisabled]}
                onPress={handleLoadMoreBrowse}
                disabled={isLoadingMore}
                activeOpacity={0.85}
              >
                {isLoadingMore ? (
                  <ActivityIndicator size="small" color={Colors.white} />
                ) : (
                  <Text style={styles.loadMoreButtonText}>Load More</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : null
        }
      />

      {/* Flush Add Button Footer */}
      <View
        style={[
          styles.footer,
          { marginBottom: navOffset, paddingBottom: footerPaddingBottom },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.addButton,
            (selectedIds.size === 0 || isAdding) && styles.addButtonDisabled,
          ]}
          onPress={handleAdd}
          disabled={selectedIds.size === 0 || isAdding}
          activeOpacity={0.85}
        >
          <Text style={styles.addButtonText}>
            {isAdding
              ? "Adding…"
              : selectedIds.size === 0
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
  headerContainer: {
    flexShrink: 0,
    backgroundColor: Colors.canvas,
    paddingTop: 12,
    paddingHorizontal: Spacing.screenX,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  searchBarSpacing: {
    marginBottom: 10,
  },
  tabRow: {
    flexDirection: "row",
    backgroundColor: Colors.surface,
    borderRadius: Radii.tile,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    padding: 4,
    marginBottom: 10,
    gap: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Radii.pill,
    backgroundColor: "transparent",
    alignItems: "center",
  },
  lastTab: {
    marginRight: 0,
  },
  activeTab: {
    backgroundColor: Colors.cobalt,
  },
  tabText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.slate,
  },
  activeTabText: {
    color: Colors.white,
    fontWeight: "700",
  },
  tagScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  tagRow: {
    paddingVertical: 2,
    alignItems: "center",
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
  listContainer: {
    flex: 1,
    minHeight: 0,
  },
  list: {
    paddingHorizontal: Spacing.screenX,
    paddingTop: 16,
    paddingBottom: 24,
  },
  errorText: {
    color: Colors.danger,
    fontSize: 13,
    marginBottom: 10,
  },
  noticeText: {
    color: Colors.cobalt,
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 10,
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
  selectableCardContent: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    minWidth: 0,
  },
  cardActions: {
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    marginLeft: 8,
  },
  thumbnailButton: {
    width: 54,
    height: 54,
    borderRadius: Radii.tile,
    overflow: "hidden",
    backgroundColor: Colors.tintSubtle,
  },
  thumbnail: {
    width: "100%",
    height: "100%",
  },
  thumbnailPlaceholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.tintSubtle,
  },
  thumbnailPlaceholderIcon: {
    fontSize: 22,
  },
  detailsButton: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 3,
    paddingHorizontal: 4,
  },
  detailsButtonText: {
    color: Colors.cobalt,
    fontSize: 10,
    fontWeight: "700",
  },
  detailsChevron: {
    color: Colors.cobalt,
    fontSize: 14,
    fontWeight: "700",
    marginLeft: 2,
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
  plusSign: {
    color: Colors.cobalt,
    fontSize: 15,
    fontWeight: "700",
  },
  info: {
    flex: 1,
  },
  name: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.navy,
    marginBottom: 2,
    textTransform: "capitalize",
  },
  sets: {
    fontSize: 12,
    color: Colors.slate,
    marginBottom: 6,
    textTransform: "capitalize",
  },
  exerciseTagRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
  },
  categoryBadge: {
    borderRadius: Radii.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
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
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  miniTagText: {
    fontSize: 10,
    color: Colors.cobalt,
    fontWeight: "600",
    textTransform: "capitalize",
  },
  loadingState: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 32,
  },
  empty: {
    padding: 40,
    alignItems: "center",
  },
  emptyText: {
    fontSize: 14,
    color: Colors.slate,
    textAlign: "center",
  },
  footerWrap: {
    paddingTop: 6,
    paddingBottom: 12,
    alignItems: "center",
  },
  loadMoreButton: {
    backgroundColor: Colors.cobalt,
    borderRadius: Radii.tile,
    paddingHorizontal: 24,
    paddingVertical: 12,
    minWidth: 160,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    ...SharedStyles.ctaShadow,
  },
  loadMoreButtonDisabled: {
    opacity: 0.7,
  },
  loadMoreButtonText: {
    color: Colors.white,
    fontSize: 14,
    fontWeight: "700",
  },
  footer: {
    flexShrink: 0,
    paddingHorizontal: Spacing.screenX,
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
