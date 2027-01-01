const isBeta = process.env.HALO_APP_VARIANT === "beta";
const allowLocalHttp = process.env.HALO_LOCAL_HTTP === "1" || Boolean(process.env.EXPO_PUBLIC_HALO_MAYA_TOKEN);
const seasonalIconEnv = process.env.HALO_SEASONAL_ICON;
const useChristmasIcon = seasonalIconEnv === "christmas";

module.exports = {
  name: "Halo",
  slug: "halo-daybook",
  version: "1.2.0",
  scheme: "halo",
  orientation: "portrait",
  icon: useChristmasIcon ? "./assets/icon-christmas.png" : "./assets/icon.png",
  splash: {
    image: "./assets/splash-icon.png",
    resizeMode: "contain",
    backgroundColor: "#1E1534",
  },
  userInterfaceStyle: "light",
  ios: { supportsTablet: true, bundleIdentifier: "app.halo.daybook" },
  android: {
    package: isBeta ? "app.halo.daybook.beta" : "app.halo.daybook",
    permissions: ["android.permission.VIBRATE"],
    adaptiveIcon: {
      backgroundColor: useChristmasIcon ? "#18152A" : "#1E1534",
      foregroundImage: useChristmasIcon ? "./assets/halo-foreground-christmas.png" : "./assets/halo-foreground.png",
    },
    // The existing Firebase file belongs to the development application ID.
    ...(isBeta ? {} : { googleServicesFile: "./google-services.json" }),
  },
  extra: {
    eas: {
      projectId: '58bde980-2dfc-427e-bafd-e1a140f195c9',
    },
  },
  runtimeVersion: {
    policy: "appVersion",
  },
  updates: {
    url: "https://u.expo.dev/58bde980-2dfc-427e-bafd-e1a140f195c9",
  },
  web: { favicon: "./assets/favicon.png", bundler: "metro" },
  plugins: [
    "@rnmapbox/maps",
    "expo-router",
    "expo-font",
    "expo-web-browser",
    ["expo-location", {
      locationWhenInUsePermission: "Allow Halo to use your location to fill in a place you choose.",
      isAndroidBackgroundLocationEnabled: true,
      isAndroidForegroundServiceEnabled: true,
    }],
    ["expo-notifications", {
      defaultChannel: "journey-updates",
      sounds: [
        "./assets/notifications/halo_journey.wav",
        "./assets/notifications/halo_safe.wav",
        "./assets/notifications/halo_check_in.wav",
        "./assets/notifications/halo_sos.wav",
      ],
    }],
    "expo-secure-store",
    ["expo-local-authentication", { faceIDPermission: "Allow Halo to use biometrics to unlock sensitive safety controls." }],
    ["expo-audio", { microphonePermission: "Allow Halo to record voice messages.", enableBackgroundPlayback: false, enableBackgroundRecording: false }],
    ["expo-image-picker", {
      photosPermission: "Allow Halo to access your photos for profile pictures and chat attachments.",
      cameraPermission: "Allow Halo to take photos for chat.",
    }],
    ["expo-contacts", {
      contactsPermission: "Allow Halo to access your contacts to add emergency contacts.",
    }],
    ["expo-camera", {
      cameraPermission: "Allow Halo to use your camera to scan QR codes and connect with people you trust.",
    }],
    ["expo-media-library", {
      savePhotosPermission: "Allow Halo to save your QR card to your photos.",
      isAccessMediaLocationEnabled: false,
      granularPermissions: ["photo"],
    }],
    ["expo-share-intent", {
      androidIntentFilters: ["text/*"],
      disableIOS: true,
    }],
    ["react-native-android-widget", {
      widgets: [
        {
          name: "HaloQuickWidget",
          label: "Halo",
          description: "Start a saved journey or check your active ETA.",
          minWidth: "180dp",
          minHeight: "80dp",
          targetCellWidth: 3,
          targetCellHeight: 1,
          resizeMode: "horizontal|vertical",
          updatePeriodMillis: 1800000,
        },
      ],
    }],
    ["@sentry/react-native/expo", {
      url: "https://de.sentry.io/",
      organization: process.env.SENTRY_ORG || "prathmesh-mehrotra",
      ...(process.env.SENTRY_PROJECT ? { project: process.env.SENTRY_PROJECT } : {}),
    }],
    ["expo-build-properties", {
      android: {
        usesCleartextTraffic: allowLocalHttp,
        ...(isBeta ? { buildArchs: ["arm64-v8a"] } : {}),
      },
    }],
  ],
};
