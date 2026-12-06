import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Image,
} from 'react-native';
import { Link, Stack, useRouter } from 'expo-router';
import { useWorkout } from '../context/WorkoutContext';
import { useAuth } from '../context/AuthContext';
import { Colors, Radii, SharedStyles } from '../constants/theme';
import { resolveExerciseForLibraryOpen } from './services/exerciseLibrarySearchService';
import {
  ExerciseDbExercise,
  searchExercisesByName,
} from './services/exerciseDbService';
import { logger } from '../utils/logger';
import { Exercise } from './types';

// Exercise Card Component
function ExerciseCardList({ exercise }: { exercise: Exercise }) {
  const imageUrl = exercise.image_url || exercise.supabase_gif_path;

  return (
    <Link href={`/exercise/${exercise.id}`} asChild>
      <TouchableOpacity style={styles.listCard}>
        {imageUrl ? (
          <Image 
            source={{ uri: imageUrl }} 
            style={styles.cardImage} 
            resizeMode="cover"
          />
        ) : (
          <View style={[styles.cardImage, styles.placeholderImage]}>
             <Text style={styles.placeholderText}>No Image</Text>
          </View>
        )}
        <View style={styles.listCardOverlay}>
          <Text style={styles.listCardNameOverlay}>{exercise.name}</Text>
        </View>
      </TouchableOpacity>
    </Link>
  );
}

