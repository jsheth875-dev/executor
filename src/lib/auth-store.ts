import { useSyncExternalStore } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { watchAuth as watchFirebaseAuth, logout as firebaseLogout, type User as FirebaseUser } from "@/lib/firebase";

type AuthSource = "supabase" | "firebase";

type AuthUser = {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown>;
  displayName?: string | null;
  phoneNumber?: string | null;
} | null;

type AuthState = {
  user: AuthUser;
  loading: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  fullName: string | null;
};

const INITIAL_AUTH_STATE: AuthState = {
  user: null,
  loading: true,
  isAdmin: false,
  isStaff: false,
  fullName: null,
};

const SERVER_AUTH_STATE: AuthState = {
  ...INITIAL_AUTH_STATE,
  loading: false,
};

let authState = INITIAL_AUTH_STATE;
let started = false;
let supabaseReady = false;
let firebaseReady = false;
let currentSupabaseSession: Session | null = null;
let currentFirebaseUser: FirebaseUser | null = null;
let preferredSource: AuthSource | null = null;
let supabaseRoleRequest = 0;

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function setAuthState(next: AuthState) {
  if (
    authState.user === next.user &&
    authState.loading === next.loading &&
    authState.isAdmin === next.isAdmin &&
    authState.isStaff === next.isStaff &&
    authState.fullName === next.fullName
  ) {
    return;
  }
  authState = next;
  emit();
}

function updateAuthState(patch: Partial<AuthState>) {
  setAuthState({ ...authState, ...patch });
}

function logAuthWarning(label: string, error: unknown) {
  console.warn(`[Auth] ${label}`, error);
}

function supabaseUserFromSession(session: Session): NonNullable<AuthUser> {
  return {
    id: session.user.id,
    email: session.user.email,
    user_metadata: session.user.user_metadata as Record<string, unknown> | undefined,
  };
}

function firebaseAuthUser(firebaseUser: FirebaseUser): NonNullable<AuthUser> {
  return {
    id: firebaseUser.uid,
    displayName: firebaseUser.displayName ?? null,
    phoneNumber: firebaseUser.phoneNumber ?? null,
  };
}

function chooseSource(): AuthSource | null {
  if (preferredSource === "supabase" && currentSupabaseSession?.user) return "supabase";
  if (preferredSource === "firebase" && currentFirebaseUser) return "firebase";
  if (currentSupabaseSession?.user) return "supabase";
  if (currentFirebaseUser) return "firebase";
  return null;
}

function applyNoAuthenticatedUser() {
  if (!supabaseReady || !firebaseReady) {
    updateAuthState({ loading: true });
    return;
  }

  setAuthState({
    user: null,
    loading: false,
    isAdmin: false,
    isStaff: false,
    fullName: null,
  });
}

function applyFirebaseUser(firebaseUser: FirebaseUser) {
  setAuthState({
    user: firebaseAuthUser(firebaseUser),
    loading: false,
    isAdmin: false,
    isStaff: false,
    fullName: firebaseUser.displayName ?? firebaseUser.phoneNumber ?? null,
  });
}

async function applySupabaseSession(session: Session) {
  const requestId = ++supabaseRoleRequest;
  const sessionUser = supabaseUserFromSession(session);
  const sameLoadedUser = authState.user?.id === session.user.id && !authState.loading;

  setAuthState({
    user: sessionUser,
    loading: sameLoadedUser ? false : true,
    isAdmin: sameLoadedUser ? authState.isAdmin : false,
    isStaff: sameLoadedUser ? authState.isStaff : false,
    fullName: authState.fullName ?? (session.user.user_metadata?.full_name as string | undefined) ?? null,
  });

  try {
    const [{ data: adminRole }, { data: profile }, { data: staffRow }] = await Promise.all([
      supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", session.user.id)
        .eq("role", "admin")
        .maybeSingle(),
      supabase
        .from("profiles")
        .select("full_name")
        .eq("id", session.user.id)
        .maybeSingle(),
      supabase
        .from("staff")
        .select("id, active")
        .eq("user_id", session.user.id)
        .eq("active", true)
        .maybeSingle(),
    ]);

    if (requestId !== supabaseRoleRequest || chooseSource() !== "supabase") return;

    setAuthState({
      user: sessionUser,
      loading: false,
      isAdmin: !!adminRole,
      isStaff: !!staffRow,
      fullName: profile?.full_name ?? (session.user.user_metadata?.full_name as string | undefined) ?? null,
    });
  } catch (error) {
    logAuthWarning("Supabase profile lookup failed; continuing with session only.", error);
    if (requestId !== supabaseRoleRequest || chooseSource() !== "supabase") return;

    setAuthState({
      user: sessionUser,
      loading: false,
      isAdmin: false,
      isStaff: false,
      fullName: (session.user.user_metadata?.full_name as string | undefined) ?? null,
    });
  }
}

function applyCurrentAuth() {
  const source = chooseSource();
  if (source === "firebase" && currentFirebaseUser) {
    supabaseRoleRequest += 1;
    applyFirebaseUser(currentFirebaseUser);
    return;
  }
  if (source === "supabase" && currentSupabaseSession?.user) {
    void applySupabaseSession(currentSupabaseSession);
    return;
  }
  applyNoAuthenticatedUser();
}

function handleSupabaseSession(session: Session | null) {
  supabaseReady = true;
  currentSupabaseSession = session;
  if (session?.user) {
    preferredSource = "supabase";
  } else if (preferredSource === "supabase") {
    preferredSource = null;
  }
  applyCurrentAuth();
}

function handleFirebaseUser(firebaseUser: FirebaseUser | null) {
  firebaseReady = true;
  currentFirebaseUser = firebaseUser;
  if (firebaseUser) {
    preferredSource = "firebase";
  } else if (preferredSource === "firebase") {
    preferredSource = null;
  }
  applyCurrentAuth();
}

function startAuthStore() {
  if (started || typeof window === "undefined") return;
  started = true;

  try {
    const { data: supabaseSub } = supabase.auth.onAuthStateChange((_event, session) => {
      setTimeout(() => handleSupabaseSession(session), 0);
    });
    void supabaseSub;
  } catch (error) {
    logAuthWarning("Supabase auth watcher unavailable.", error);
    supabaseReady = true;
    currentSupabaseSession = null;
    applyCurrentAuth();
  }

  supabase.auth.getSession()
    .then(({ data: { session } }) => handleSupabaseSession(session))
    .catch((error) => {
      logAuthWarning("Initial Supabase session check failed.", error);
      supabaseReady = true;
      currentSupabaseSession = null;
      applyCurrentAuth();
    });

  watchFirebaseAuth((firebaseUser) => {
    setTimeout(() => handleFirebaseUser(firebaseUser), 0);
  }).catch((error) => {
    logAuthWarning("Firebase auth watcher unavailable; phone OTP will still try on submit.", error);
    firebaseReady = true;
    currentFirebaseUser = null;
    applyCurrentAuth();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  startAuthStore();
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return authState;
}

function getServerSnapshot() {
  return SERVER_AUTH_STATE;
}

export function useAuth() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return { ...state, isAuthenticated: !!state.user };
}

export async function signOut() {
  await Promise.allSettled([supabase.auth.signOut(), firebaseLogout()]);
  preferredSource = null;
  currentSupabaseSession = null;
  currentFirebaseUser = null;
  supabaseReady = true;
  firebaseReady = true;
  supabaseRoleRequest += 1;
  applyNoAuthenticatedUser();
}
