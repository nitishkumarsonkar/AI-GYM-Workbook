import React from "react";
import { Stack, useRouter, useSegments } from "expo-router";
import { ActivityIndicator, View, StyleSheet } from "react-native";
import { WorkoutProvider } from "../context/WorkoutContext";
import { AuthProvider, useAuth } from "../context/AuthContext";
import { HomeDataProvider } from "../context/HomeDataContext";
import BottomNav from "../components/BottomNav";
import { Colors } from "../constants/theme";

const RootNavigator = () => {
  const router = useRouter();
  const segments = useSegments();
  const { user, isLoading } = useAuth();

  React.useEffect(() => {
    if (isLoading) return;
    const inAuthFlow = segments[0] === "sign-in";

    if (!user && !inAuthFlow) {
      router.replace("/sign-in");
    } else if (user && inAuthFlow) {
      router.replace("/");
    }
  }, [isLoading, user, segments, router]);

  if (isLoading) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: Colors.canvas }}>
        <ActivityIndicator size="large" color={Colors.cobalt} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: Colors.canvas }}>
      <Stack
        screenOptions={{
          headerStyle: {
            backgroundColor: Colors.canvas,
          },
          headerShadowVisible: false,
          headerTintColor: Colors.cobalt,
          headerTitleStyle: {
            fontWeight: "700",
            color: Colors.navy,
          },
          contentStyle: {
            backgroundColor: Colors.canvas,
          },
        }}
      >
        <Stack.Screen
          name="index"
          options={{
            title: "AI GYM Workbook",
            headerBackVisible: false,
            headerLeft: () => null,
          }}
        />
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="profile" options={{ title: "Account" }} />
      </Stack>
      {user ? (
        <View style={styles.bottomNavWrapper} pointerEvents="box-none">
          <BottomNav />
        </View>
      ) : null}
    </View>
  );
};

export default function Layout() {
  return (
    <AuthProvider>
      <WorkoutProvider>
        <HomeDataProvider>
          <RootNavigator />
        </HomeDataProvider>
      </WorkoutProvider>
    </AuthProvider>
  );
}

const styles = StyleSheet.create({
  bottomNavWrapper: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
});
