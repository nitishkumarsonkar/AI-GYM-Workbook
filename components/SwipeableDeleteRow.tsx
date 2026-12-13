import React, { useEffect, useMemo, useRef } from "react";
import {
  Animated,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { FontAwesome6 } from "@expo/vector-icons";
import { Colors, Radii } from "../constants/theme";

const ACTION_WIDTH = 84;
const OPEN_THRESHOLD = -42;
const FULL_SWIPE_THRESHOLD = -175;
const USE_NATIVE_DRIVER = Platform.OS !== "web";

type SwipeableDeleteRowProps = {
  rowId: string;
  enabled?: boolean;
  isOpen: boolean;
  onOpenChange: (rowId: string | null) => void;
  onSwipeActiveChange?: (active: boolean) => void;
  onDeleteRequest: () => void;
  children: React.ReactNode;
};

/**
 * Cross-platform swipe-left-to-delete row wrapper built with Animated + PanResponder.
 * Reveals a Delete action on left swipe and supports full-swipe confirmation.
 */
export default function SwipeableDeleteRow({
  rowId,
  enabled = true,
  isOpen,
  onOpenChange,
  onSwipeActiveChange,
  onDeleteRequest,
  children,
}: SwipeableDeleteRowProps) {
  const translateX = useRef(new Animated.Value(0)).current;
  const currentOffsetRef = useRef(0);
  const startOffsetRef = useRef(0);

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const callbacksRef = useRef({
    onOpenChange,
    onSwipeActiveChange,
    onDeleteRequest,
  });
  callbacksRef.current = {
    onOpenChange,
    onSwipeActiveChange,
    onDeleteRequest,
  };

  useEffect(() => {
    const id = translateX.addListener(({ value }) => {
      currentOffsetRef.current = value;
    });
    return () => {
      translateX.removeListener(id);
    };
  }, [translateX]);

  const animateTo = useRef((toValue: number) => {
    Animated.spring(translateX, {
      toValue,
      useNativeDriver: USE_NATIVE_DRIVER,
      tension: 80,
      friction: 11,
    }).start();
  }).current;

  useEffect(() => {
    if (!enabled || !isOpen) {
      if (currentOffsetRef.current !== 0) {
        animateTo(0);
      }
    }
  }, [enabled, isOpen, animateTo]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gs) =>
          enabledRef.current &&
          Math.abs(gs.dx) > 10 &&
          Math.abs(gs.dx) > Math.abs(gs.dy) * 1.4,
        onPanResponderGrant: () => {
          translateX.stopAnimation((value) => {
            currentOffsetRef.current = value;
            startOffsetRef.current = value;
          });
          startOffsetRef.current = currentOffsetRef.current;
          callbacksRef.current.onSwipeActiveChange?.(true);
        },
        onPanResponderMove: (_, gs) => {
          const nextX = Math.max(
            -240,
            Math.min(0, startOffsetRef.current + gs.dx),
          );
          translateX.setValue(nextX);
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_, gs) => {
          callbacksRef.current.onSwipeActiveChange?.(false);
          const finalX = Math.max(
            -240,
            Math.min(0, startOffsetRef.current + gs.dx),
          );

          if (
            finalX <= FULL_SWIPE_THRESHOLD ||
            (gs.vx < -0.9 && finalX < -90)
          ) {
            animateTo(0);
            callbacksRef.current.onOpenChange(null);
            callbacksRef.current.onDeleteRequest();
            return;
          }

          if (
            finalX <= OPEN_THRESHOLD ||
            (gs.vx < -0.35 && finalX < -20)
          ) {
            animateTo(-ACTION_WIDTH);
            callbacksRef.current.onOpenChange(rowId);
            return;
          }

          animateTo(0);
          if (isOpenRef.current) {
            callbacksRef.current.onOpenChange(null);
          }
        },
        onPanResponderTerminate: () => {
          callbacksRef.current.onSwipeActiveChange?.(false);
          animateTo(isOpenRef.current ? -ACTION_WIDTH : 0);
        },
      }),
    [rowId, translateX, animateTo],
  );

  const handlePressDelete = () => {
    animateTo(0);
    onOpenChange(null);
    onDeleteRequest();
  };

  return (
    <View style={styles.container}>
      <View
        style={styles.backdrop}
        pointerEvents={isOpen ? "auto" : "none"}
      >
        <TouchableOpacity
          style={styles.deleteActionBtn}
          onPress={handlePressDelete}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Delete workout log"
        >
          <FontAwesome6 name="trash-can" size={16} color={Colors.white} />
          <Text style={styles.deleteActionText}>Delete</Text>
        </TouchableOpacity>
      </View>

      <Animated.View
        style={{ transform: [{ translateX }] }}
        {...panResponder.panHandlers}
      >
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "relative",
    marginBottom: 12,
    borderRadius: Radii.card,
    overflow: "hidden",
  },
  backdrop: {
    position: "absolute",
    top: 1,
    right: 1,
    bottom: 1,
    left: 1,
    backgroundColor: Colors.danger,
    borderRadius: Radii.card - 1,
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "stretch",
  },
  deleteActionBtn: {
    width: ACTION_WIDTH,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  deleteActionText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: "700",
  },
});
