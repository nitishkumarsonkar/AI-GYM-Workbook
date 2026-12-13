import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
  Platform,
  LayoutAnimation,
} from "react-native";
import { Stack, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FontAwesome6 } from "@expo/vector-icons";
import { useAuth } from "../context/AuthContext";
import { Colors, Radii, SharedStyles } from "../constants/theme";
import { useWorkout } from "../context/WorkoutContext";
import { useHomeData } from "../context/HomeDataContext";
import {
  deleteAllWorkoutLogs,
  deleteWorkoutLogEntry,
  deleteWorkoutLogsBatch,
  deleteWorkoutLogsBeforeDate,
  deleteWorkoutLogsByDate,
  fetchWorkoutLogCountForDate,
  fetchWorkoutLogCounts,
  fetchWorkoutLogsPage,
  mergeHistoryCache,
  readHistoryCache,
  WorkoutLogCounts,
  WorkoutLogCursor,
  writeHistoryCache,
} from "./services/workoutLogService";
import { getLocalDateString, WorkoutLog } from "./types";
import { logger } from "../utils/logger";
import HistoryLogCard, { HistoryLogItem } from "../components/HistoryLogCard";
import HistoryManageModal, {
  ManageHistoryAction,
} from "../components/HistoryManageModal";
import SwipeableDeleteRow from "../components/SwipeableDeleteRow";
import ConfirmModal from "../components/ConfirmModal";
import StatusNoticeBanner from "../components/StatusNoticeBanner";
import { StatusNotice } from "../hooks/useTodayWorkoutLogging";

type PendingDeleteAction =
  | { kind: "single"; log: HistoryLogItem }
  | { kind: "date"; date: string; dateLabel: string; count: number | null }
  | { kind: "batch"; ids: string[]; count: number }
  | { kind: "older_30"; cutoffDate: string; count: number | null }
  | { kind: "older_90"; cutoffDate: string; count: number | null }
  | { kind: "clear_all"; count: number | null };

function getCutoffDateStr(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return getLocalDateString(d);
}

/** "8 logs", or just "logs" when the exact number is not known. */
function formatLogCount(count: number | null): string {
  if (count === null) return "logs";
  return `${count} ${count === 1 ? "log" : "logs"}`;
}

function getConfirmCopy(action: PendingDeleteAction | null): {
  title: string;
  message: string;
  confirmLabel: string;
} {
  if (!action) {
    return { title: "", message: "", confirmLabel: "Delete" };
  }

  switch (action.kind) {
    case "single": {
      const name =
        action.log.exerciseDetails?.name || `Exercise #${action.log.exercise_id}`;
      return {
        title: "Delete Workout Log",
        message: `Remove "${name}" logged on ${action.log.performed_at}?`,
        confirmLabel: "Delete",
      };
    }
    case "date":
      return {
        title: "Delete Day's History",
        message: `Delete all ${formatLogCount(action.count)} from ${action.dateLabel}? This cannot be undone.`,
        confirmLabel: "Delete Day",
      };
    case "batch":
      return {
        title: "Delete Selected Logs",
        message: `Delete ${action.count} selected ${action.count === 1 ? "log" : "logs"}? This cannot be undone.`,
        confirmLabel: `Delete (${action.count})`,
      };
    case "older_30":
      return {
        title: "Delete Older Than 30 Days",
        message: `Delete ${formatLogCount(action.count)} recorded before ${action.cutoffDate}?`,
        confirmLabel: "Delete Old Logs",
      };
    case "older_90":
      return {
        title: "Delete Older Than 90 Days",
        message: `Delete ${formatLogCount(action.count)} recorded before ${action.cutoffDate}?`,
        confirmLabel: "Delete Old Logs",
      };
    case "clear_all":
      return {
        title: "Clear All History",
        message: `Permanently delete all workout ${action.count === null ? "logs" : `logs (${action.count})`}? This cannot be undone.`,
        confirmLabel: "Clear All",
      };
  }
}

