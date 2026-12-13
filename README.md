- ### Logging
  - The shared `logger` helper wraps `console` calls with timestamps and levels.
  - Key integration points:
    - `context/AuthContext.tsx` – records auth session detection, updates, refreshes, and sign-outs.
    - `app/sign-in.tsx` – logs sign-in/sign-up attempts (success, failure, and email confirmation cases).
    - `app/services/workoutService.ts` – logs exercise fetch results, weekly plan retrieval, and CRUD operations on plans.
  - To log elsewhere: import `logger` and call `logger.info | logger.warn | logger.error` with optional metadata objects.
# 💪 AI GYM Workbook

A mobile gym application built with **React Native (Expo)** that provides day-wise exercise routines with step-by-step instructions for each exercise.

## 📱 Screenshots

*Coming soon — run the app on your device to preview!*

---

## ✨ Features

- **Day-wise Workout Plans** — Organized exercise routines for each day of the week.
- **Exercise Library** — Detailed list of exercises with sets and reps.
- **Step-by-Step Instructions** — Tap any exercise to view clear, numbered instructions.
- **Cross-Platform** — Runs on both Android and iOS via Expo.
- **Scalable Backend** — Powered by Supabase (PostgreSQL) for easy content management.

---

## 🛠️ Tech Stack

| Layer       | Technology                          |
|-------------|-------------------------------------|
| Framework   | React Native (Expo)                 |
| Navigation  | Expo Router (file-based routing)    |
| Database    | Supabase (PostgreSQL)               |
| Language    | TypeScript                          |
| Styling     | React Native StyleSheet             |

