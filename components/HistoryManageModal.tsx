import React from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import { FontAwesome6 } from "@expo/vector-icons";
import { Colors, Radii } from "../constants/theme";

export type ManageHistoryAction = "older_30" | "older_90" | "clear_all";

type HistoryManageModalProps = {
  visible: boolean;
  totalCount: number | null;
  olderThan30Count: number | null;
  olderThan90Count: number | null;
  onClose: () => void;
  onSelectAction: (action: ManageHistoryAction) => void;
};

/**
 * Bottom-sheet modal offering bulk history retention & clear-all actions.
 */
export default function HistoryManageModal({
  visible,
  totalCount,
  olderThan30Count,
  olderThan90Count,
  onClose,
  onSelectAction,
}: HistoryManageModalProps) {
  const options: Array<{
    key: ManageHistoryAction;
    title: string;
    subtitle: string;
    count: number | null;
    destructive?: boolean;
  }> = [
    {
      key: "older_30",
      title: "Delete older than 30 days",
      subtitle: "Keep only the last 30 days of workout logs",
      count: olderThan30Count,
    },
    {
      key: "older_90",
      title: "Delete older than 90 days",
      subtitle: "Keep only the last 90 days of workout logs",
      count: olderThan90Count,
    },
    {
      key: "clear_all",
      title: "Clear all workout history",
      subtitle: "Permanently remove every logged workout",
      count: totalCount,
      destructive: true,
    },
  ];

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.dragHandle} />
          <Text style={styles.title}>Manage History</Text>
          <Text style={styles.subtitle}>
            {totalCount === null
              ? "Choose what to delete"
              : `${totalCount} total ${totalCount === 1 ? "log" : "logs"}`}
          </Text>

          <View style={styles.optionsList}>
            {options.map((opt, idx) => {
              const disabled = opt.count === 0;
              return (
                <TouchableOpacity
                  key={opt.key}
                  style={[
                    styles.optionRow,
                    idx < options.length - 1 && styles.optionRowBorder,
                    disabled && styles.optionRowDisabled,
                  ]}
                  onPress={() => onSelectAction(opt.key)}
                  disabled={disabled}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityState={{ disabled }}
                >
                  <View
                    style={[
                      styles.iconWrap,
                      opt.destructive && styles.iconWrapDestructive,
                    ]}
                  >
                    <FontAwesome6
                      name={opt.destructive ? "trash-can" : "clock-rotate-left"}
                      size={14}
                      color={opt.destructive ? Colors.danger : Colors.cobalt}
                    />
                  </View>

                  <View style={styles.optionTextCol}>
                    <Text
                      style={[
                        styles.optionTitle,
                        opt.destructive && styles.optionTitleDestructive,
                      ]}
                    >
                      {opt.title}
                    </Text>
                    <Text style={styles.optionSubtitle}>{opt.subtitle}</Text>
                  </View>

                  <View
                    style={[
                      styles.countBadge,
                      opt.destructive && styles.countBadgeDestructive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.countText,
                        opt.destructive && styles.countTextDestructive,
                      ]}
                    >
                      {opt.count ?? "–"}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            style={styles.cancelButton}
            onPress={onClose}
            accessibilityRole="button"
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(37,56,91,0.45)",
    justifyContent: "flex-end",
  },
  card: {
    backgroundColor: Colors.surface,
    padding: 20,
    paddingTop: 12,
    borderTopLeftRadius: Radii.card,
    borderTopRightRadius: Radii.card,
  },
  dragHandle: {
    width: 36,
    height: 4,
    backgroundColor: Colors.borderStrong,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: "700",
    color: Colors.navy,
  },
  subtitle: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: "600",
    color: Colors.slate,
    marginBottom: 14,
  },
  optionsList: {
    borderRadius: Radii.tile,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.canvas,
    marginBottom: 16,
    overflow: "hidden",
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    gap: 12,
  },
  optionRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  optionRowDisabled: {
    opacity: 0.45,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.cobaltTint,
    alignItems: "center",
    justifyContent: "center",
  },
  iconWrapDestructive: {
    backgroundColor: Colors.dangerTint,
  },
  optionTextCol: {
    flex: 1,
  },
  optionTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.navy,
  },
  optionTitleDestructive: {
    color: Colors.danger,
  },
  optionSubtitle: {
    fontSize: 12,
    color: Colors.slate,
    marginTop: 2,
  },
  countBadge: {
    backgroundColor: Colors.tintSubtle,
    borderRadius: Radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  countBadgeDestructive: {
    backgroundColor: Colors.dangerTint,
  },
  countText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.navy,
    fontVariant: ["tabular-nums"],
  },
  countTextDestructive: {
    color: Colors.danger,
  },
  cancelButton: {
    height: 46,
    borderRadius: Radii.tile,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.navy,
  },
});