const HISTORY_PAGE_SIZE = 20;

export default function HistoryScreen() {
  const { user } = useAuth();
  const { state, refreshTodayLogs } = useWorkout();
  const { invalidateLogsCache } = useHomeData();
  const insets = useSafeAreaInsets();

  const [rawLogs, setRawLogs] = useState<WorkoutLog[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<WorkoutLogCursor | null>(null);
  const [usingCachedData, setUsingCachedData] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remoteCounts, setRemoteCounts] = useState<WorkoutLogCounts | null>(null);

  const cachedLogsRef = useRef<WorkoutLog[]>([]);
  const requestSeqRef = useRef(0);
  const isLoadingMoreRef = useRef(false);
  const hasUserScrolledRef = useRef(false);

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [isSwipingRow, setIsSwipingRow] = useState(false);
  const [manageModalVisible, setManageModalVisible] = useState(false);
  const [pendingDelete, setPendingDelete] =
    useState<PendingDeleteAction | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [statusNotice, setStatusNotice] = useState<StatusNotice | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showNotice = useCallback((notice: StatusNotice) => {
    setStatusNotice(notice);
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = setTimeout(() => {
      setStatusNotice(null);
      noticeTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const logs: HistoryLogItem[] = useMemo(() => {
    const exerciseMap = new Map(state.exercises.map((e) => [e.id, e]));
    return rawLogs.map((log) => ({
      ...log,
      exerciseDetails: exerciseMap.get(log.exercise_id),
    }));
  }, [rawLogs, state.exercises]);

  const loadInitialLogs = useCallback(
    async (mode: "focus" | "refresh" = "focus") => {
      if (!user?.id) return;

      const requestSeq = ++requestSeqRef.current;
      isLoadingMoreRef.current = false;
      hasUserScrolledRef.current = false;
      setError(null);
      setIsLoadingMore(false);

      if (mode === "refresh") {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      let cached: WorkoutLog[] = [];
      try {
        cached = await readHistoryCache(user.id);
        if (requestSeq !== requestSeqRef.current) return;
        cachedLogsRef.current = cached;

        if (cached.length > 0 && mode === "focus") {
          const initialCached = cached.slice(0, HISTORY_PAGE_SIZE);
          setRawLogs(initialCached);
          setHasMore(cached.length > HISTORY_PAGE_SIZE);
          setNextCursor(null);
          setUsingCachedData(true);
        }
      } catch (cacheErr) {
        logger.warn("Failed to read history file cache", { error: cacheErr });
      }

      try {
        // Syncs queued logs first, so the page below already includes them.
        await refreshTodayLogs();
        if (requestSeq !== requestSeqRef.current) return;
        const page = await fetchWorkoutLogsPage({
          userId: user.id,
          cursor: null,
          limit: HISTORY_PAGE_SIZE,
        });

        if (requestSeq !== requestSeqRef.current) return;

        setRawLogs(page.items);
        setNextCursor(page.nextCursor);
        setHasMore(page.hasMore);
        setUsingCachedData(false);
        setRemoteCounts(null);

        writeHistoryCache(user.id, page.items).catch((e) =>
          logger.warn("Failed to write history file cache", { error: e }),
        );
      } catch (err) {
        if (requestSeq !== requestSeqRef.current) return;
        logger.warn("Failed to fetch history page, checking file cache", {
          error: err,
          cachedCount: cached.length,
        });

        if (cached.length > 0) {
          const initialCached = cached.slice(0, HISTORY_PAGE_SIZE);
          setRawLogs(initialCached);
          setHasMore(cached.length > HISTORY_PAGE_SIZE);
          setNextCursor(null);
          setUsingCachedData(true);
        } else {
          setError("Could not load your workout history.");
        }
      } finally {
        if (requestSeq === requestSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [user?.id, refreshTodayLogs],
  );

  const handleLoadMore = useCallback(async () => {
    if (!user?.id || isLoading || isRefreshing || isLoadingMoreRef.current || !hasMore) {
      return;
    }

    if (usingCachedData) {
      const cached = cachedLogsRef.current;
      const nextCount = rawLogs.length + HISTORY_PAGE_SIZE;
      const nextSlice = cached.slice(0, nextCount);
      setRawLogs(nextSlice);
      setHasMore(cached.length > nextSlice.length);
      return;
    }

    const requestSeq = requestSeqRef.current;
    isLoadingMoreRef.current = true;
    setIsLoadingMore(true);

    try {
      const page = await fetchWorkoutLogsPage({
        userId: user.id,
        cursor: nextCursor,
        limit: HISTORY_PAGE_SIZE,
      });

      if (requestSeq !== requestSeqRef.current) return;

      setRawLogs((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const appended = page.items.filter((item) => !seen.has(item.id));
        return [...prev, ...appended];
      });
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);

      if (page.items.length > 0) {
        mergeHistoryCache(user.id, page.items).catch((e) =>
          logger.warn("Failed to merge paginated history into file cache", {
            error: e,
          }),
        );
      }
    } catch (err) {
      if (requestSeq !== requestSeqRef.current) return;
      logger.error("Failed to load more workout history", { error: err });
      showNotice({
        tone: "danger",
        message: "Could not load more history. Please try again.",
      });
    } finally {
      if (requestSeq === requestSeqRef.current) {
        isLoadingMoreRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [
    user?.id,
    isLoading,
    isRefreshing,
    hasMore,
    usingCachedData,
    rawLogs.length,
    nextCursor,
    showNotice,
  ]);

  useFocusEffect(
    useCallback(() => {
      loadInitialLogs("focus");
    }, [loadInitialLogs]),
  );

  const groupedLogs = useMemo(() => {
    const groups: Record<string, HistoryLogItem[]> = {};
    for (const log of logs) {
      if (!groups[log.performed_at]) {
        groups[log.performed_at] = [];
      }
      groups[log.performed_at].push(log);
    }
    return groups;
  }, [logs]);

  const sortedDates = useMemo(
    () => Object.keys(groupedLogs).sort((a, b) => b.localeCompare(a)),
    [groupedLogs],
  );

  const cutoff30 = useMemo(() => getCutoffDateStr(30), []);
  const cutoff90 = useMemo(() => getCutoffDateStr(90), []);

  // Only part of the history is loaded, so counts are unknown until the server answers.
  const totalCount = remoteCounts?.total ?? null;
  const olderThan30Count = remoteCounts?.olderThan30 ?? null;
  const olderThan90Count = remoteCounts?.olderThan90 ?? null;

  const requestDeleteDay = useCallback(
    (date: string, dateLabel: string) => {
      if (!user?.id) return;
      setPendingDelete({ kind: "date", date, dateLabel, count: null });
      fetchWorkoutLogCountForDate({ userId: user.id, performedAt: date })
        .then((count) =>
          setPendingDelete((prev) =>
            prev?.kind === "date" && prev.date === date ? { ...prev, count } : prev,
          ),
        )
        .catch((err) =>
          logger.warn("Failed to count logs for date", { date, error: err }),
        );
    },
    [user?.id],
  );

  const openManageModal = useCallback(() => {
    setManageModalVisible(true);
    setRemoteCounts(null);
    if (!user?.id) return;
    fetchWorkoutLogCounts({ userId: user.id, cutoff30, cutoff90 })
      .then((counts) => setRemoteCounts(counts))
      .catch((err) =>
        logger.warn("Failed to fetch remote history counts", {
          error: err,
        }),
      );
  }, [user?.id, cutoff30, cutoff90]);

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, []);

  const toggleExpandId = useCallback(
    (logId: string) => {
      if (openSwipeId !== null) {
        setOpenSwipeId(null);
        return;
      }
      if (Platform.OS !== "web") {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      }
      setExpandedIds((prev) => {
        const next = new Set(prev);
        if (next.has(logId)) {
          next.delete(logId);
        } else {
          next.add(logId);
        }
        return next;
      });
    },
    [openSwipeId],
  );

  const toggleSelectId = useCallback((logId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(logId)) {
        next.delete(logId);
      } else {
        next.add(logId);
      }
      return next;
    });
  }, []);

  const toggleSelectDay = useCallback(
    (date: string) => {
      const dayItems = groupedLogs[date] ?? [];
      if (dayItems.length === 0) return;
      setSelectedIds((prev) => {
        const next = new Set(prev);
        const allInDaySelected = dayItems.every((l) => next.has(l.id));
        dayItems.forEach((l) => {
          if (allInDaySelected) {
            next.delete(l.id);
          } else {
            next.add(l.id);
          }
        });
        return next;
      });
    },
    [groupedLogs],
  );

  const allSelected = logs.length > 0 && selectedIds.size === logs.length;

  const toggleSelectAll = useCallback(() => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(logs.map((l) => l.id)));
    }
  }, [allSelected, logs]);

  const handleSelectManageAction = useCallback(
    (action: ManageHistoryAction) => {
      setManageModalVisible(false);
      if (action === "older_30") {
        setPendingDelete({
          kind: "older_30",
          cutoffDate: cutoff30,
          count: olderThan30Count,
        });
      } else if (action === "older_90") {
        setPendingDelete({
          kind: "older_90",
          cutoffDate: cutoff90,
          count: olderThan90Count,
        });
      } else {
        setPendingDelete({
          kind: "clear_all",
          count: totalCount,
        });
      }
    },
    [cutoff30, cutoff90, olderThan30Count, olderThan90Count, totalCount],
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!pendingDelete || !user?.id) return;

    setIsDeleting(true);
    try {
      let ok = false;
      let nextLogs = rawLogs;
      let nextCached = cachedLogsRef.current;
      let successMsg = "Workout history updated.";

      switch (pendingDelete.kind) {
        case "single": {
          const target = pendingDelete.log;
          ok = await deleteWorkoutLogEntry({
            userId: user.id,
            logId: target.id,
            exerciseId: target.exercise_id,
            performedAt: target.performed_at,
          });
          if (ok) {
            nextLogs = rawLogs.filter((l) => l.id !== target.id);
            nextCached = nextCached.filter((l) => l.id !== target.id);
            successMsg = `Deleted ${target.exerciseDetails?.name || "workout log"}.`;
          }
          break;
        }
        case "date": {
          ok = await deleteWorkoutLogsByDate({
            userId: user.id,
            performedAt: pendingDelete.date,
          });
          if (ok) {
            nextLogs = rawLogs.filter(
              (l) => l.performed_at !== pendingDelete.date,
            );
            nextCached = nextCached.filter(
              (l) => l.performed_at !== pendingDelete.date,
            );
            successMsg = `Deleted ${formatLogCount(pendingDelete.count)} from ${pendingDelete.dateLabel}.`;
          }
          break;
        }
        case "batch": {
          const idSet = new Set(pendingDelete.ids);
          const entries = rawLogs
            .filter((l) => idSet.has(l.id))
            .map((l) => ({
              id: l.id,
              exerciseId: l.exercise_id,
              performedAt: l.performed_at,
            }));
          ok = await deleteWorkoutLogsBatch({
            userId: user.id,
            entries,
          });
          if (ok) {
            nextLogs = rawLogs.filter((l) => !idSet.has(l.id));
            nextCached = nextCached.filter((l) => !idSet.has(l.id));
            exitSelectionMode();
            successMsg = `Deleted ${entries.length} selected ${entries.length === 1 ? "log" : "logs"}.`;
          }
          break;
        }
        case "older_30":
        case "older_90": {
          ok = await deleteWorkoutLogsBeforeDate({
            userId: user.id,
            beforeDateStr: pendingDelete.cutoffDate,
          });
          if (ok) {
            nextLogs = rawLogs.filter(
              (l) => l.performed_at >= pendingDelete.cutoffDate,
            );
            nextCached = nextCached.filter(
              (l) => l.performed_at >= pendingDelete.cutoffDate,
            );
            successMsg = `Deleted ${formatLogCount(pendingDelete.count)} recorded before ${pendingDelete.cutoffDate}.`;
          }
          break;
        }
        case "clear_all": {
          ok = await deleteAllWorkoutLogs({ userId: user.id });
          if (ok) {
            nextLogs = [];
            nextCached = [];
            setHasMore(false);
            setNextCursor(null);
            exitSelectionMode();
            successMsg = "Cleared all workout history.";
          }
          break;
        }
      }

      if (ok) {
        setRawLogs(nextLogs);
        cachedLogsRef.current = nextCached;
        setRemoteCounts(null);
        setOpenSwipeId(null);
        if (nextLogs.length === 0 && selectionMode) {
          exitSelectionMode();
        }
        invalidateLogsCache();
        await refreshTodayLogs();
        showNotice({ tone: "success", message: successMsg });
      } else {
        showNotice({
          tone: "danger",
          message: "Could not delete workout history. Please try again.",
        });
      }
    } catch (err) {
      logger.error("Unexpected error deleting workout history", { error: err });
      showNotice({
        tone: "danger",
        message: "Could not delete workout history. Please try again.",
      });
    } finally {
      setIsDeleting(false);
      setPendingDelete(null);
    }
  }, [
    pendingDelete,
    user?.id,
    rawLogs,
    selectionMode,
    exitSelectionMode,
    invalidateLogsCache,
    refreshTodayLogs,
    showNotice,
  ]);

  const confirmCopy = useMemo(
    () => getConfirmCopy(pendingDelete),
    [pendingDelete],
  );

  const bottomNavHeight =
    (insets.bottom || Platform.select({ ios: 20, default: 10 })) + 64;

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          title: "Workout History",
          headerRight: () =>
            user && logs.length > 0 ? (
              selectionMode ? (
                <TouchableOpacity
                  onPress={exitSelectionMode}
                  style={styles.headerActionBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.headerActionText}>Cancel</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.headerActionsRow}>
                  <TouchableOpacity
                    onPress={() => {
                      setOpenSwipeId(null);
                      setSelectionMode(true);
                    }}
                    style={styles.headerActionBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Select workout logs to delete"
                  >
                    <Text style={styles.headerActionText}>Select</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={openManageModal}
                    style={styles.headerIconBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Manage workout history"
                  >
                    <FontAwesome6
                      name="ellipsis"
                      size={14}
                      color={Colors.cobalt}
                    />
                  </TouchableOpacity>
                </View>
              )
            ) : null,
        }}
      />

      <FlatList
        style={styles.container}
        data={!user || (isLoading && logs.length === 0) || error ? [] : sortedDates}
        keyExtractor={(date) => date}
        extraData={{
          expandedIds,
          selectedIds,
          selectionMode,
          openSwipeId,
          isLoadingMore,
          hasMore,
        }}
        scrollEnabled={!isSwipingRow}
        removeClippedSubviews={false}
        onScrollBeginDrag={() => {
          hasUserScrolledRef.current = true;
          if (openSwipeId) setOpenSwipeId(null);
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
          if (hasMore) {
            handleLoadMore();
          }
        }}
        refreshControl={
          user ? (
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadInitialLogs("refresh")}
              tintColor={Colors.cobalt}
            />
          ) : undefined
        }
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          selectionMode && { paddingBottom: bottomNavHeight + 88 },
        ]}
        ListHeaderComponent={
          <>
            <StatusNoticeBanner notice={statusNotice} />
            {usingCachedData && logs.length > 0 ? (
              <Text style={styles.offlineCacheHint}>
                Showing cached history · Pull down to refresh
              </Text>
            ) : null}
            {user && logs.length > 0 && !selectionMode ? (
              <Text style={styles.interactionHint}>
                Tap an exercise for sets & reps · Swipe left to delete
              </Text>
            ) : null}
          </>
        }
        ListEmptyComponent={
          !user ? (
            <View style={styles.centerContainer}>
              <Text style={styles.emptyText}>
                Please sign in to view your history.
              </Text>
            </View>
          ) : isLoading && logs.length === 0 ? (
            <View style={styles.centerContainer}>
              <ActivityIndicator size="large" color={Colors.cobalt} />
              <Text style={styles.loadingText}>Loading history...</Text>
            </View>
          ) : error ? (
            <View style={styles.centerContainer}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : (
            <View style={[styles.centerContainer, { minHeight: 300 }]}>
              <Text style={{ fontSize: 48 }}>📋</Text>
              <Text style={styles.emptyTitle}>No workout history yet</Text>
              <Text style={styles.emptySubTitle}>
                Complete exercises to see them here.
              </Text>
            </View>
          )
        }
        renderItem={({ item: date }) => {
          const dayName = new Date(date + "T12:00:00").toLocaleDateString(
            "en-US",
            { weekday: "long" },
          );
          const dateStr = new Date(date + "T12:00:00").toLocaleDateString(
            "en-US",
            { day: "numeric", month: "short", year: "numeric" },
          );
          const dayItems = groupedLogs[date] ?? [];
          const numExercises = dayItems.length;
          const allInDaySelected =
            numExercises > 0 && dayItems.every((l) => selectedIds.has(l.id));

          return (
            <View style={styles.dateGroup}>
              <View style={styles.dateHeaderRow}>
                <View style={styles.dateHeaderLeft}>
                  <View style={styles.dateAccentBar} />
                  <View>
                    <Text style={styles.dayName}>{dayName}</Text>
                    <Text style={styles.dateText}>{dateStr}</Text>
                  </View>
                </View>

                <View style={styles.dateHeaderRight}>
                  <View style={styles.sessionStatBadge}>
                    <Text style={styles.sessionStatText}>
                      {numExercises} {numExercises === 1 ? "log" : "logs"}
                    </Text>
                  </View>

                  {selectionMode ? (
                    <TouchableOpacity
                      style={[
                        styles.selectDayBtn,
                        allInDaySelected && styles.selectDayBtnActive,
                      ]}
                      onPress={() => toggleSelectDay(date)}
                      accessibilityRole="button"
                    >
                      <Text
                        style={[
                          styles.selectDayText,
                          allInDaySelected && styles.selectDayTextActive,
                        ]}
                      >
                        {allInDaySelected ? "Deselect" : "Select Day"}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={styles.deleteDayBtn}
                      onPress={() => requestDeleteDay(date, dateStr)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete all logs from ${dateStr}`}
                    >
                      <FontAwesome6
                        name="trash-can"
                        size={13}
                        color={Colors.danger}
                      />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
              <View style={styles.separator} />

              {dayItems.map((log, idx) => {
                const rowId = log.id || `${date}-${idx}`;
                return (
                  <SwipeableDeleteRow
                    key={rowId}
                    rowId={rowId}
                    enabled={!selectionMode}
                    isOpen={openSwipeId === rowId}
                    onOpenChange={setOpenSwipeId}
                    onSwipeActiveChange={setIsSwipingRow}
                    onDeleteRequest={() =>
                      setPendingDelete({ kind: "single", log })
                    }
                  >
                    <HistoryLogCard
                      log={log}
                      isExpanded={expandedIds.has(rowId)}
                      selectionMode={selectionMode}
                      isSelected={selectedIds.has(log.id)}
                      onToggleExpand={toggleExpandId}
                      onToggleSelect={toggleSelectId}
                    />
                  </SwipeableDeleteRow>
                );
              })}
            </View>
          );
        }}
        ListFooterComponent={
          user && logs.length > 0 && hasMore ? (
            <View style={styles.footerWrap}>
              {isLoadingMore ? (
                <ActivityIndicator size="small" color={Colors.cobalt} />
              ) : (
                <TouchableOpacity
                  style={styles.loadMoreBtn}
                  onPress={handleLoadMore}
                  accessibilityRole="button"
                >
                  <Text style={styles.loadMoreBtnText}>Load More History</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : null
        }
      />

      {selectionMode && logs.length > 0 ? (
        <View style={[styles.batchBar, { bottom: bottomNavHeight + 10 }]}>
          <TouchableOpacity
            style={styles.selectAllBtn}
            onPress={toggleSelectAll}
            accessibilityRole="button"
          >
            <Text style={styles.selectAllText}>
              {allSelected ? "Clear All" : "Select All"}
            </Text>
          </TouchableOpacity>

          <Text style={styles.selectedCountText}>
            {selectedIds.size} selected
          </Text>

          <TouchableOpacity
            style={[
              styles.batchDeleteBtn,
              selectedIds.size === 0 && styles.batchDeleteBtnDisabled,
            ]}
            disabled={selectedIds.size === 0}
            onPress={() =>
              setPendingDelete({
                kind: "batch",
                ids: Array.from(selectedIds),
                count: selectedIds.size,
              })
            }
            accessibilityRole="button"
          >
            <Text style={styles.batchDeleteText}>
              Delete ({selectedIds.size})
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <HistoryManageModal
        visible={manageModalVisible}
        totalCount={totalCount}
        olderThan30Count={olderThan30Count}
        olderThan90Count={olderThan90Count}
        onClose={() => setManageModalVisible(false)}
        onSelectAction={handleSelectManageAction}
      />

      <ConfirmModal
        visible={pendingDelete !== null}
        title={confirmCopy.title}
        message={confirmCopy.message}
        confirmLabel={confirmCopy.confirmLabel}
        destructive
        loading={isDeleting}
        onCancel={() => {
          if (!isDeleting) setPendingDelete(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  content: {
    padding: 20,
    paddingBottom: 112,
  },
  interactionHint: {
    fontSize: 12,
    fontWeight: "500",
    color: Colors.slate,
    marginBottom: 14,
  },
  offlineCacheHint: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.cobalt,
    marginBottom: 8,
  },
  footerWrap: {
    paddingVertical: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  loadMoreBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: Radii.pill,
    backgroundColor: Colors.cobaltTint,
  },
  loadMoreBtnText: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.cobalt,
  },
  headerActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginRight: 4,
  },
  headerActionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.full,
    backgroundColor: Colors.cobaltTint,
  },
  headerActionText: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.cobalt,
  },
  headerIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Colors.cobaltTint,
    alignItems: "center",
    justifyContent: "center",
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  dateHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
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
    fontWeight: "700",
    color: Colors.navy,
  },
  dateText: {
    fontSize: 12,
    color: Colors.slate,
    fontWeight: "600",
  },
  dateHeaderRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sessionStatBadge: {
    backgroundColor: Colors.cobaltTint,
    borderRadius: Radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  sessionStatText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.cobalt,
  },
  deleteDayBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.dangerTint,
    alignItems: "center",
    justifyContent: "center",
  },
  selectDayBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
  },
  selectDayBtnActive: {
    backgroundColor: Colors.cobalt,
    borderColor: Colors.cobalt,
  },
  selectDayText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.navy,
  },
  selectDayTextActive: {
    color: Colors.white,
  },
  separator: {
    height: 1,
    backgroundColor: Colors.divider,
    marginTop: 10,
    marginBottom: 16,
  },
  batchBar: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.navy,
    borderRadius: Radii.tile,
    paddingHorizontal: 14,
    paddingVertical: 10,
    ...SharedStyles.ctaShadow,
    shadowColor: Colors.navy,
  },
  selectAllBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  selectAllText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: "700",
  },
  selectedCountText: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 13,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  batchDeleteBtn: {
    backgroundColor: Colors.danger,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radii.pill,
  },
  batchDeleteBtnDisabled: {
    opacity: 0.45,
  },
  batchDeleteText: {
    color: Colors.white,
    fontSize: 13,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
});
