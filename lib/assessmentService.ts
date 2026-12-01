import { supabase } from "@/lib/supabaseClient";
import { Assessment, Dimension, Question, Service } from "@/types";

/** Ambil semua layanan (Layanan Dasar / Perencanaan Individual). */
export async function fetchServices(category?: "dasar" | "perencanaan"): Promise<Service[]> {
  let query = supabase.from("services").select("*");
  if (category) query = query.eq("category", category);
  const { data, error } = await query.order("title");
  if (error) throw error;
  return data as Service[];
}

/** Semua asesmen, termasuk join nama layanan — dipakai admin (tanpa filter is_active). */
export async function fetchAllAssessments() {
  const { data, error } = await supabase
    .from("assessments")
    .select("*, services(title, icon_name, category)")
    .order("title");
  if (error) throw error;
  return data;
}

/** Daftar ringkas asesmen untuk dropdown form soal. */
export async function fetchAssessmentsForAdmin() {
  const { data, error } = await supabase
    .from("assessments")
    .select("id, title, assessment_type")
    .order("title");
  if (error) throw error;
  return data as Pick<Assessment, "id" | "title" | "assessment_type">[];
}

/** Mengambil satu asesmen lengkap untuk ditampilkan atau diedit pada panel admin. */
export async function fetchAssessmentById(assessmentId: string) {
  const { data, error } = await supabase
    .from("assessments")
    .select("*")
    .eq("id", assessmentId)
    .single();
  if (error) throw error;
  return data as Assessment;
}

/** Membuat asesmen dan mengembalikan baris hasil agar pemanggil mendapat ID database. */
export async function createAssessment(payload: Omit<Assessment, "id">) {
  const { data, error } = await supabase.from("assessments").insert(payload).select().single();
  if (error) throw error;
  return data as Assessment;
}

/** Memperbarui kolom asesmen yang diberikan dan mengembalikan data setelah perubahan. */
export async function updateAssessment(id: string, payload: Partial<Assessment>) {
  const { data, error } = await supabase
    .from("assessments")
    .update(payload)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data as Assessment;
}

/** Menghapus satu baris asesmen melalui client umum sesuai kebijakan database yang berlaku. */
export async function deleteAssessment(id: string) {
  const { error } = await supabase.from("assessments").delete().eq("id", id);
  if (error) throw error;
}

/** Semua soal, join sampai assessments -> services untuk badge/filter di tabel admin. */
export async function fetchAllQuestions(assessmentId?: string): Promise<Question[]> {
  let query = supabase
    .from("questions")
    .select("*, assessments(id, service_id, title, assessment_type, services(title, category))")
    .order("question_order");
  if (assessmentId) query = query.eq("assessment_id", assessmentId);
  const { data, error } = await query;
  if (error) throw error;
  return data as Question[];
}

/** Mengambil satu butir soal berdasarkan ID untuk mengisi form edit. */
export async function fetchQuestionById(id: string): Promise<Question> {
  const { data, error } = await supabase.from("questions").select("*").eq("id", id).single();
  if (error) throw error;
  return data as Question;
}

/** Membuat butir soal dan mengembalikan baris tersimpan beserta ID-nya. */
export async function createQuestion(payload: Omit<Question, "id">) {
  const { data, error } = await supabase.from("questions").insert(payload).select().single();
  if (error) throw error;
  return data as Question;
}

/** Memperbarui kolom soal yang berubah dan mengembalikan representasi terbaru dari database. */
export async function updateQuestion(id: string, payload: Partial<Question>) {
  const { data, error } = await supabase
    .from("questions")
    .update(payload)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data as Question;
}

/** Menghapus butir soal berdasarkan ID dan meneruskan kegagalan database ke pemanggil. */
export async function deleteQuestion(id: string) {
  const { error } = await supabase.from("questions").delete().eq("id", id);
  if (error) throw error;
}

/** Mengambil dimensi asesmen sesuai urutan tampilan yang dikonfigurasi admin. */
export async function fetchDimensionsForAssessment(assessmentId: string): Promise<Dimension[]> {
  const { data, error } = await supabase
    .from("assessment_dimensions")
    .select("*")
    .eq("assessment_id", assessmentId)
    .order("sort_order", { ascending: true });
  if (error) throw error;
  return data as Dimension[];
}

/** Membuat dimensi asesmen dan mengembalikan baris yang telah memiliki ID database. */
export async function createDimension(payload: Omit<Dimension, "id">) {
  const { data, error } = await supabase
    .from("assessment_dimensions")
    .insert(payload)
    .select()
    .single();
  if (error) throw error;
  return data as Dimension;
}

/** Memperbarui data dimensi yang dipilih tanpa mengubah dimensi asesmen lainnya. */
export async function updateDimension(id: string, payload: Partial<Dimension>) {
  const { data, error } = await supabase
    .from("assessment_dimensions")
    .update(payload)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data as Dimension;
}

