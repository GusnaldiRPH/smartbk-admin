import { supabase } from "@/lib/supabaseClient";

export const TINGKAT_LIST = [10, 11, 12] as const;

/* ================= Asesmen ================= */

export interface AssessmentAdmin {
  id: string;
  title: string;
  description: string | null;
  assessment_type: string;
  is_active: boolean;
  materi: string | null;
  tata_cara: string | null;
  service_id: string | null;
  duration_minutes: number | null;
  tingkat: number[];
}

export interface ServiceOption {
  id: string;
  title: string;
  category: string;
}

/** Mengambil layanan aktif untuk pilihan kategori pada form pengelolaan asesmen. */
export async function fetchServiceOptions(): Promise<ServiceOption[]> {
  const { data, error } = await supabase
    .from("services")
    .select("id, title, category")
    .eq("is_active", true)
    .order("title");
  if (error) throw error;
  return (data ?? []) as ServiceOption[];
}

/** Menggabungkan data asesmen dengan tingkat sasaran agar filter admin memakai satu model. */
export async function fetchAssessmentsWithTingkat(): Promise<AssessmentAdmin[]> {
  const [aRes, tRes] = await Promise.all([
    supabase.from("assessments").select("*"),
    supabase.from("assessment_tingkat").select("assessment_id, tingkat"),
  ]);
  if (aRes.error) throw aRes.error;
  if (tRes.error) throw tRes.error;

  const tingkatMap = new Map<string, number[]>();
  (tRes.data ?? []).forEach((r: any) => {
    const arr = tingkatMap.get(r.assessment_id) ?? [];
    arr.push(r.tingkat);
    tingkatMap.set(r.assessment_id, arr);
  });

  return (aRes.data ?? [])
    .map((a: any) => ({
      id: a.id,
      title: a.title ?? "",
      description: a.description ?? null,
      assessment_type: a.assessment_type ?? "",
      is_active: a.is_active ?? true,
      materi: a.materi ?? null,
      tata_cara: a.tata_cara ?? null,
      service_id: a.service_id ?? null,
      duration_minutes: a.duration_minutes ?? null,
      tingkat: (tingkatMap.get(a.id) ?? []).sort((x, y) => x - y),
    }))
    .sort((a, b) => a.title.localeCompare(b.title, "id"));
}

/** Mengambil kolom identitas minimum untuk memeriksa tipe asesmen pada builder. */
export async function fetchAssessmentBasic(id: string) {
  const { data, error } = await supabase
    .from("assessments")
    .select("id, title, assessment_type")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data as { id: string; title: string; assessment_type: string };
}

/** Mengubah status publikasi asesmen tanpa menulis ulang konfigurasi lainnya. */
export async function setAssessmentActive(id: string, isActive: boolean) {
  const { error } = await supabase.from("assessments").update({ is_active: isActive }).eq("id", id);
  if (error) throw error;
}

export interface SaveAssessmentInput {
  id?: string;
  title: string;
  description: string;
  assessment_type: string;
  is_active: boolean;
  materi: string;
  tata_cara: string;
  service_id: string | null;
  duration_minutes: number | null;
  tingkat: number[];
}

/**
 * Menyimpan konfigurasi asesmen dan menyinkronkan daftar tingkat sasaran.
 * @param input Data asesmen, termasuk ID opsional saat memperbarui.
 * @returns ID asesmen yang dibuat atau diperbarui.
 */
export async function saveAssessment(input: SaveAssessmentInput): Promise<string> {
  const payload = {
    title: input.title.trim(),
    description: input.description.trim() || null,
    is_active: input.is_active,
    materi: input.materi.trim() || null,
    tata_cara: input.tata_cara.trim() || null,
    service_id: input.service_id || null,
    duration_minutes: input.duration_minutes,
  };

  let id = input.id;

  if (id) {
    // tipe sengaja tidak diubah saat edit (menentukan cara hasil dihitung)
    const { error } = await supabase.from("assessments").update(payload).eq("id", id);
    if (error) throw error;
  } else {
    const { data, error } = await supabase
      .from("assessments")
      .insert({ ...payload, assessment_type: input.assessment_type })
      .select("id")
      .single();
    if (error) throw error;
    id = data.id as string;
  }

  // sinkronkan tingkat: hapus yang tidak dipilih, simpan yang dipilih
  if (input.tingkat.length === 0) {
    const { error } = await supabase.from("assessment_tingkat").delete().eq("assessment_id", id);
    if (error) throw error;
  } else {
    const { error: delErr } = await supabase
      .from("assessment_tingkat")
      .delete()
      .eq("assessment_id", id)
      .not("tingkat", "in", `(${input.tingkat.join(",")})`);
    if (delErr) throw delErr;

    const { error: upErr } = await supabase
      .from("assessment_tingkat")
      .upsert(
        input.tingkat.map((t) => ({ assessment_id: id, tingkat: t })),
        { onConflict: "assessment_id,tingkat" }
      );
    if (upErr) throw upErr;
  }

  return id!;
}

