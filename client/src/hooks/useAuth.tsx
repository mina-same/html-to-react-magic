import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { apiFetch } from "@/lib/api";
import type { Association } from "@/lib/db";

export type UserRole = "admin" | "association" | "employee" | null;

export type AuthUser = { id: string; email: string };

interface MeResponse {
  user: AuthUser | null;
  role: UserRole;
  assocName: string;
  assocId: string | null;
  associationStatus: string | null;
  associationProfile: Association | null;
}

interface AuthState extends MeResponse {
  loading: boolean;
}

interface AuthContextValue extends AuthState {
  /** Alias for `user` — truthy exactly when signed in. */
  session: AuthUser | null;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ error: string | null }>;
  updateAssocName: (name: string) => Promise<void>;
  completeOnboarding: (data: {
    assocName: string;
    license: string;
    region: string;
    phone: string;
    email: string;
  }) => Promise<void>;
}

const EMPTY: MeResponse = {
  user: null,
  role: null,
  assocName: "",
  assocId: null,
  associationStatus: null,
  associationProfile: null,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ ...EMPTY, loading: true });

  async function refreshMe() {
    try {
      const me = await apiFetch<MeResponse>("/api/auth/me");
      setState({ ...me, loading: false });
    } catch {
      setState({ ...EMPTY, loading: false });
    }
  }

  useEffect(() => {
    refreshMe();
  }, []);

  async function signIn(email: string, password: string) {
    try {
      const me = await apiFetch<MeResponse>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setState({ ...me, loading: false });
      return { error: null };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "فشل تسجيل الدخول" };
    }
  }

  async function signUp(email: string, password: string) {
    try {
      const me = await apiFetch<MeResponse>("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setState({ ...me, loading: false });
      return { error: null };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "فشل إنشاء الحساب" };
    }
  }

  async function signOut() {
    setState({ ...EMPTY, loading: false });
    await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  }

  async function resetPassword(email: string) {
    try {
      await apiFetch("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      return { error: null };
    } catch (err) {
      return {
        error:
          err instanceof Error
            ? err.message
            : "إعادة تعيين كلمة المرور غير متاحة حالياً. يرجى التواصل مع مدير المنصة.",
      };
    }
  }

  async function updateAssocName(name: string) {
    await apiFetch("/api/auth/assoc-name", { method: "PATCH", body: JSON.stringify({ name }) });
    setState((s) => ({ ...s, assocName: name }));
  }

  async function completeOnboarding(data: {
    assocName: string;
    license: string;
    region: string;
    phone: string;
    email: string;
  }) {
    if (!state.user) return;
    await apiFetch(`/api/associations/${state.user.id}/onboarding`, {
      method: "POST",
      body: JSON.stringify(data),
    });
    await refreshMe();
  }

  return (
    <AuthContext.Provider
      value={{
        ...state,
        session: state.user,
        signIn,
        signUp,
        signOut,
        resetPassword,
        updateAssocName,
        completeOnboarding,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
