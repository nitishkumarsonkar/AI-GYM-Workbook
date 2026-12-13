import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Colors, Radii } from "../constants/theme";
import { StatusNotice } from "../hooks/useTodayWorkoutLogging";

export default function StatusNoticeBanner({
  notice,
}: {
  notice: StatusNotice | null;
}) {
  if (!notice) return null;

  const containerStyle =
    notice.tone === "danger"
      ? styles.dangerBg
      : notice.tone === "warning"
        ? styles.warningBg
        : styles.successBg;

  const textStyle =
    notice.tone === "danger"
      ? styles.dangerText
      : notice.tone === "warning"
        ? styles.warningText
        : styles.successText;

  return (
    <View style={[styles.banner, containerStyle]}>
      <Text style={[styles.text, textStyle]}>{notice.message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderRadius: Radii.tile,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
    borderWidth: 1,
  },
  text: {
    fontSize: 13,
    fontWeight: "600",
  },
  successBg: {
    backgroundColor: Colors.successTint,
    borderColor: "rgba(22, 163, 74, 0.25)",
  },
  successText: {
    color: Colors.success,
  },
  warningBg: {
    backgroundColor: Colors.warningTint,
    borderColor: "rgba(217, 119, 6, 0.25)",
  },
  warningText: {
    color: Colors.warning,
  },
  dangerBg: {
    backgroundColor: Colors.dangerTint,
    borderColor: "rgba(220, 38, 38, 0.25)",
  },
  dangerText: {
    color: Colors.danger,
  },
});
