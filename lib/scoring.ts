import { Question, StudentAnswer, Dimension } from "@/types";

/**
 * Struktur hasil penilaian asesmen dengan skor akumulasi tunggal.
 */
interface ScoringResult {
  totalScore: number;
  maxScore: number;
  category: string;
  recommendation: string;
}

/**
 * Menghitung skor akumulasi tunggal dari pilihan skala Likert dan mengelompokkannya
 * ke dalam kategori (Tinggi, Sedang, Rendah).
 *
 * Mengapa menggunakan metode ini:
 * Asesmen seperti 'stress_scale' (Skala Stres Akademik) mengevaluasi kondisi psikologis
 * secara menyeluruh dalam satu nilai gabungan, bukan per dimensi kompetensi terpisah.
 * Untuk asesmen multi-dimensi (seperti RMIB, DISC, Gaya Belajar), gunakan fungsi
 * kalkulasi per dimensi yang bersesuaian di file ini.
 *
 * Ambang batas kategori persentase:
 * - >= 75%: Kategori 'Tinggi'
 * - 50% - 74%: Kategori 'Sedang'
 * - < 50%: Kategori 'Rendah'
 *
 * @param questions Daftar pertanyaan asesmen yang memuat bobot nilai tiap opsi
 * @param answers Rekam jawaban yang dipilih siswa
 * @returns Objek ScoringResult berisi total skor, skor maksimal, label kategori, dan rekomendasi tindak lanjut
 */
export function calculateLikertResult(
  questions: Question[],
  answers: StudentAnswer[]
): ScoringResult {
  // Petakan jawaban berdasarkan question_id agar pencarian nilai opsi berlangsung dalam O(1)
  const answerMap = new Map(answers.map((a) => [a.question_id, a.selected_option.value]));

  let totalScore = 0;
  let maxScore = 0;

  for (const q of questions) {
    // Cari nilai opsi tertinggi pada butir soal untuk menghitung batas atas skor maksimal
    const maxOptionValue = Math.max(...q.options.map((o) => o.value), 0);
    maxScore += maxOptionValue;
    // Ambil nilai opsi yang dipilih siswa; jika belum terjawab default ke 0 agar kalkulasi tidak menghasilkan NaN
    totalScore += answerMap.get(q.id) ?? 0;
  }

  // Hitung persentase ketercapaian skor terhadap batas maksimum teoretis
  const percentage = maxScore > 0 ? (totalScore / maxScore) * 100 : 0;

  let category = "Rendah";
  let recommendation =
    "Disarankan mengikuti sesi konsultasi lanjutan dengan Guru BK untuk pendampingan lebih intensif.";

  if (percentage >= 75) {
    category = "Tinggi";
    recommendation =
      "Pertahankan kondisi positif ini. Kamu bisa mulai mengeksplorasi peluang pengembangan diri lebih lanjut.";
  } else if (percentage >= 50) {
    category = "Sedang";
    recommendation =
      "Beberapa aspek sudah baik, namun ada ruang untuk berkembang. Diskusikan hasil ini dengan Guru BK.";
  }

  return { totalScore, maxScore, category, recommendation };
}

/**
 * Rincian capaian skor per dimensi/aspek asesmen.
 */
interface DimensionScore {
  code: string;
  label: string;
  score: number;
  maxScore: number;
}

/**
 * Hasil kalkulasi asesmen multi-dimensi, mencakup skor tiap dimensi dan rekomendasi dimensi dominan.
 */
interface DimensionResult {
  dimensionScores: DimensionScore[];
  topDimensions: Dimension[];
  recommendation: string;
}

/**
 * Menghitung skor per dimensi untuk asesmen di mana setiap pertanyaan terikat langsung ke satu dimensi.
 *
 * Mengapa menggunakan metode ini:
 * Pada asesmen seperti 'study_plan' (Perencanaan Studi Lanjut) dan 'learning_style' (Gaya Belajar),
 * tiap butir pertanyaan dirancang khusus untuk mengukur indikator dimensi tertentu
 * (kode dimensi tersimpan pada butir soal di `q.scoring_rules.dimension_code`).
 * Dimensi dengan perolehan skor tertinggi ditetapkan sebagai dimensi dominan/rekomendasi.
 *
 * @param questions Daftar pertanyaan yang memuat konfigurasi dimensi pada scoring_rules
 * @param answers Rekam jawaban yang dipilih siswa
 * @param dimensions Daftar dimensi lengkap yang terdaftar untuk asesmen ini
 * @returns Objek DimensionResult berisi rincian skor per dimensi, dimensi dominan, dan teks rekomendasi
 */
