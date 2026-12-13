# Progress Log

Captures recent work items derived from the active context.

| Date (UTC) | Summary |
|------------|---------|
| 2026-02-16 | Established auth-first navigation, Supabase profile enforcement, logger utility, and memory-bank documentation links. |
| 2026-02-16 | Built initial mobile UI scaffold for daily workout logging. Working on Supabase sign-up/sign-in flows, user detail capture, and pre-planned workouts. Future milestone: integrate Gemini to recommend goal-aligned exercises from daily logs. |
| 2026-02-16 | Added Supabase profile fields (age, gender, bio), new profile services/context wiring, and a Profile screen that lets authenticated users view/edit their details. |
| 2026-02-16 | Introduced bottom tab navigation (Home, Planner, Account), simplified the Home cards, and enhanced the Account screen with logout controls. |
| 2026-02-16 | Fixed footer spacing/padding conflicts with the bottom nav, and made the Account screen scrollable so Save/Sign Out remain visible. |
| 2026-02-17 | Added Home “Goal” section and Supabase Edge Function `recommend-exercises` to fetch Gemini-based exercise recommendations per goal. |
| 2026-02-17 | Added `workout_logs` table + deterministic in-app recommendation engine (recovery + goal + variety) and a basic UI to log completed exercises. |
| 2026-12-10 | Unified and synced Quick Access > Today, Planner > Today, and Workout History with shared inline Set/Weight/Reps tables, per-exercise & Log All actions, synced `WorkoutContext` today logging state, `workout_logs.sets_data` migration, and image-free list cards. |
| 2026-12-10 | Added in-app 6-digit email OTP verification (`verifyOtp` with `type: 'email'`), signup confirmation resend (`resend` with `type: 'signup'`) with 60s cooldown, and `email_not_confirmed` sign-in handling in `authService.ts` and `sign-in.tsx`. |

## Links
- ← [activeContext.md](activeContext.md)