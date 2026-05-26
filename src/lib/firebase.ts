import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  type Auth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  type ConfirmationResult,
  onAuthStateChanged,
  signOut,
  setPersistence,
  browserLocalPersistence,
  updateProfile as firebaseUpdateProfile,
  type User,
} from "firebase/auth";
import { getFirebaseConfig } from "./firebase-config.functions";

let appPromise: Promise<{ app: FirebaseApp; auth: Auth }> | null = null;

export async function getFirebase() {
  if (typeof window === "undefined") throw new Error("Firebase is client-only");
  if (!appPromise) {
    appPromise = (async () => {
      const cfg = await getFirebaseConfig();
      const clientCfg = {
        apiKey: import.meta.env.VITE_FIREBASE_API_KEY || cfg.apiKey,
        authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || cfg.authDomain,
        projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || cfg.projectId,
        storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || cfg.storageBucket,
        messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || cfg.messagingSenderId,
        appId: import.meta.env.VITE_FIREBASE_APP_ID || cfg.appId,
        measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || cfg.measurementId,
      };
      if (!clientCfg.apiKey) throw new Error("Firebase not configured");
      const app = getApps()[0] ?? initializeApp(clientCfg);
      const auth = getAuth(app);
      await setPersistence(auth, browserLocalPersistence);
      return { app, auth };
    })();
  }
  return appPromise;
}

let recaptcha: RecaptchaVerifier | null = null;

export async function getRecaptcha(containerId = "recaptcha-container") {
  const { auth } = await getFirebase();
  if (recaptcha) return recaptcha;
  recaptcha = new RecaptchaVerifier(auth, containerId, { size: "invisible" });
  await recaptcha.render();
  return recaptcha;
}

export function resetRecaptcha() {
  try {
    recaptcha?.clear();
  } catch {}
  recaptcha = null;
}

export async function sendOtp(phoneE164: string): Promise<ConfirmationResult> {
  const { auth } = await getFirebase();
  const verifier = await getRecaptcha();
  return signInWithPhoneNumber(auth, phoneE164, verifier);
}

export async function confirmOtp(confirmationResult: ConfirmationResult, code: string) {
  return confirmationResult.confirm(code);
}

export async function updateProfile(displayName: string | null) {
  const { auth } = await getFirebase();
  if (!auth.currentUser) throw new Error("No authenticated Firebase user");
  await firebaseUpdateProfile(auth.currentUser, { displayName });
}

export async function watchAuth(cb: (u: User | null) => void) {
  const { auth } = await getFirebase();
  return onAuthStateChanged(auth, cb);
}

export async function logout() {
  const { auth } = await getFirebase();
  await signOut(auth);
}

export type { User, ConfirmationResult };