export function calculateDimensionResult(
  questions: Question[],
  answers: StudentAnswer[],
  dimensions: Dimension[]
): DimensionResult {
  const answerMap = new Map(answers.map((a) => [a.question_id, a.selected_option.value]));
  const scoreByCode = new Map<string, number>();
  const maxByCode = new Map<string, number>();

  for (const q of questions) {
    // Lewati soal yang tidak memiliki pemetaan dimensi agar tidak mencemari kalkulasi dimensi
    const code = q.scoring_rules?.dimension_code;
    if (!code) continue;

    // Nilai opsi maksimum ditambahkan ke skor maksimal dimensi terkait
    const maxOptionValue = Math.max(...q.options.map((o) => o.value), 0);
    maxByCode.set(code, (maxByCode.get(code) ?? 0) + maxOptionValue);

    // Akumulasikan skor yang diperoleh siswa ke dimensi pertanyaan bersangkutan
    scoreByCode.set(code, (scoreByCode.get(code) ?? 0) + (answerMap.get(q.id) ?? 0));
  }

  // Petakan hasil ke seluruh dimensi yang tersedia, termasuk dimensi yang belum memiliki poin
  const dimensionScores: DimensionScore[] = dimensions.map((d) => ({
    code: d.code,
    label: d.label,
    score: scoreByCode.get(d.code) ?? 0,
    maxScore: maxByCode.get(d.code) ?? 0,
  }));

  // Tentukan dimensi dominan berdasarkan perolehan skor tertinggi (bisa lebih dari satu jika terdapat nilai seri)
  const highestScore = Math.max(...dimensionScores.map((d) => d.score), 0);
  const topCodes = dimensionScores.filter((d) => d.score === highestScore).map((d) => d.code);
  const topDimensions = dimensions.filter((d) => topCodes.includes(d.code));

  // Gabungkan deskripsi dari dimensi dominan sebagai rekomendasi naratif bagi siswa
  const recommendation = topDimensions
    .map((d) => d.description ?? "")
    .filter(Boolean)
    .join("\n\n");

  return { dimensionScores, topDimensions, recommendation };
}

/**
 * Menghitung skor kepribadian DISC berdasarkan frekuensi pemilihan tipe respons perilaku.
 *
 * Mengapa menggunakan metode ini:
 * Pada tes DISC, setiap pertanyaan menyajikan situasi dengan 4 opsi pilihan respon.
 * Masing-masing opsi mewakili salah satu dari dimensi: Dominance (D), Influence (I),
 * Steadiness (S), atau Conscientiousness (C) yang urutannya dipetakan pada
 * `q.scoring_rules.option_dimensions`. Setiap kali opsi dipilih, frekuensi kemunculan
 * dimensi tersebut bertambah +1. Dimensi dengan frekuensi terbanyak menjadi kepribadian dominan siswa.
 *
 * @param questions Butir pertanyaan asesmen DISC beserta pemetaan dimensi tiap opsi
 * @param answers Jawaban yang dipilih siswa
 * @param dimensions Daftar 4 dimensi DISC (D, I, S, C)
 * @returns Objek DimensionResult berisi frekuensi tiap dimensi, tipe kepribadian dominan, dan interpretasinya
 */