function SearchExerciseCard({
  exercise,
  onPress,
  opening,
}: {
  exercise: ExerciseDbExercise;
  onPress: () => void;
  opening: boolean;
}) {
  const imageUrl = exercise.imageUrl || exercise.gifUrl;

  return (
    <TouchableOpacity style={styles.listCard} onPress={onPress} disabled={opening}>
      {imageUrl ? (
        <Image 
          source={{ uri: imageUrl }} 
          style={styles.cardImage} 
          resizeMode="cover"
        />
      ) : (
        <View style={[styles.cardImage, styles.placeholderImage]}>
           <Text style={styles.placeholderText}>No Image</Text>
        </View>
      )}
      <View style={styles.listCardOverlay}>
        <Text style={styles.listCardNameOverlay}>{exercise.name}</Text>
        <Text style={styles.listCardSetsOverlay}>
          {[exercise.bodyPart, exercise.target].filter(Boolean).join(' • ') || 'ExerciseDB result'}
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

export default function ExerciseLibraryScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { getExercisesByCategory, getUniqueTags, upsertExercise, state } = useWorkout();
  const [activeTab, setActiveTab] = useState<'cardio' | 'gym' | 'search'>('gym');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ExerciseDbExercise[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [openingExerciseId, setOpeningExerciseId] = useState<string | null>(null);

  const selectedCategory = activeTab === 'cardio' ? 'cardio' : 'gym';
  const tags = useMemo(
    () => (activeTab === 'search' ? [] : getUniqueTags(selectedCategory)),
    [activeTab, selectedCategory, state.exercises],
  );

  const filteredExercises = useMemo(() => {
    if (activeTab === 'search') {
      return [];
    }

    const exercises = getExercisesByCategory(selectedCategory);
    if (activeTag) {
      return exercises.filter((ex) => ex.tags.includes(activeTag));
    }
    return exercises;
  }, [activeTab, selectedCategory, activeTag, state.exercises]);

  const handleSearch = async () => {
    const normalizedQuery = searchQuery.trim();
    if (!normalizedQuery) {
      return;
    }

    setSearchError(null);
    setIsSearching(true);
    try {
      const results = await searchExercisesByName(normalizedQuery);
      setSearchResults(results);
    } catch (error) {
      logger.error('Search failed for exercise library', { error, query: normalizedQuery });
      setSearchError('Search failed. Please try again.');
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const handleSearchResultPress = async (exercise: ExerciseDbExercise) => {
    setOpeningExerciseId(exercise.id);
    try {
      const resolved = await resolveExerciseForLibraryOpen(exercise);
      if (resolved.status === 'auth_required') {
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
        return;
      }

      if (resolved.status === 'error') {
        Alert.alert('Unable to open exercise', resolved.message);
        return;
      }

      upsertExercise(resolved.exercise);
      router.push(`/exercise/${resolved.exercise.id}`);
    } finally {
      setOpeningExerciseId(null);
    }
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: 'Exercise Library' }} />

      {/* Fixed Header with Tabs and Tags */}
      <View style={styles.headerContainer}>
        {/* Tabs */}
        <View style={styles.tabRow}>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'gym' && styles.activeTab]}
            onPress={() => { setActiveTab('gym'); setActiveTag(null); }}
          >
            <Text style={[styles.tabText, activeTab === 'gym' && styles.activeTabText]}>
              🏋️ Gym Workout
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'cardio' && styles.activeTab]}
            onPress={() => { setActiveTab('cardio'); setActiveTag(null); }}
          >
            <Text style={[styles.tabText, activeTab === 'cardio' && styles.activeTabText]}>
              🫀 Cardio
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, styles.lastTab, activeTab === 'search' && styles.activeTab]}
            onPress={() => { setActiveTab('search'); setActiveTag(null); }}
          >
            <Text style={[styles.tabText, activeTab === 'search' && styles.activeTabText]}>
              🔎 Search
            </Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'search' ? (
          <View style={styles.searchContainer}>
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search exercises from ExerciseDB"
              style={styles.searchInput}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={handleSearch}
            />
            <TouchableOpacity
              style={[
                styles.searchButton,
                (!searchQuery.trim() || isSearching) && styles.searchButtonDisabled,
              ]}
              onPress={handleSearch}
              disabled={!searchQuery.trim() || isSearching}
            >
              {isSearching ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.searchButtonText}>Search</Text>
              )}
            </TouchableOpacity>
          </View>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tagPillRow}
          >
            <TouchableOpacity
              style={[styles.tagPill, !activeTag && styles.activeTagPill]}
              onPress={() => setActiveTag(null)}
            >
              <Text style={[styles.tagPillText, !activeTag && styles.activeTagPillText]}>All</Text>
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

      {/* Scrollable List */}
      <ScrollView style={styles.listContainer} contentContainerStyle={styles.listContent}>
        {activeTab === 'search' ? (
          <>
            {searchError ? <Text style={styles.searchError}>{searchError}</Text> : null}
            {!isSearching && searchResults.length === 0 && searchQuery.trim().length > 0 ? (
              <Text style={styles.searchEmptyText}>No exercises found for "{searchQuery.trim()}".</Text>
            ) : null}
            {!isSearching && searchResults.length === 0 && searchQuery.trim().length === 0 ? (
              <Text style={styles.searchEmptyText}>Search ExerciseDB by name to discover exercises.</Text>
            ) : null}
            {searchResults.map((exercise) => (
              <SearchExerciseCard
                key={exercise.id}
                exercise={exercise}
                opening={openingExerciseId === exercise.id}
                onPress={() => handleSearchResultPress(exercise)}
              />
            ))}
            {!user ? (
              <Text style={styles.searchHintText}>
                You can search while logged out. Sign in is required to save missing exercises to your library.
              </Text>
            ) : null}
          </>
        ) : (
          filteredExercises.map((ex) => (
            <ExerciseCardList key={ex.id} exercise={ex} />
          ))
        )}
        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  headerContainer: {
    backgroundColor: Colors.canvas,
    paddingTop: 12,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  listContainer: {
    flex: 1,
  },
  listContent: {
    padding: 20,
    paddingBottom: 112,
  },
  // Tabs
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
  // Tag Pills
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
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.tile,
    backgroundColor: Colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.navy,
    marginRight: 8,
  },
  searchButton: {
    backgroundColor: Colors.cobalt,
    borderRadius: Radii.tile,
    paddingHorizontal: 16,
    paddingVertical: 11,
    minWidth: 86,
    alignItems: 'center',
  },
  searchButtonDisabled: {
    opacity: 0.6,
  },
  searchButtonText: {
    color: Colors.white,
    fontSize: 14,
    fontWeight: '700',
  },
  searchError: {
    color: Colors.danger,
    fontSize: 13,
    marginBottom: 10,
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
  // List Card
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
});
