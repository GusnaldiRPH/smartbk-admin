import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL as string;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
  // eslint-disable-next-line no-console
  console.warn(
    "Supabase env vars belum diisi. Copy .env.local.example jadi .env.local dan isi URL + anon key project kamu."
  );
}

/**
 * Client Supabase sisi browser yang menggunakan anon key (kunci publik).
 *
 * Berbeda dengan `supabaseAdmin` (service role key) yang bisa bypass RLS,
 * client ini TIDAK bisa melewati Row Level Security — setiap query tunduk
 * pada kebijakan RLS yang sudah dikonfigurasi di Supabase.
 *
 * Gunakan client ini di komponen React client-side ("use client") maupun
 * di hook seperti `useAdminAuth`. Jangan pernah dipakai di API route yang
 * membutuhkan hak akses penuh (gunakan `supabaseAdmin` di sana).
 */
export const supabase = createClient(supabaseUrl, supabaseAnonKey);
