import { Session, User } from "@supabase/supabase-js";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
} from "react";
import { supabase } from "../lib/supabase";
import {
  ensureUserProfile,
  getUserProfile,
  signOut,
  updateUserProfile,
  UserProfile,
} from "../app/services/authService";
import { readJsonCache, writeJsonCache } from "../app/utils/fileCache";
import { logger } from "../utils/logger";

const getProfileCacheKey = (userId: string) => `profile_${userId}`;

type AuthContextValue = {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  profile: UserProfile | null;
  profileLoading: boolean;
  refreshSession: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  upsertProfile: (updates: UserProfile) => Promise<void>;
  signOutUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const fetchAndSetProfile = useCallback(async (userId: string) => {
    let hadCachedProfile = false;
    try {
      setProfileLoading(true);
      const cached = await readJsonCache<UserProfile>(getProfileCacheKey(userId));
      if (cached) {
        hadCachedProfile = true;
        setProfile((prev) => prev ?? cached);
      }

      const { data, error } = await getUserProfile(userId);
      if (error) {
        logger.error("Failed to load user profile", { error, userId });
        if (!hadCachedProfile) {
          setProfile(null);
        }
        return;
      }
      const nextProfile = data as UserProfile;
      setProfile(nextProfile);
      writeJsonCache(getProfileCacheKey(userId), nextProfile).catch((cacheErr) =>
        logger.warn("Failed to persist profile file cache", { error: cacheErr, userId }),
      );
      logger.info("User profile loaded", { userId });
    } catch (error) {
      logger.error("Exception loading user profile", { error, userId });
      if (!hadCachedProfile) {
        setProfile(null);
      }
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let latestUserId: string | null = null;

    const setup = async () => {
      setIsLoading(true);
      try {
        const {
          data: { session: initialSession },
        } = await supabase.auth.getSession();
        if (!active) return;

        setSession(initialSession);
        setUser(initialSession?.user ?? null);
        if (initialSession?.user) {
          logger.info("Auth session detected", {
            userId: initialSession.user.id,
          });
          await ensureUserProfile(initialSession.user.id);
          if (!active) return;
          await fetchAndSetProfile(initialSession.user.id);
        }
      } catch (error) {
        logger.error("Failed to initialize auth session", { error });
        if (active) {
          setSession(null);
          setUser(null);
          setProfile(null);
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };

    setup();

    // Must stay synchronous: auth-js awaits this callback while holding its auth lock,
    // and any Supabase query needs that same lock. Awaiting one here deadlocks the client.
    const { data: subscription } = supabase.auth.onAuthStateChange(
      (event, currentSession) => {
        if (!active || event === "INITIAL_SESSION") return;

        latestUserId = currentSession?.user?.id ?? null;
        setSession(currentSession);
        setUser(currentSession?.user ?? null);
        if (currentSession?.user) {
          logger.info("Auth session updated", {
            userId: currentSession.user.id,
            event,
          });
          if (event === "TOKEN_REFRESHED") return;
          const userId = currentSession.user.id;
          setTimeout(async () => {
            if (!active || latestUserId !== userId) return;
            try {
              await ensureUserProfile(userId);
              if (!active || latestUserId !== userId) return;
              await fetchAndSetProfile(userId);
            } catch (error) {
              logger.error("Failed to sync profile on auth change", {
                error,
                userId,
              });
            }
          }, 0);
        } else {
          logger.info("Auth session cleared");
          setProfile(null);
        }
      },
    );

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [fetchAndSetProfile]);

  const refreshSession = useCallback(async () => {
    setIsLoading(true);
    try {
      const {
        data: { session: currentSession },
      } = await supabase.auth.getSession();
      const currentUser = currentSession?.user ?? null;
      setUser(currentUser);
      setSession(currentSession);
      logger.info("Session refreshed", { userId: currentUser?.id ?? null });
      if (currentUser?.id) {
        await fetchAndSetProfile(currentUser.id);
      } else {
        setProfile(null);
      }
    } catch (error) {
      logger.error("Failed to refresh session", { error });
    } finally {
      setIsLoading(false);
    }
  }, [fetchAndSetProfile]);

  const refreshProfile = useCallback(async () => {
    if (!user?.id) return;
    await fetchAndSetProfile(user.id);
  }, [fetchAndSetProfile, user?.id]);

  const upsertProfile = useCallback(
    async (updates: UserProfile) => {
      if (!user?.id) {
        throw new Error("You must be signed in to update your profile.");
      }
      try {
        setProfileLoading(true);
        const { error } = await updateUserProfile(user.id, updates);
        if (error) {
          logger.error("Failed to update profile", { error, userId: user.id });
          throw error;
        }
        logger.info("Profile updated", { userId: user.id });
        await fetchAndSetProfile(user.id);
      } catch (error) {
        logger.error("Exception updating profile", { error, userId: user.id });
        throw error;
      } finally {
        setProfileLoading(false);
      }
    },
    [fetchAndSetProfile, user?.id],
  );

  const signOutUser = useCallback(async () => {
    await signOut();
    logger.info("User signed out");
    setUser(null);
    setSession(null);
    setProfile(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      session,
      isLoading,
      profile,
      profileLoading,
      refreshSession,
      refreshProfile,
      upsertProfile,
      signOutUser,
    }),
    [
      user,
      session,
      isLoading,
      profile,
      profileLoading,
      refreshSession,
      refreshProfile,
      upsertProfile,
      signOutUser,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
