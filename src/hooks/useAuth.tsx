import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { confirmRedirect, friendlyAuthError } from "@/lib/authEmails";
import { forgetThisDevice } from "@/lib/push";

export type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
  role: string | null;
};

type AuthContextType = {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signUp: (
    email: string,
    password: string,
    fullName: string,
    role: "Sender" | "Traveller",
    extra?: { country: string; termsVersion: string; privacyVersion: string }
  ) => Promise<{ error: string | null; needsConfirmation: boolean }>;
  signIn: (email: string, password: string) => Promise<{ error: string | null; role: string | null }>;
  signOut: () => Promise<void>;
  switchRole: (role: "Sender" | "Traveller") => Promise<{ error: string | null }>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = async (userId: string) => {
    let { data } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
    if (!data) {
      // Self-repair: the login exists but its profile row is missing (for example it was deleted
      // in the dashboard). Rebuild it from what the person chose at sign-up, then load it again.
      const { error } = await (supabase as any).rpc("ensure_my_profile");
      if (!error) ({ data } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle());
    }
    setProfile(data ?? null);
  };

  useEffect(() => {
    // Stay in "loading" until the profile (and so the role) is known. Deciding a page's access
    // before the role has loaded sent people away from the page they opened (reloads, links in emails).
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        try { await loadProfile(session.user.id); } catch { /* the page shows its own error */ }
      }
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
      // Arrived from a password-reset email: always go to the "choose a new password" page.
      let recovering = event === "PASSWORD_RECOVERY";
      try { recovering = recovering || sessionStorage.getItem("eban-recovery") === "1"; } catch { /* ignore */ }
      if (recovering && session && window.location.pathname !== "/reset-password") {
        try { sessionStorage.removeItem("eban-recovery"); } catch { /* ignore */ }
        navigate("/reset-password", { replace: true });
      }
      if (session?.user) {
        loadProfile(session.user.id);
      } else {
        setProfile(null);
      }
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  const signUp: AuthContextType["signUp"] = async (email, password, fullName, role, extra) => {
    // Profile creation (profiles + sender_profiles/traveller_profiles) happens
    // server-side via the on_auth_user_created trigger, reading full_name/role
    // from this metadata. Doing it client-side right after signUp() breaks
    // whenever email confirmation is required, since there's no active session
    // yet and the profiles_insert RLS check (auth.uid() = id) fails.
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          role,
          ...(extra ? { country: extra.country, terms_version: extra.termsVersion, privacy_version: extra.privacyVersion } : {}),
        },
        emailRedirectTo: confirmRedirect(),
      },
    });
    if (error) return { error: friendlyAuthError(error.message), needsConfirmation: false };
    if (!data.user) return { error: "Something went wrong creating your account.", needsConfirmation: false };

    return { error: null, needsConfirmation: !data.session };
  };

  const signIn: AuthContextType["signIn"] = async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: friendlyAuthError(error.message), role: null };

    // Fetch role directly rather than reading it off context state, since the
    // context's profile hasn't necessarily finished loading yet at this point.
    const { data: profileRow } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
    return { error: null, role: profileRow?.role ?? null };
  };

  const signOut = async () => {
    // This device stops getting notifications for this account.
    await forgetThisDevice();
    await supabase.auth.signOut();
  };

  // One account can both send and travel; the role is the side currently being used.
  const switchRole: AuthContextType["switchRole"] = async (role) => {
    const { error } = await (supabase as any).rpc("switch_role", { p_role: role });
    if (error) return { error: error.message };
    if (user) await loadProfile(user.id);
    return { error: null };
  };

  return (
    <AuthContext.Provider value={{ user, session, profile, loading, signUp, signIn, signOut, switchRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