/* ================= Pertanyaan Form ================= */

export type FormInputType = "text" | "single" | "multiple";

export interface FormQuestion {
  id: string;
  question_text: string;
  question_order: number;
  input_type: FormInputType;
  required: boolean;
  options: string[];
}

export interface FormQuestionDraft {
  id?: string;
  question_text: string;
  input_type: FormInputType;
  required: boolean;
  options: string[];
}

/** Mengambil pertanyaan form berurutan dan memetakan metadata input dari scoring_rules. */
export async function fetchFormQuestions(assessmentId: string): Promise<FormQuestion[]> {
  const { data, error } = await supabase
    .from("questions")
    .select("id, question_text, question_order, options, scoring_rules")
    .eq("assessment_id", assessmentId)
    .order("question_order", { ascending: true });
  if (error) throw error;

  return (data ?? []).map((r: any) => ({
    id: r.id,
    question_text: r.question_text ?? "",
    question_order: r.question_order ?? 0,
    input_type: (r.scoring_rules?.input_type ?? "single") as FormInputType,
    required: r.scoring_rules?.required ?? true,
    options: Array.isArray(r.options) ? r.options.map((o: any) => String(o.label ?? "")) : [],
  }));
}

/**
 * Menambah atau memperbarui pertanyaan form beserta aturan wajib dan opsi jawabannya.
 * @param assessmentId ID asesmen pemilik pertanyaan.
 * @param draft Isi pertanyaan dan konfigurasi input.
 * @param nextOrder Nomor urut untuk pertanyaan baru.
 */
export async function saveFormQuestion(
  assessmentId: string,
  draft: FormQuestionDraft,
  nextOrder: number
) {
  const payload = {
    question_text: draft.question_text.trim(),
    options:
      draft.input_type === "text"
        ? []
        : draft.options.map((label, i) => ({ label: label.trim(), value: i + 1 })),
    scoring_rules: { input_type: draft.input_type, required: draft.required },
  };

  if (draft.id) {
    const { error } = await supabase.from("questions").update(payload).eq("id", draft.id);
    if (error) throw error;
  } else {
    const { error } = await supabase
      .from("questions")
      .insert({ ...payload, assessment_id: assessmentId, question_order: nextOrder });
    if (error) throw error;
  }
}

/** Menghapus pertanyaan form berdasarkan ID; error database diteruskan ke pemanggil. */
export async function deleteFormQuestion(id: string) {
  const { error } = await supabase.from("questions").delete().eq("id", id);
  if (error) throw error;
}

/** Tukar urutan dua pertanyaan (lewat nilai sementara supaya aman kalau ada unique constraint). */
export async function swapQuestionOrder(
  a: { id: string; order: number },
  b: { id: string; order: number }
) {
  const tmp = Math.max(a.order, b.order) + 1000;
  /** Menulis satu nomor urut dalam proses pertukaran bertahap agar kendala unik tidak bentrok. */
  const step = async (id: string, order: number) => {
    const { error } = await supabase.from("questions").update({ question_order: order }).eq("id", id);
    if (error) throw error;
  };
  await step(a.id, tmp);
  await step(b.id, a.order);
  await step(a.id, b.order);
}

/* ================= Jawaban Form (dilihat guru) ================= */

export interface FormAnswerItem {
  question_id: string;
  question_text: string;
  input_type: FormInputType;
  answer: string[];
}

// Bentuk jawaban di student_answers.selected_option:
//   isian -> { text }, pilihan tunggal -> { label, value }, pilihan ganda -> { labels }
function toAnswerList(sel: any): string[] {
  if (!sel) return [];
  if (Array.isArray(sel.labels)) return sel.labels.map(String).filter(Boolean);
  if (typeof sel.text === "string") return sel.text.trim() ? [sel.text.trim()] : [];
  if (typeof sel.label === "string") return sel.label ? [sel.label] : [];
  return [];
}

