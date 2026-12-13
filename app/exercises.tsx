import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Link, Stack, useRouter } from 'expo-router';
import { useWorkout } from '../context/WorkoutContext';
import { useAuth } from '../context/AuthContext';
import { Colors, Radii, SharedStyles, Spacing } from '../constants/theme';
import ExerciseSearchBar from '../components/ExerciseSearchBar';
import {
  hydrateExercisesMedia,
  resolveExerciseForLibraryOpen,
  searchAndCacheExercises,
} from './services/exerciseLibrarySearchService';
import { ExerciseDbExercise } from './services/exerciseDbService';
import { fetchExercisesPage } from './services/workoutService';
import { showAlert } from '../utils/alert';
import { getPublicStorageUrl } from './utils/exerciseMediaCache';
import { dedupeLabels, formatTitleCase } from './utils/formatters';
import { logger } from '../utils/logger';
import { Exercise } from './types';

const PAGE_SIZE = 10;

type SearchDisplayItem =
  | { kind: 'cached'; key: string; exercise: Exercise }
  | { kind: 'uncached'; key: string; exercise: ExerciseDbExercise };

function resolveExerciseCardImageUrl(exercise: Exercise): string | null {
  if (exercise.image_url) return exercise.image_url;
  if (exercise.supabase_gif_path) {
    return exercise.supabase_gif_path.startsWith('http')
      ? exercise.supabase_gif_path
      : getPublicStorageUrl(exercise.supabase_gif_path);
  }
  return null;
}

function CardMedia({ uri, alt }: { uri: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);

  if (!uri || failed) {
    return (
      <View style={[styles.cardImage, styles.placeholderImage]}>
        <Text style={styles.placeholderText}>No Image</Text>
      </View>
    );
  }

  if (Platform.OS === 'web') {
    return (
      <img
        src={uri}
        alt={alt}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          backgroundColor: '#f6f6f6',
          position: 'absolute',
          top: 0,
          left: 0,
        }}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <Image
      source={{ uri }}
      style={[styles.cardImage, { backgroundColor: '#f6f6f6' }]}
      resizeMode="contain"
      onError={() => setFailed(true)}
    />
  );
}

function ExerciseCardList({ exercise }: { exercise: Exercise }) {
  const imageUrl = resolveExerciseCardImageUrl(exercise);
  const displayTags = dedupeLabels(exercise.tags ?? []).slice(0, 3);

  return (
    <Link href={`/exercise/${exercise.id}`} asChild>
      <TouchableOpacity style={styles.listCard}>
        <CardMedia uri={imageUrl} alt={exercise.name} />
        <View style={styles.listCardOverlay}>
          <Text style={styles.listCardNameOverlay}>{formatTitleCase(exercise.name)}</Text>
          {displayTags.length > 0 ? (
            <Text style={styles.listCardSetsOverlay} numberOfLines={1}>
              {displayTags.join(' • ')}
            </Text>
          ) : null}
        </View>
      </TouchableOpacity>
    </Link>
  );
}