/** Menghapus satu dimensi; pemanggil menerima error jika relasi database menolak perubahan. */
export async function deleteDimension(id: string) {
  const { error } = await supabase.from("assessment_dimensions").delete().eq("id", id);
  if (error) throw error;
}

/**
 * Supabase membatasi 1 query maksimal 1000 baris. Helper ini mengambil semua baris
 * dengan membaca per halaman 1000 sampai habis.
 * Urutkan dengan kolom unik (mis. id) supaya halaman tidak saling tumpang tindih.
 */
async function fetchAllRows<T>(
  build: () => any // fungsi yang mengembalikan query Supabase baru (belum di-await)
): Promise<T[]> {
  const PAGE = 1000;
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw error;
    all.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) break;
  }
  return all;
}

/** Semua siswa (role = "siswa"), dengan kelas dari riwayat_kelas (bukan dari profiles.class_name yang bisa basi). */
/** Menggabungkan profil, NIS, dan kelas aktif agar daftar admin tidak bergantung pada cache kelas lama. */
export async function fetchAllStudents() {
  const profiles = await fetchAllRows<{
    id: string; full_name: string; email: string; class_name: string | null; nis: string | null;
  }>(() =>
    supabase
      .from("profiles")
      .select("id, full_name, email, class_name, nis")
      .eq("role", "siswa")
      .order("full_name")
      .order("id")
  );

  const siswaRows = await fetchAllRows<{ id: string; user_id: string; nis: string }>(() =>
    supabase.from("siswa").select("id, user_id, nis").order("id")
  );
  const kelasRows = await fetchAllRows<{ siswa_id: string; kelas_nama: string }>(() =>
    supabase.from("kelas_siswa_aktif").select("siswa_id, kelas_nama").order("siswa_id")
  );

  const kelasBySiswaId = new Map<string, string>(kelasRows.map((k) => [k.siswa_id, k.kelas_nama]));
  const siswaByUserId = new Map<string, { id: string; user_id: string; nis: string }>(
    siswaRows.map((s) => [s.user_id, s])
  );

  return profiles.map((p) => {
    const siswa = siswaByUserId.get(p.id);
    const kelasNama = siswa ? kelasBySiswaId.get(siswa.id) : undefined;
    return { ...p, class_name: kelasNama ?? p.class_name, nis: siswa?.nis ?? p.nis };
  });
}

/** Mengambil profil siswa beserta NIS dan nama kelas aktif jika baris siswa tersedia. */
export async function fetchStudentById(id: string) {
  const { data: profile, error } = await supabase.from("profiles").select("*").eq("id", id).single();
  if (error) throw error;

  const { data: siswa } = await supabase.from("siswa").select("*").eq("user_id", id).maybeSingle();
  if (!siswa) return profile;

  const { data: kelas } = await supabase
    .from("kelas_siswa_aktif")
    .select("kelas_nama")
    .eq("siswa_id", siswa.id)
    .maybeSingle();

  return { ...profile, class_name: kelas?.kelas_nama ?? profile.class_name, nis: siswa.nis, siswa };
}

