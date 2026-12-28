import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

/** Pastikan pemanggil login dan berperan "admin" (Super Admin). */
async function requireSuperAdmin(req: NextRequest) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await supabaseAdmin.auth.getUser(token);
  if (!data.user) return null;
  const { data: p } = await supabaseAdmin.from("profiles").select("role").eq("id", data.user.id).single();
  return p?.role === "admin" ? data.user : null;
}

/** Buat akun guru BK baru. Body: { full_name, email, password } */
export async function POST(req: NextRequest) {
  if (!(await requireSuperAdmin(req))) {
    return NextResponse.json({ error: "Tidak diizinkan." }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const full_name = String(body.full_name ?? "").trim();
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");

  if (!full_name || !email || password.length < 8) {
    return NextResponse.json({ error: "Nama, email, dan password (min. 8 karakter) wajib diisi." }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name },
  });
  if (error || !data.user) {
    return NextResponse.json({ error: error?.message ?? "Gagal membuat akun." }, { status: 400 });
  }

  // trigger membuat profil dengan role siswa; naikkan ke guru_bk lewat server
  const { error: upErr } = await supabaseAdmin
    .from("profiles")
    .update({ role: "guru_bk", full_name })
    .eq("id", data.user.id);
  if (upErr) {
    await supabaseAdmin.auth.admin.deleteUser(data.user.id); // batalkan supaya tidak jadi akun siswa nyasar
    return NextResponse.json({ error: upErr.message }, { status: 500 });
  }

  return NextResponse.json({ id: data.user.id });
}

/** Hapus akun guru BK. Body: { id } */
export async function DELETE(req: NextRequest) {
  if (!(await requireSuperAdmin(req))) {
    return NextResponse.json({ error: "Tidak diizinkan." }, { status: 403 });
  }
  const { id } = await req.json().catch(() => ({}));
  if (!id) return NextResponse.json({ error: "id wajib diisi." }, { status: 400 });

  const { data: target } = await supabaseAdmin.from("profiles").select("role").eq("id", id).single();
  if (target?.role !== "guru_bk") {
    return NextResponse.json({ error: "Hanya akun guru BK yang bisa dihapus di sini." }, { status: 400 });
  }
  const { error } = await supabaseAdmin.auth.admin.deleteUser(id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}