function SearchExerciseCard({
  item,
  onPress,
  opening,
}: {
  item: SearchDisplayItem;
  onPress: () => void;
  opening: boolean;
}) {
  const isCached = item.kind === 'cached';
  const name = formatTitleCase(item.exercise.name);
  const imageUrl = isCached
    ? resolveExerciseCardImageUrl(item.exercise)
    : item.exercise.imageUrl || item.exercise.gifUrl;
  const subtitleLabels = isCached
    ? dedupeLabels([item.exercise.target_muscle, ...(item.exercise.tags ?? []).slice(0, 2)])
    : dedupeLabels([item.exercise.bodyPart, item.exercise.target]);
  const subtitle =
    subtitleLabels.join(' • ') || (isCached ? 'Cached exercise' : 'ExerciseDB result');

  return (
    <TouchableOpacity style={styles.listCard} onPress={onPress} disabled={opening}>
      <CardMedia uri={imageUrl} alt={name} />
      <View style={styles.listCardOverlay}>
        <Text style={styles.listCardNameOverlay}>{name}</Text>
        <Text style={styles.listCardSetsOverlay} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      {opening ? (
        <View style={styles.openingOverlay}>
          <ActivityIndicator color={Colors.cobalt} />
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

export default function ExercisesScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const {
    getUniqueTags,
    upsertExercise,
    upsertExercises,
    state,
  } = useWorkout();

  const [activeTab, setActiveTab] = useState<'cardio' | 'gym' | 'search'>('gym');
  const [activeTag, setActiveTag] = useState<string | null>(null);

  // Paginated browse state (10 exercises per page)
  const [browseItems, setBrowseItems] = useState<Exercise[]>([]);
  const [nextCursorId, setNextCursorId] = useState<number | null>(null);
  const [hasMoreBrowse, setHasMoreBrowse] = useState(false);
  const [isLoadingPage, setIsLoadingPage] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [usingOfflineSlice, setUsingOfflineSlice] = useState(false);

  // Search state (10 results per page + ExerciseDB caching)
  const [searchQuery, setSearchQuery] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [searchItems, setSearchItems] = useState<SearchDisplayItem[]>([]);
  const [searchVisibleCount, setSearchVisibleCount] = useState(PAGE_SIZE);
  const [searchOffset, setSearchOffset] = useState(0);
  const [hasMoreRemoteSearch, setHasMoreRemoteSearch] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingMoreSearch, setIsLoadingMoreSearch] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [openingExerciseId, setOpeningExerciseId] = useState<string | null>(null);

  const listRef = useRef<FlatList<Exercise | SearchDisplayItem>>(null);
  const browseRequestSeqRef = useRef(0);
  const searchRequestSeqRef = useRef(0);
  const isLoadingMoreBrowseRef = useRef(false);
  const isLoadingMoreSearchRef = useRef(false);
  const hasUserScrolledRef = useRef(false);
  const activeSearchQueryRef = useRef('');
  const hydratedAttemptedIdsRef = useRef<Set<number>>(new Set());
  const exercisesRef = useRef<Exercise[]>(state.exercises);
  exercisesRef.current = state.exercises;

  const selectedCategory = activeTab === 'cardio' ? 'cardio' : 'gym';
  const tags = useMemo(
    () => (activeTab === 'search' ? [] : getUniqueTags(selectedCategory)),
    [activeTab, selectedCategory, getUniqueTags],
  );

  const getLocalFilteredExercises = useCallback(
    (category: 'cardio' | 'gym', tag: string | null) => {
      const base = exercisesRef.current.filter((ex) => ex.category === category);
      return tag ? base.filter((ex) => ex.tags.includes(tag)) : base;
    },
    [],
  );

  const loadInitialBrowsePage = useCallback(
    async (category: 'cardio' | 'gym', tag: string | null) => {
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
          category,
          tag,
          afterId: null,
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

        logger.warn('Falling back to local exercises slice after paginated fetch failure', {
          error,
          category,
          tag,
        });

        const localFiltered = getLocalFilteredExercises(category, tag);
        const firstSlice = localFiltered.slice(0, PAGE_SIZE);
        setBrowseItems(firstSlice);
        setNextCursorId(firstSlice.length > 0 ? firstSlice[firstSlice.length - 1].id : null);
        setHasMoreBrowse(localFiltered.length > PAGE_SIZE);
        setUsingOfflineSlice(true);

        if (localFiltered.length === 0) {
          setBrowseError('Could not load exercises right now.');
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
    if (activeTab === 'search') return;
    loadInitialBrowsePage(selectedCategory, activeTag);
  }, [activeTab, selectedCategory, activeTag, loadInitialBrowsePage]);

  useEffect(() => {
    if (!usingOfflineSlice || activeTab === 'search' || browseItems.length > 0) return;
    const localFiltered = getLocalFilteredExercises(selectedCategory, activeTag);
    if (localFiltered.length === 0) return;
    const firstSlice = localFiltered.slice(0, PAGE_SIZE);
    setBrowseItems(firstSlice);
    setNextCursorId(firstSlice[firstSlice.length - 1]?.id ?? null);
    setHasMoreBrowse(localFiltered.length > PAGE_SIZE);
    setBrowseError(null);
  }, [
    usingOfflineSlice,
    activeTab,
    browseItems.length,
    state.exercises,
    selectedCategory,
    activeTag,
    getLocalFilteredExercises,
  ]);

  const handleLoadMoreBrowse = useCallback(async () => {
    if (isLoadingPage || isLoadingMoreBrowseRef.current || !hasMoreBrowse) return;

    if (usingOfflineSlice) {
      const localFiltered = getLocalFilteredExercises(selectedCategory, activeTag);
      const nextCount = browseItems.length + PAGE_SIZE;
      const nextSlice = localFiltered.slice(0, nextCount);
      setBrowseItems(nextSlice);
      setNextCursorId(nextSlice.length > 0 ? nextSlice[nextSlice.length - 1].id : null);
      setHasMoreBrowse(localFiltered.length > nextSlice.length);
      return;
    }

    const requestSeq = browseRequestSeqRef.current;
    isLoadingMoreBrowseRef.current = true;
    setIsLoadingMore(true);
    setBrowseError(null);

    try {
      const page = await fetchExercisesPage({
        category: selectedCategory,
        tag: activeTag,
        afterId: nextCursorId,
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
      logger.error('Failed to load more exercises', {
        error,
        category: selectedCategory,
        tag: activeTag,
        nextCursorId,
      });
      setBrowseError('Could not load more exercises. Please try again.');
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
    selectedCategory,
    activeTag,
    browseItems.length,
    nextCursorId,
    upsertExercises,
  ]);

  const toSearchDisplayItems = useCallback(
    (exercises: Exercise[], uncached: ExerciseDbExercise[]): SearchDisplayItem[] => [
      ...exercises.map((exercise) => ({
        kind: 'cached' as const,
        key: `cached-${exercise.id}`,
        exercise,
      })),
      ...uncached.map((exercise) => ({
        kind: 'uncached' as const,
        key: `uncached-${exercise.id}`,
        exercise,
      })),
    ],
    [],
  );

  const handleSearch = async () => {
    const normalizedQuery = searchQuery.trim();
    if (!normalizedQuery) {
      return;
    }

    activeSearchQueryRef.current = normalizedQuery;
    const requestSeq = ++searchRequestSeqRef.current;
    hasUserScrolledRef.current = false;
    isLoadingMoreSearchRef.current = false;
    setHasSearched(true);
    setSearchError(null);
    setSearchNotice(null);
    setIsSearching(true);
    setIsLoadingMoreSearch(false);
    setSearchOffset(0);
    setHasMoreRemoteSearch(false);
    setSearchVisibleCount(PAGE_SIZE);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });

    try {
      const result = await searchAndCacheExercises(normalizedQuery, {
        offset: 0,
        limit: PAGE_SIZE,
      });
      if (requestSeq !== searchRequestSeqRef.current) return;
      if (result.exercises.length > 0) {
        upsertExercises(result.exercises);
      }

      setSearchItems(toSearchDisplayItems(result.exercises, result.uncachedResults));
      setHasMoreRemoteSearch(result.hasMoreRemote);

      if (result.warning) {
        setSearchNotice(result.warning);
      } else if (result.newlyCachedCount > 0) {
        setSearchNotice(
          `Saved ${result.newlyCachedCount} new ${
            result.newlyCachedCount === 1 ? 'exercise' : 'exercises'
          } to your database cache.`,
        );
      } else if (result.source === 'exercisedb_unauthenticated' && result.uncachedResults.length > 0) {
        setSearchNotice('Sign in to cache ExerciseDB search results in your database.');
      }
    } catch (error) {
      if (requestSeq !== searchRequestSeqRef.current) return;
      logger.error('Search failed for exercises screen', { error, query: normalizedQuery });
      setSearchError('Search failed. Please try again.');
      setSearchItems([]);
      setHasMoreRemoteSearch(false);
    } finally {
      if (requestSeq === searchRequestSeqRef.current) {
        setIsSearching(false);
      }
    }
  };

  const handleSearchResultPress = async (item: SearchDisplayItem) => {
    if (item.kind === 'cached') {
      upsertExercise(item.exercise);
      router.push(`/exercise/${item.exercise.id}`);
      return;
    }

    setOpeningExerciseId(item.exercise.id);
    try {
      const resolved = await resolveExerciseForLibraryOpen(item.exercise);
      if (resolved.status === 'auth_required') {
        if (Platform.OS === 'web') {
          showAlert('Sign in required', 'Sign in required to save this exercise and open details.');
          router.push('/sign-in');
        } else {
          Alert.alert(
            'Sign in required',
            'Sign in required to save this exercise and open details.',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Sign In',
                onPress: () => router.push('/sign-in'),
              },
            ],
          );
        }
        return;
      }

      if (resolved.status === 'error') {
        showAlert('Unable to open exercise', resolved.message);
        return;
      }

      upsertExercise(resolved.exercise);
      router.push(`/exercise/${resolved.exercise.id}`);
    } finally {
      setOpeningExerciseId(null);
    }
  };

  const handleLoadMoreSearch = useCallback(async () => {
    if (isSearching || isLoadingMoreSearchRef.current) return;

    if (searchVisibleCount < searchItems.length) {
      setSearchVisibleCount((prev) => prev + PAGE_SIZE);
      return;
    }

    const activeQuery = activeSearchQueryRef.current || searchQuery.trim();
    if (!hasMoreRemoteSearch || !activeQuery) return;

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

      const incoming = toSearchDisplayItems(result.exercises, result.uncachedResults);
      let appendedCount = 0;
      setSearchItems((prev) => {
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
            result.newlyCachedCount === 1 ? 'exercise' : 'exercises'
          } to your database cache.`,
        );
      }
    } catch (error) {
      logger.error('Failed to load more search results', {
        error,
        query: activeQuery,
        searchOffset,
      });
      setSearchError('Could not load more search results. Please try again.');
    } finally {
      isLoadingMoreSearchRef.current = false;
      setIsLoadingMoreSearch(false);
    }
  }, [
    isSearching,
    searchVisibleCount,
    searchItems.length,
    searchQuery,
    hasMoreRemoteSearch,
    searchOffset,
    upsertExercises,
    toSearchDisplayItems,
  ]);

  const visibleSearchItems = useMemo(
    () => searchItems.slice(0, searchVisibleCount),
    [searchItems, searchVisibleCount],
  );
  const hasMoreSearch =
    searchVisibleCount < searchItems.length || hasMoreRemoteSearch;

  useEffect(() => {
    const visibleExercises =
      activeTab === 'search'
        ? visibleSearchItems
            .filter((item): item is { kind: 'cached'; key: string; exercise: Exercise } => item.kind === 'cached')
            .map((item) => item.exercise)
        : browseItems;

    const missingMedia = visibleExercises.filter(
      (ex) =>
        !ex.image_url &&
        !ex.supabase_gif_path &&
        !hydratedAttemptedIdsRef.current.has(ex.id),
    );

    if (missingMedia.length === 0) return;

    missingMedia.forEach((ex) => hydratedAttemptedIdsRef.current.add(ex.id));

    let active = true;
    hydrateExercisesMedia(missingMedia, { limit: PAGE_SIZE })
      .then((updatedList) => {
        if (!active || updatedList.length === 0) return;
        const byId = new Map(updatedList.map((item) => [item.id, item]));
        upsertExercises(updatedList);
        setBrowseItems((prev) => prev.map((item) => byId.get(item.id) ?? item));
        setSearchItems((prev) =>
          prev.map((item) =>
            item.kind === 'cached' && byId.has(item.exercise.id)
              ? { ...item, exercise: byId.get(item.exercise.id)! }
              : item,
          ),
        );
      })
      .catch((error) => {
        logger.warn('Failed to hydrate exercise media', { error });
      });

    return () => {
      active = false;
    };
  }, [activeTab, browseItems, visibleSearchItems, upsertExercises]);

  const listData: Array<Exercise | SearchDisplayItem> =
    activeTab === 'search' ? visibleSearchItems : browseItems;

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: 'Exercises' }} />

      {/* Fixed Header with Tabs and Tags / Search */}
      <View style={styles.headerContainer}>
        <View style={styles.tabRow}>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'gym' && styles.activeTab]}
            onPress={() => {
              setActiveTab('gym');
              setActiveTag(null);
            }}
          >
            <Text style={[styles.tabText, activeTab === 'gym' && styles.activeTabText]}>
              🏋️ Gym Workout
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'cardio' && styles.activeTab]}
            onPress={() => {
              setActiveTab('cardio');
              setActiveTag(null);
            }}
          >
            <Text style={[styles.tabText, activeTab === 'cardio' && styles.activeTabText]}>
              🫀 Cardio
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, styles.lastTab, activeTab === 'search' && styles.activeTab]}
            onPress={() => {
              setActiveTab('search');
              setActiveTag(null);
            }}
          >
            <Text style={[styles.tabText, activeTab === 'search' && styles.activeTabText]}>
              🔎 Search
            </Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'search' ? (
          <ExerciseSearchBar
            value={searchQuery}
            onChangeText={(text) => {
              setSearchQuery(text);
              if (!text.trim()) {
                activeSearchQueryRef.current = '';
                setHasSearched(false);
                setSearchItems([]);
                setSearchOffset(0);
                setHasMoreRemoteSearch(false);
                setSearchVisibleCount(PAGE_SIZE);
                setSearchError(null);
                setSearchNotice(null);
              }
            }}
            onSubmit={handleSearch}
            onClear={() => {
              activeSearchQueryRef.current = '';
              setSearchQuery('');
              setHasSearched(false);
              setSearchItems([]);
              setSearchOffset(0);
              setHasMoreRemoteSearch(false);
              setSearchVisibleCount(PAGE_SIZE);
              setSearchError(null);
              setSearchNotice(null);
            }}
            isLoading={isSearching}
          />
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.tagScroll}
            contentContainerStyle={styles.tagPillRow}
          >
            <TouchableOpacity
              style={[styles.tagPill, !activeTag && styles.activeTagPill]}
              onPress={() => setActiveTag(null)}
            >
              <Text style={[styles.tagPillText, !activeTag && styles.activeTagPillText]}>
                All
              </Text>
            </TouchableOpacity>
            {tags.map((tag) => (
              <TouchableOpacity
                key={tag}
                style={[styles.tagPill, activeTag === tag && styles.activeTagPill]}
                onPress={() => setActiveTag(activeTag === tag ? null : tag)}
              >
                <Text style={[styles.tagPillText, activeTag === tag && styles.activeTagPillText]}>
                  {tag}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}
      </View>

      {/* Paginated List */}
      <FlatList
        ref={listRef}
        style={styles.listContainer}
        contentContainerStyle={styles.listContent}
        data={listData}
        extraData={{
          isLoadingMore,
          isLoadingMoreSearch,
          hasMoreBrowse,
          hasMoreSearch,
          count: listData.length,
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
          if (activeTab === 'search') {
            if (hasMoreSearch) handleLoadMoreSearch();
          } else if (hasMoreBrowse) {
            handleLoadMoreBrowse();
          }
        }}
        keyExtractor={(item) => ('kind' in item ? item.key : String(item.id))}
        renderItem={({ item }) =>
          'kind' in item ? (
            <SearchExerciseCard
              item={item}
              opening={item.kind === 'uncached' && openingExerciseId === item.exercise.id}
              onPress={() => handleSearchResultPress(item)}
            />
          ) : (
            <ExerciseCardList exercise={item} />
          )
        }
        ListHeaderComponent={
          activeTab === 'search' ? (
            <>
              {searchError ? <Text style={styles.searchError}>{searchError}</Text> : null}
              {searchNotice ? <Text style={styles.searchNoticeText}>{searchNotice}</Text> : null}
            </>
          ) : browseError ? (
            <Text style={styles.searchError}>{browseError}</Text>
          ) : null
        }
        ListEmptyComponent={
          activeTab === 'search' ? (
            isSearching ? (
              <View style={styles.loadingState}>
                <ActivityIndicator size="small" color={Colors.cobalt} />
                <Text style={styles.searchEmptyText}>Searching ExerciseDB...</Text>
              </View>
            ) : hasSearched && searchQuery.trim().length > 0 ? (
              <Text style={styles.searchEmptyText}>
                No exercises found for "{searchQuery.trim()}".
              </Text>
            ) : (
              <Text style={styles.searchEmptyText}>
                Search ExerciseDB by name to discover and cache exercises.
              </Text>
            )
          ) : isLoadingPage ? (
            <View style={styles.loadingState}>
              <ActivityIndicator size="small" color={Colors.cobalt} />
              <Text style={styles.searchEmptyText}>Loading exercises...</Text>
            </View>
          ) : (
            <Text style={styles.searchEmptyText}>
              No exercises found{activeTag ? ` for "${activeTag}"` : ''}.
            </Text>
          )
        }
        ListFooterComponent={
          activeTab === 'search' ? (
            <View style={styles.footerWrap}>
              {hasMoreSearch ? (
                <TouchableOpacity
                  style={[styles.loadMoreButton, isLoadingMoreSearch && styles.loadMoreButtonDisabled]}
                  onPress={handleLoadMoreSearch}
                  disabled={isLoadingMoreSearch}
                  activeOpacity={0.8}
                >
                  {isLoadingMoreSearch ? (
                    <ActivityIndicator size="small" color={Colors.white} />
                  ) : (
                    <Text style={styles.loadMoreButtonText}>
                      {searchVisibleCount < searchItems.length
                        ? `Load More (${Math.min(PAGE_SIZE, searchItems.length - visibleSearchItems.length)} more)`
                        : 'Load More'}
                    </Text>
                  )}
                </TouchableOpacity>
              ) : null}
              {!user ? (
                <Text style={styles.searchHintText}>
                  You can search while logged out. Sign in is required to save new exercises to your exercises table.
                </Text>
              ) : null}
            </View>
          ) : (
            <View style={styles.footerWrap}>
              {hasMoreBrowse ? (
                <TouchableOpacity
                  style={[styles.loadMoreButton, isLoadingMore && styles.loadMoreButtonDisabled]}
                  onPress={handleLoadMoreBrowse}
                  disabled={isLoadingMore}
                  activeOpacity={0.8}
                >
                  {isLoadingMore ? (
                    <ActivityIndicator size="small" color={Colors.white} />
                  ) : (
                    <Text style={styles.loadMoreButtonText}>Load More</Text>
                  )}
                </TouchableOpacity>
              ) : browseItems.length > 0 && !isLoadingPage ? (
                <Text style={styles.endOfListText}>
                  Showing all {browseItems.length}{' '}
                  {browseItems.length === 1 ? 'exercise' : 'exercises'}
                </Text>
              ) : null}
            </View>
          )
        }
      />
    </View>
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
  tagScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  listContainer: {
    flex: 1,
    minHeight: 0,
  },
  listContent: {
    padding: Spacing.screenX,
    paddingBottom: Spacing.bottomClearance,
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: Radii.tile,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    padding: 4,
    marginBottom: 12,
    gap: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: Radii.pill,
    backgroundColor: 'transparent',
    alignItems: 'center',
  },
  lastTab: {
    marginRight: 0,
  },
  activeTab: {
    backgroundColor: Colors.cobalt,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.slate,
  },
  activeTabText: {
    color: Colors.white,
    fontWeight: '700',
  },
  tagPillRow: {
    paddingBottom: 4,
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
  activeTagPill: {
    backgroundColor: Colors.cobaltTint,
    borderColor: Colors.highlightBorder,
  },
  tagPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.slate,
    textTransform: 'capitalize',
  },
  activeTagPillText: {
    color: Colors.cobalt,
    fontWeight: '700',
  },
  searchError: {
    color: Colors.danger,
    fontSize: 13,
    marginBottom: 10,
  },
  searchNoticeText: {
    color: Colors.cobalt,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 12,
  },
  searchEmptyText: {
    fontSize: 14,
    color: Colors.slate,
    marginBottom: 12,
  },
  searchHintText: {
    fontSize: 12,
    color: Colors.slate,
    marginTop: 8,
    lineHeight: 18,
  },
  loadingState: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 16,
  },
  listCard: {
    ...SharedStyles.surfaceCard,
    marginBottom: 16,
    overflow: 'hidden',
    height: 200,
    position: 'relative',
  },
  cardImage: {
    width: '100%',
    height: '100%',
    position: 'absolute',
  },
  placeholderImage: {
    backgroundColor: Colors.tintSubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  placeholderText: {
    color: Colors.slate,
    fontSize: 16,
  },
  listCardOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(37,56,91,0.78)',
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  listCardNameOverlay: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.white,
    textAlign: 'center',
    textTransform: 'capitalize',
  },
  listCardSetsOverlay: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.78)',
    textAlign: 'center',
    marginTop: 2,
    textTransform: 'capitalize',
  },
  openingOverlay: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderRadius: 20,
    padding: 6,
  },
  footerWrap: {
    paddingTop: 4,
    paddingBottom: 16,
    alignItems: 'center',
  },
  loadMoreButton: {
    backgroundColor: Colors.cobalt,
    borderRadius: Radii.tile,
    paddingHorizontal: 24,
    paddingVertical: 12,
    minWidth: 160,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    ...SharedStyles.ctaShadow,
  },
  loadMoreButtonDisabled: {
    opacity: 0.7,
  },
  loadMoreButtonText: {
    color: Colors.white,
    fontSize: 14,
    fontWeight: '700',
  },
  endOfListText: {
    fontSize: 12,
    color: Colors.slate,
    fontWeight: '500',
    marginTop: 4,
  },
});
