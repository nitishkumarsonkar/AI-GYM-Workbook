import { supabase } from '../../lib/supabase';

export const getSessionUser = async () => {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.user ?? null;
};

export const signIn = (email: string, password: string) => {
  return supabase.auth.signInWithPassword({ email, password });
};

export const signUp = (email: string, password: string) => {
  return supabase.auth.signUp({ email, password });
};

export const verifyEmailOtp = (email: string, token: string) => {
  return supabase.auth.verifyOtp({
    email: email.trim(),
    token: token.trim(),
    type: 'email',
  });
};

export const resendSignupConfirmation = (email: string) => {
  return supabase.auth.resend({
    type: 'signup',
    email: email.trim(),
  });
};

export const isEmailNotConfirmedError = (
  error: { code?: string; message?: string } | null | undefined,
): boolean => {
  if (!error) return false;
  if (error.code === 'email_not_confirmed') return true;
  return /email not confirmed/i.test(error.message ?? '');
};

export const signOut = () => supabase.auth.signOut();

export type UserProfile = {
  display_name?: string | null;
  avatar_url?: string | null;
  fitness_level?: 'beginner' | 'intermediate' | 'advanced' | null;
  goals?: string[] | null;
  age?: number | null;
  gender?: 'male' | 'female' | 'non_binary' | 'prefer_not_to_say' | null;
  bio?: string | null;
  note?: string | null;
};

export const ensureUserProfile = (userId: string, profile: UserProfile = {}) => {
  return supabase
    .from('users')
    .upsert({ id: userId, ...profile }, { onConflict: 'id' });
};

export const getUserProfile = async (userId: string) => {
  return supabase
    .from('users')
    .select('*')
    .eq('id', userId)
    .single();
};

export const updateUserProfile = async (userId: string, profile: UserProfile) => {
  return supabase
    .from('users')
    .update({ ...profile, updated_at: new Date().toISOString() })
    .eq('id', userId);
};