---

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v18+)
- [Expo CLI](https://docs.expo.dev/get-started/installation/)
- [Expo Go](https://expo.dev/client) app on your phone (for testing on a physical device)

### Installation

```bash
# Clone the repository
git clone https://github.com/nitishkumarsonkar/AI-GYM-Workbook.git
cd AI-GYM-Workbook

# Install dependencies
npm install --legacy-peer-deps

# Start the development server
npx expo start --clear
```

### Running on Device

- **iOS Simulator**: Press `i` in the terminal.
- **Android Emulator**: Press `a` in the terminal.
- **Physical Device**: Scan the QR code with the Expo Go app.

---

## 📦 Building Android APK

To build a standalone `.apk` file locally that you can transfer and install directly on an Android phone:

### Prerequisites

- **Java 17** (JDK 17)
- **Android SDK** (for example `~/Library/Android/sdk` on macOS)
- **`.env`** configured with your `EXPO_PUBLIC_*` keys so they are bundled into the release build
- **`expo.android.package`** set in `app.json` (already configured as `com.nitish.gymbookai`)

### Build Steps

```bash
# 1. Generate the temporary native Android project
npx expo prebuild --platform android

# 2. Build the release APK (set ANDROID_HOME to your Android SDK path)
ANDROID_HOME="$HOME/Library/Android/sdk" ./android/gradlew -p android assembleRelease

# 3. Copy the APK to dist/ and remove the temporary android/ directory
mkdir -p dist
cp android/app/build/outputs/apk/release/app-release.apk dist/gym-app.apk
rm -rf android
```

The built APK will be at `dist/gym-app.apk`.

### Installing on Your Phone

1. Transfer `dist/gym-app.apk` to your Android device (via USB, Google Drive, etc.).
2. Tap the `.apk` file on your phone and allow **Install unknown apps** if prompted.
3. Open **GymBook AI** from your app drawer.

---

## 🚀 Publishing to Google Play Store (EAS Build)

This project is configured with [eas.json](eas.json) for cloud Android App Bundle (`.aab`) builds targeting Google Play (`com.nitish.gymbookai`).

### 1. Prerequisites

- [Google Play Console](https://play.google.com/console) developer account
- [Expo](https://expo.dev) account
- EAS CLI installed and authenticated:

```bash
npm install -g eas-cli
eas login
```

### 2. Pre-Build Checks

Verify TypeScript and Expo dependencies before building:

```bash
npx tsc --noEmit
npx -y expo-doctor
```

> **Note:** Keep `react` and `react-dom` pinned to the exact version expected by `react-native-renderer` (currently `19.1.0`) and keep `package-lock.json` tracked in git so EAS cloud builds resolve deterministic versions.

### 3. Configure EAS Environment Variables

Push only your `EXPO_PUBLIC_*` variables to the EAS `production` environment (never push `GEMINI_API_KEY` to the client build — keep it in Supabase Edge Function secrets):

```bash
grep '^EXPO_PUBLIC_' .env > .env.eas
eas env:push production --path .env.eas --force
rm .env.eas
```

### 4. Build the Production `.aab`

```bash
eas build --platform android --profile production
```

- `eas.json` uses `"appVersionSource": "remote"` and `"autoIncrement": true`, so EAS automatically increments Android `versionCode` on each production build.
- On your first build, allow EAS to generate and manage your Android Keystore.
- Download the generated `.aab` from the build URL printed in the terminal (or from your Expo dashboard).

*(Optional: run `eas build --platform android --profile preview` to generate a testable `.apk`.)*

### 5. Google Play Console Setup & Release

1. **Create the app** in Google Play Console (**GymBook AI**, App, Free/Paid).
2. **Complete App content declarations** (**Policy and programmes → App content**):
   - **Privacy Policy:** Publicly hosted privacy policy URL.
   - **App Access:** Provide demo login credentials so Google reviewers can sign in past `sign-in.tsx`.
   - **Data Safety:** Declare email/auth, user profile fields, and workout logs transmitted over HTTPS to Supabase.
   - **Content Rating & Target Audience:** Complete the IARC questionnaire and age-group selection.
3. **Complete Main Store Listing** (**Grow users → Store presence → Main store listing**):
   - Short description (max 80 chars) & Full description (max 4,000 chars)
   - App icon (`512 × 512 px` PNG), Feature graphic (`1024 × 500 px`), and at least 2 phone screenshots.
4. **Upload & Test:**
   - Upload the `.aab` under **Testing → Internal testing** (or **Closed testing**).
   - In **Testers**, check your email list, click **Save**, and publish the release.
   - *(New personal Play Developer accounts require **12 testers opted-in for 14 consecutive days** in Closed testing before applying for Production.)*
5. **Promote to Production:**
   - Once testing is complete, promote the tested release to **Production** and click **Send changes for review**.

### 6. Debugging Release Crashes

If a Play Store / release build crashes on a physical device, connect via USB or Android **Wireless debugging** (`adb pair` / `adb connect`) and inspect logs:

```bash
~/Library/Android/sdk/platform-tools/adb logcat -d | grep -iE "AndroidRuntime|ReactNativeJS|FATAL EXCEPTION|gymbookai" | tail -n 50
```

---

## 🗄️ Supabase Setup (Optional)

The app ships with **mock data** so you can run it immediately. To connect a real database:

1. Create a project at [supabase.com](https://supabase.com).

2. Apply the database migrations from this repo.

   **Recommended (via Supabase CLI):**
   - Run `supabase/migrations/*.sql` in order
   - Then (optional) run `supabase/seed.sql` for demo data

   **Manual (Dashboard SQL Editor):**
   - Paste each file from `supabase/migrations/*.sql` (in timestamp order)
   - Then (optional) paste `supabase/seed.sql`

   See `docs/DB_CHANGELOG.md` for a readable history of changes.

3. Copy `.env.example` to `.env` and add your keys:

```bash
cp .env.example .env
```

```env
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

---

## 📂 Project Structure

```
gym-app/
├── app/
│   ├── _layout.tsx          # Root layout (Stack Navigator)
│   ├── index.tsx             # Home screen (Day list)
│   ├── day/
│   │   └── [id].tsx          # Exercise list for a day
│   └── exercise/
│       └── [id].tsx          # Exercise detail with steps
├── lib/
│   └── supabase.ts           # Supabase client configuration
├── assets/                   # App icons and splash screen
├── .env.example              # Environment variable template
├── package.json
└── README.md
```

---

## 🤝 Contributing

Contributions are welcome! Feel free to open issues or submit pull requests.

---

## 📄 License

This project is open source and available under the [MIT License](LICENSE).

---

> Built with ❤️ using React Native & Expo
