import { createServerFn } from "@tanstack/react-start";

const envOr = (key: string) => process.env[key] ?? process.env[`VITE_${key}`] ?? "";

export const getFirebaseConfig = createServerFn({ method: "GET" }).handler(async () => {
  return {
    apiKey: envOr("FIREBASE_API_KEY"),
    authDomain: envOr("FIREBASE_AUTH_DOMAIN"),
    projectId: envOr("FIREBASE_PROJECT_ID"),
    storageBucket: envOr("FIREBASE_STORAGE_BUCKET"),
    messagingSenderId: envOr("FIREBASE_MESSAGING_SENDER_ID"),
    appId: envOr("FIREBASE_APP_ID"),
    measurementId: envOr("FIREBASE_MEASUREMENT_ID"),
  };
});