/**
 * Menggabungkan definisi pertanyaan dengan jawaban siswa untuk ditampilkan di halaman detail.
 * @param studentId ID pengguna siswa.
 * @param assessmentId ID asesmen form.
 * @returns Pertanyaan berurutan beserta jawaban yang telah dinormalkan menjadi daftar teks.
 */
export async function fetchFormAnswers(
  studentId: string,
  assessmentId: string
): Promise<FormAnswerItem[]> {
  const [qRes, aRes] = await Promise.all([
    supabase
      .from("questions")
      .select("id, question_text, question_order, scoring_rules")
      .eq("assessment_id", assessmentId)
      .order("question_order", { ascending: true }),
    supabase
      .from("student_answers")
      .select("question_id, selected_option")
      .eq("student_id", studentId)
      .eq("assessment_id", assessmentId),
  ]);
  if (qRes.error) throw qRes.error;
  if (aRes.error) throw aRes.error;

  const byQuestion = new Map<string, any>(
    (aRes.data ?? []).map((a: any): [string, any] => [a.question_id, a.selected_option])
  );

  return (qRes.data ?? []).map((q: any) => ({
    question_id: q.id,
    question_text: q.question_text ?? "",
    input_type: (q.scoring_rules?.input_type ?? "single") as FormInputType,
    answer: toAnswerList(byQuestion.get(q.id)),
  }));
}

/* ================= Tingkat siswa (untuk Dashboard & Hasil) ================= */

/** Baca semua baris dengan paginasi 1000 (Supabase membatasi 1000 baris per query). */
async function fetchAllRows<T>(build: () => any): Promise<T[]> {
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

/**
 * Peta user_id siswa (= profiles.id) -> tingkat kelas aktif (10/11/12).
 * Siswa yang belum punya kelas aktif tidak ada di peta ini.
 */
export async function fetchStudentTingkatMap(): Promise<Map<string, number>> {
  const [siswaRows, kelasRows] = await Promise.all([
    fetchAllRows<{ id: string; user_id: string | null }>(() =>
      supabase.from("siswa").select("id, user_id").order("id")
    ),
    fetchAllRows<{ siswa_id: string; tingkat: number }>(() =>
      supabase.from("kelas_siswa_aktif").select("siswa_id, tingkat").order("siswa_id")
    ),
  ]);

  const tingkatBySiswa = new Map<string, number>(
    kelasRows.map((k): [string, number] => [k.siswa_id, k.tingkat])
  );

  const out = new Map<string, number>();
  siswaRows.forEach((s) => {
    const t = tingkatBySiswa.get(s.id);
    if (s.user_id && t != null) out.set(s.user_id, t);
  });
  return out;
}

/** Hapus asesmen beserta soal, hasil, dan jawaban siswa (lewat fungsi database delete_assessment). */
export async function deleteAssessment(id: string) {
  const { error } = await supabase.rpc("delete_assessment", { p_id: id });
  if (error) throw error;
}

/** Jumlah soal per asesmen (id asesmen -> jumlah). Dibaca bertahap karena batas 1000 baris per permintaan. */
export async function fetchSoalCounts(): Promise<Record<string, number>> {
  const PAGE = 1000;
  const counts: Record<string, number> = {};
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("questions")
      .select("id, assessment_id")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    (data ?? []).forEach((r: any) => {
      counts[r.assessment_id] = (counts[r.assessment_id] ?? 0) + 1;
    });
    if (!data || data.length < PAGE) break;
  }
  return counts;
}

/** Menyalakan atau mematikan satu tingkat kelas untuk satu asesmen (satu baris di assessment_tingkat). */
export async function setAssessmentTingkat(assessmentId: string, tingkat: number, on: boolean) {
  if (on) {
    const { error } = await supabase
      .from("assessment_tingkat")
      .upsert({ assessment_id: assessmentId, tingkat }, { onConflict: "assessment_id,tingkat" });
    if (error) throw error;
  } else {
    const { error } = await supabase
      .from("assessment_tingkat")
      .delete()
      .eq("assessment_id", assessmentId)
      .eq("tingkat", tingkat);
    if (error) throw error;
  }
}

/** Jumlah hasil asesmen siswa yang terlihat oleh pengguna ini (dipakai untuk peringatan sebelum menghapus). */
export async function countHasilAsesmen(assessmentId: string): Promise<number> {
  const { count, error } = await supabase
    .from("assessment_results")
    .select("id", { count: "exact", head: true })
    .eq("assessment_id", assessmentId);
  if (error) throw error;
  return count ?? 0;
}