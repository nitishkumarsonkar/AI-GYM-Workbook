import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Colors, Radii, Spacing } from "../constants/theme";

export default function NotFoundScreen() {
  const router = useRouter();

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Page Not Found</Text>
      <Text style={styles.subtitle}>
        The screen you requested does not exist.
      </Text>
      <TouchableOpacity
        style={styles.button}
        onPress={() => router.replace("/")}
        accessibilityRole="button"
      >
        <Text style={styles.buttonText}>Go Home</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: Spacing.heroPad,
    backgroundColor: Colors.canvas,
  },
  title: {
    fontSize: 22,
    fontWeight: "700",
    color: Colors.navy,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 15,
    color: Colors.slate,
    textAlign: "center",
    marginBottom: Spacing.sectionGap,
  },
  button: {
    backgroundColor: Colors.cobalt,
    paddingHorizontal: Spacing.heroPad,
    paddingVertical: 12,
    borderRadius: Radii.tile,
  },
  buttonText: {
    color: Colors.white,
    fontWeight: "600",
    fontSize: 15,
  },
});
