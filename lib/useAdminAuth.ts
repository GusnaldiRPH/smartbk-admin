"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { Profile } from "@/types";

export type StaffRole = "admin" | "guru_bk";
export type StaffProfile = Omit<Profile, "role"> & { role: StaffRole };

/**
 * Cek sesi login, pastikan role-nya "admin" (Super Admin) atau "guru_bk".
 * Redirect ke /login kalau belum login atau bukan staf.
 */
export function useAdminAuth() {
  const router = useRouter();
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    const check = async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const user = sessionData.session?.user;

      if (!user) {
        if (isMounted) {
          setLoading(false);
          router.replace("/login");
        }
        return;
      }

      const { data: profileData, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .single();

      if (!isMounted) return;

      if (error || !profileData || !["admin", "guru_bk"].includes(profileData.role)) {
        setLoading(false);
        router.replace("/login");
        return;
      }

      setProfile(profileData as StaffProfile);
      setLoading(false);
    };

    check();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        setProfile(null);
        router.replace("/login");
      }
    });

    return () => {
      isMounted = false;
      listener.subscription.unsubscribe();
    };
  }, [router]);

  const logout = async () => {
    await supabase.auth.signOut();
    router.replace("/login");
  };

  return { profile, loading, logout, isSuperAdmin: profile?.role === "admin" };
}