export function calculateDiscResult(
  questions: Question[],
  answers: StudentAnswer[],
  dimensions: Dimension[]
): DimensionResult {
  const answerMap = new Map(answers.map((a) => [a.question_id, a.selected_option.value]));
  const scoreByCode = new Map<string, number>();

  for (const q of questions) {
    const selectedValue = answerMap.get(q.id);
    if (selectedValue == null) continue;

    // Cari indeks opsi yang dipilih untuk mencocokkan kode dimensi pada urutan option_dimensions
    const optionIndex = q.options.findIndex((o) => o.value === selectedValue);
    if (optionIndex === -1) continue;

    const code = q.scoring_rules?.option_dimensions?.[optionIndex];
    if (!code) continue;

    // Tambah bobot frekuensi +1 untuk dimensi perilaku yang dipilih
    scoreByCode.set(code, (scoreByCode.get(code) ?? 0) + 1);
  }

  // Skor maksimal teoretis tiap dimensi sama dengan total jumlah pertanyaan yang ada
  const dimensionScores: DimensionScore[] = dimensions.map((d) => ({
    code: d.code,
    label: d.label,
    score: scoreByCode.get(d.code) ?? 0,
    maxScore: questions.length,
  }));

  // Identifikasi kepribadian dominan dari frekuensi skor tertinggi
  const highestScore = Math.max(...dimensionScores.map((d) => d.score), 0);
  const topCodes = dimensionScores.filter((d) => d.score === highestScore).map((d) => d.code);
  const topDimensions = dimensions.filter((d) => topCodes.includes(d.code));

  const recommendation = topDimensions
    .map((d) => d.description ?? "")
    .filter(Boolean)
    .join("\n\n");

  return { dimensionScores, topDimensions, recommendation };
}

/**
 * Menghitung profil minat karir RMIB (Rothwell Miller Interest Blank) berdasarkan perankingan pilihan pekerjaan.
 *
 * Mengapa menggunakan metode ini:
 * RMIB menyajikan kelompok pekerjaan di mana siswa mengurutkan prioritas minat dari ranking 1 (paling disukai)
 * hingga ranking 12 (paling tidak disukai). Jawaban disimpan dalam bentuk objek `{ [dimension_code]: rank }`.
 * Berbeda dari tes pada umumnya, pada tes RMIB nilai skor TERENDAH menunjukkan minat yang PALING KUAT
 * karena ranking 1 berbobot angka paling kecil.
 *
 * @param questions Kelompok daftar pekerjaan RMIB beserta kode dimensi tiap opsi
 * @param answers Jawaban ranking siswa per kelompok soal
 * @param dimensions Daftar dimensi kategori pekerjaan RMIB (misal: Outdoor, Mechanical, Scientific, dsb)
 * @returns Objek DimensionResult berisi total poin ranking per bidang dan bidang karir prioritas utama
 */
export function calculateRmibResult(
  questions: Question[],
  answers: StudentAnswer[],
  dimensions: Dimension[]
): DimensionResult {
  // Objek jawaban RMIB dicasting menjadi Record<string, number> yang memetakan kode dimensi ke nilai rank 1-12
  const answerMap = new Map(
    answers.map((a) => [a.question_id, a.selected_option as unknown as Record<string, number>])
  );
  const scoreByCode = new Map<string, number>();

  for (const q of questions) {
    const ranks = answerMap.get(q.id);
    if (!ranks) continue;

    for (const opt of q.options) {
      const code = opt.dimension_code;
      if (!code) continue;

      const rank = ranks[code];
      if (rank == null) continue;

      // Akumulasikan nilai ranking ke masing-masing bidang pekerjaan
      scoreByCode.set(code, (scoreByCode.get(code) ?? 0) + rank);
    }
  }

  const groupCount = questions.length;
  const dimensionScores: DimensionScore[] = dimensions.map((d) => ({
    code: d.code,
    label: d.label,
    score: scoreByCode.get(d.code) ?? 0,
    // Skor maksimum adalah kondisi saat bidang pekerjaan selalu berada di peringkat terakhir (ranking 12)
    maxScore: groupCount * 12,
  }));

  // Pada RMIB, nilai terendah adalah prioritas utama (ranking 1 = prioritas pertama)
  const answeredScores = dimensionScores.filter((d) => scoreByCode.has(d.code));
  const lowestScore = Math.min(...answeredScores.map((d) => d.score));
  const topCodes = answeredScores
    .filter((d) => d.score === lowestScore)
    .map((d) => d.code);
  const topDimensions = dimensions.filter((d) => topCodes.includes(d.code));

  const recommendation = topDimensions
    .map((d) => d.description ?? "")
    .filter(Boolean)
    .join("\n\n");

  return { dimensionScores, topDimensions, recommendation };
}