/** Riwayat hasil asesmen 1 siswa, dengan assessment_type ikut untuk render breakdown per-dimensi. */
export async function fetchResultsForStudent(studentId: string) {
  const { data, error } = await supabase
    .from("assessment_results")
    .select("*, assessments(title, assessment_type)")
    .eq("student_id", studentId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

/**
 * Semua hasil asesmen LINTAS SISWA (bukan cuma 1 siswa), dipakai halaman
 * "Hasil Asesmen". Bisa difilter per asesmen lewat parameter opsional.
 */
export async function fetchAllResults(assessmentId?: string) {
  let query = supabase
    .from("assessment_results")
    .select("*, profiles(full_name, class_name), assessments(id, title, assessment_type)")
    .order("created_at", { ascending: false });
  if (assessmentId) query = query.eq("assessment_id", assessmentId);
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

// ---------------------------------------------------------------------
// Statistik ringkas untuk Dashboard
// ---------------------------------------------------------------------
/** Menghitung total siswa, asesmen, soal, dan hasil untuk kartu statistik dashboard. */
export async function fetchDashboardStats() {
  const [studentsRes, assessmentsRes, questionsRes, resultsRes] = await Promise.all([
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "siswa"),
    supabase.from("assessments").select("id", { count: "exact", head: true }),
    supabase.from("questions").select("id", { count: "exact", head: true }),
    supabase.from("assessment_results").select("id", { count: "exact", head: true }),
  ]);

  if (studentsRes.error) throw studentsRes.error;
  if (assessmentsRes.error) throw assessmentsRes.error;
  if (questionsRes.error) throw questionsRes.error;
  if (resultsRes.error) throw resultsRes.error;

  return {
    totalStudents: studentsRes.count ?? 0,
    totalAssessments: assessmentsRes.count ?? 0,
    totalQuestions: questionsRes.count ?? 0,
    totalResults: resultsRes.count ?? 0,
  };
}

/** Hasil-hasil terbaru (lintas siswa) untuk ditampilkan di dashboard. */
export async function fetchRecentResults(limit = 8) {
  const { data, error } = await supabase
    .from("assessment_results")
    .select("*, profiles(full_name, class_name), assessments(title, assessment_type)")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data;
}

/**
 * Jumlah hasil asesmen yang terkumpul, dikelompokkan per jenis asesmen —
 * dipakai bar chart "Aktivitas Asesmen" di dashboard.
 */
export async function fetchResultCountsByAssessment() {
  const { data, error } = await supabase
    .from("assessment_results")
    .select("assessment_id, assessments(title)");
  if (error) throw error;

  const counts = new Map<string, { title: string; count: number }>();
  (data as any[]).forEach((r) => {
    const key = r.assessment_id as string;
    const title = r.assessments?.title ?? "Lainnya";
    if (!counts.has(key)) counts.set(key, { title, count: 0 });
    counts.get(key)!.count += 1;
  });

  return Array.from(counts.values()).sort((a, b) => b.count - a.count);
}
// ---------------------------------------------------------------------
// Naik kelas
// ---------------------------------------------------------------------

export type TahunAjaran = { id: string; nama: string; is_active: boolean };

/** Mengambil daftar tahun ajaran dengan yang terbaru terlebih dahulu untuk alur kenaikan kelas. */
export async function fetchTahunAjaranList(): Promise<TahunAjaran[]> {
  const { data, error } = await supabase.from("tahun_ajaran").select("*").order("nama", { ascending: false });
  if (error) throw error;
  return data as TahunAjaran[];
}

/** Membuat tahun ajaran baru dalam keadaan nonaktif agar dapat ditinjau sebelum diaktifkan. */
export async function createTahunAjaran(nama: string): Promise<TahunAjaran> {
  const { data, error } = await supabase
    .from("tahun_ajaran").insert({ nama, is_active: false }).select().single();
  if (error) throw error;
  return data as TahunAjaran;
}

/** Meminta fungsi database mengaktifkan satu tahun ajaran secara atomik. */
export async function activateTahunAjaran(id: string) {
  const { error } = await supabase.rpc("aktifkan_tahun_ajaran", { p_id: id });
  if (error) throw error;
}

export type RosterItem = {
  siswa_id: string;
  user_id: string;
  nis: string;
  nama: string;
  riwayat_kelas_id: string;
  tingkat: number;
  kelas_nama: string;
};

/** Semua siswa yang aktif di tahun ajaran yang sedang aktif, siap dipindahkan. */
export async function fetchRosterAktif(): Promise<RosterItem[]> {
  const data = await fetchAllRows<any>(() =>
    supabase
      .from("kelas_siswa_aktif")
      .select("siswa_id, riwayat_kelas_id, tingkat, kelas_nama, siswa:siswa_id(nis, nama, user_id)")
      .order("riwayat_kelas_id")
  );
  return data.map((r) => ({
    siswa_id: r.siswa_id,
    riwayat_kelas_id: r.riwayat_kelas_id,
    tingkat: r.tingkat,
    kelas_nama: r.kelas_nama,
    user_id: r.siswa.user_id,
    nis: r.siswa.nis,
    nama: r.siswa.nama,
  }));
}

/** Pindahkan 1 siswa ke kelas baru di tahun ajaran baru (naik kelas / tinggal kelas). */
export async function promoteStudent(params: {
  siswaId: string;
  userId: string;
  oldRiwayatId: string;
  newTahunAjaranId: string;
  newKelasId: string;
  newKelasNama: string;
  hasil: "naik" | "tinggal_kelas";
}) {
  const { error: e1 } = await supabase
    .from("riwayat_kelas").update({ hasil: params.hasil, tanggal_selesai: new Date().toISOString().slice(0, 10) })
    .eq("id", params.oldRiwayatId);
  if (e1) throw e1;

  const { error: e2 } = await supabase
    .from("riwayat_kelas")
    .upsert(
      { siswa_id: params.siswaId, kelas_id: params.newKelasId, tahun_ajaran_id: params.newTahunAjaranId },
      { onConflict: "siswa_id,tahun_ajaran_id" }
    );
  if (e2) throw e2;

  await supabase.from("profiles").update({ class_name: params.newKelasNama }).eq("id", params.userId);
}

/** Tandai siswa lulus (dipakai untuk kelas 12 yang tidak ada di file kenaikan kelas). */
export async function markSiswaLulus(siswaId: string, oldRiwayatId: string) {
  const { error: e1 } = await supabase
    .from("riwayat_kelas").update({ hasil: "lulus", tanggal_selesai: new Date().toISOString().slice(0, 10) })
    .eq("id", oldRiwayatId);
  if (e1) throw e1;

  const { error: e2 } = await supabase.from("siswa").update({ status: "lulus" }).eq("id", siswaId);
  if (e2) throw e2;
}