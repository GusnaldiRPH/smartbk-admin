"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  ClipboardList,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  TINGKAT_LIST,
  countHasilAsesmen,
  deleteAssessment,
  fetchAssessmentsWithTingkat,
  fetchServiceOptions,
  fetchSoalCounts,
  saveAssessment,
  setAssessmentActive,
  setAssessmentTingkat,
  type AssessmentAdmin,
  type ServiceOption,
} from "@/lib/assessmentAdminService";
import {
  createDimension,
  deleteDimension,
  fetchDimensionsForAssessment,
  updateDimension,
} from "@/lib/assessmentService";
import { EmptyState, PageHeader, controlCls, labelCls } from "@/components/ui";
import { useStaff } from "@/lib/StaffContext";

// Nilai yang tersimpan di database (key) TIDAK diubah, karena aplikasi memakainya
// untuk menghitung hasil. Yang berubah hanya label dan keterangannya untuk guru.
// Label menyebut JENIS cara jawab dan penilaian, bukan nama asesmennya.
const HINT_DIMENSI_YA_TIDAK =
  "Setiap soal dihitung ke satu dimensi. Hasilnya dimensi dengan skor tertinggi beserta rincian skor tiap dimensi. Cocok untuk gaya belajar, minat studi lanjut, dan sejenisnya.";

const TYPE_INFO: Record<string, { label: string; hint: string }> = {
  form: {
    label: "Form / Angket",
    hint: "Pertanyaan disusun sendiri lewat tombol Susun Form (isian, pilihan tunggal, atau pilihan ganda). Tanpa skor atau kategori; jawaban siswa ditampilkan apa adanya.",
  },
  stress_scale: {
    label: "Likert · Skor total",
    hint: "Jawaban berupa skala (misalnya sangat setuju sampai sangat tidak setuju), dijumlah jadi satu skor total lalu dikategorikan Rendah, Sedang, atau Tinggi.",
  },
  learning_style: {
    label: "Dimensi · Ya/Tidak",
    hint: HINT_DIMENSI_YA_TIDAK,
  },
  disc: {
    label: "Dimensi · Pilihan ganda",
    hint: "Setiap pilihan jawaban mewakili satu dimensi (misalnya D, I, S, C). Hasilnya dimensi yang paling dominan beserta rincian skornya.",
  },
  // Cara hitungnya sama dengan learning_style. Dipertahankan hanya agar asesmen lama
  // bertipe ini tetap tampil benar. Tidak ditawarkan lagi saat membuat asesmen baru.
  study_plan: {
    label: "Dimensi · Ya/Tidak",
    hint: HINT_DIMENSI_YA_TIDAK,
  },
  rmib: {
    label: "Ranking · Urutan minat",
    hint: "Siswa mengurutkan pilihan, lalu diperingkat per bidang minat kerja. Peringkat lebih kecil berarti lebih diminati.",
  },
};
// Pilihan saat membuat asesmen baru (study_plan sengaja tidak ada supaya tidak dobel).
const TYPE_ORDER = ["form", "stress_scale", "learning_style", "disc", "rmib"];
/** Mengambil label tampilan tipe asesmen, dengan key sebagai fallback untuk tipe lama. */
const typeLabel = (t: string) => TYPE_INFO[t]?.label ?? t;

// Tipe yang hasilnya dihitung per dimensi, jadi perlu daftar dimensi.
const DIMENSION_TYPES = ["learning_style", "disc", "study_plan"];

const ROMAWI: Record<number, string> = { 10: "X", 11: "XI", 12: "XII" };

type DimRow = { id?: string; code: string; label: string; description: string };

/** Menampilkan sakelar status yang tetap mengikuti state induk agar perubahan tersimpan terpusat. */
function Switch({
  on,
  onChange,
  disabled,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative w-11 h-6 shrink-0 rounded-full transition-colors duration-300 disabled:opacity-50 ${
        on ? "bg-primary-500" : "bg-gray-300"
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform duration-300 ${
          on ? "translate-x-5" : ""
        }`}
      />
    </button>
  );
}

/* ---------- Modal tambah / edit ---------- */

/**
 * Form tambah/edit asesmen beserta sasaran tingkat dan dimensinya.
 * @param initial Data asesmen saat mengedit; null untuk asesmen baru.
 * @param services Daftar layanan yang dapat dipilih.
 * @param onClose Menutup modal setelah proses selesai atau dibatalkan.
 * @param onSaved Memperbarui daftar asesmen setelah penyimpanan berhasil.
 * @returns Formulir modal pengelolaan asesmen.
 */
function AssessmentModal({
  initial,
  services,
  onClose,
  onSaved,
}: {
  initial: AssessmentAdmin | null;
  services: ServiceOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const router = useRouter();
  const isEdit = !!initial;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [type, setType] = useState(initial?.assessment_type ?? "form");
  const [serviceId, setServiceId] = useState(initial?.service_id ?? "");
  const [durasi, setDurasi] = useState(initial?.duration_minutes ? String(initial.duration_minutes) : "");
  const [isActive, setIsActive] = useState(initial?.is_active ?? false);
  const [materi, setMateri] = useState(initial?.materi ?? "");
  const [tataCara, setTataCara] = useState(initial?.tata_cara ?? "");
  const [tingkat, setTingkat] = useState<number[]>(initial?.tingkat ?? [10, 11, 12]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Dimensi (hanya dipakai untuk tipe Dimensi)
  const [dims, setDims] = useState<DimRow[]>([]);
  const [hapusIds, setHapusIds] = useState<string[]>([]);
  const [loadingDims, setLoadingDims] = useState(false);
  // Kalau penyimpanan dimensi gagal setelah asesmen tersimpan, klik simpan lagi
  // tidak boleh membuat asesmen kedua.
  const [savedId, setSavedId] = useState<string | null>(null);

  const isDim = DIMENSION_TYPES.includes(type);

  // Saat edit asesmen lama bertipe study_plan, tipenya tetap harus ada di dropdown
  // supaya tidak tampil kosong (dropdown terkunci saat edit).
  const opsiTipe = TYPE_ORDER.includes(type) ? TYPE_ORDER : [...TYPE_ORDER, type];

  // Muat dimensi yang sudah ada saat edit.
  useEffect(() => {
    if (!initial || !DIMENSION_TYPES.includes(initial.assessment_type)) return;
    setLoadingDims(true);
    fetchDimensionsForAssessment(initial.id)
      .then((rows) =>
        setDims(
          rows.map((d: any) => ({
            id: d.id,
            code: d.code ?? "",
            label: d.label ?? "",
            description: d.description ?? "",
          }))
        )
      )
      .catch((e: any) => setError(e?.message ?? "Gagal memuat dimensi."))
      .finally(() => setLoadingDims(false));
  }, [initial]);

  // Asesmen baru bertipe Dimensi: sediakan dua baris kosong supaya langsung bisa diisi.
  useEffect(() => {
    if (isEdit || !isDim) return;
    setDims((prev) =>
      prev.length > 0
        ? prev
        : [
            { code: "", label: "", description: "" },
            { code: "", label: "", description: "" },
          ]
    );
  }, [isEdit, isDim]);

  /** Mengubah pilihan tingkat tanpa menduplikasi nilai yang sudah dipilih. */
  const toggleTingkat = (t: number) =>
    setTingkat((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));

  /** Memperbarui satu dimensi secara immutable agar state React terdeteksi. */
  const ubahDim = (i: number, patch: Partial<DimRow>) =>
    setDims((prev) => prev.map((d, idx) => (idx === i ? { ...d, ...patch } : d)));

  /** Menambah dimensi kosong untuk diisi pada form. */
  const tambahDim = () => setDims((prev) => [...prev, { code: "", label: "", description: "" }]);

  /** Menghapus dimensi dari form dan mencatat ID lama agar ikut dihapus saat simpan. */
  const hapusDim = (i: number) => {
    const d = dims[i];
    if (d.id) setHapusIds((prev) => [...prev, d.id as string]);
    setDims((prev) => prev.filter((_, idx) => idx !== i));
  };

  /** Memastikan jumlah, kode unik, dan nama dimensi sudah valid sebelum menulis ke database. */
  const validasiDimensi = (): string | null => {
    if (dims.length < 2) return "Tambahkan minimal 2 dimensi.";
    const seen = new Set<string>();
    for (let i = 0; i < dims.length; i++) {
      const code = dims[i].code.trim().toUpperCase();
      if (!code) return `Kode dimensi nomor ${i + 1} wajib diisi.`;
      if (!dims[i].label.trim()) return `Nama dimensi nomor ${i + 1} wajib diisi.`;
      if (seen.has(code)) return `Kode dimensi "${code}" dipakai dua kali. Kode harus unik.`;
      seen.add(code);
    }
    return null;
  };

  /** Menyinkronkan dimensi asesmen, termasuk penghapusan, pembaruan, dan pembuatan baris baru. */
  const simpanDimensi = async (assessmentId: string) => {
    for (const hid of hapusIds) await deleteDimension(hid);
    setHapusIds([]);

    const kerja = [...dims];
    for (let i = 0; i < kerja.length; i++) {
      const d = kerja[i];
      const payload = {
        assessment_id: assessmentId,
        code: d.code.trim().toUpperCase(),
        label: d.label.trim(),
        description: d.description.trim() || null,
        sort_order: i + 1,
      } as any;
      if (d.id) {
        await updateDimension(d.id, payload);
      } else {
        const baru = await createDimension(payload);
        kerja[i] = { ...d, id: (baru as any).id };
        setDims([...kerja]); // simpan id supaya tidak terbuat dobel kalau ada yang gagal
      }
    }
  };

  /** Memvalidasi form lalu menyimpan asesmen dan dimensinya tanpa membuat duplikat saat percobaan ulang. */
  const handleSave = async () => {
    if (!title.trim()) return setError("Judul asesmen wajib diisi.");
    if (tingkat.length === 0) return setError("Pilih minimal satu tingkat kelas.");
    const durasiNum = durasi.trim() ? Number(durasi) : null;
    if (durasiNum !== null && (!Number.isFinite(durasiNum) || durasiNum <= 0)) {
      return setError("Durasi harus berupa angka lebih dari 0.");
    }
    if (isDim) {
      const err = validasiDimensi();
      if (err) return setError(err);
    }
    setSaving(true);
    setError(null);
    try {
      const id = await saveAssessment({
        id: initial?.id ?? savedId ?? undefined,
        title,
        description,
        assessment_type: type,
        is_active: isActive,
        materi,
        tata_cara: tataCara,
        service_id: serviceId || null,
        duration_minutes: durasiNum,
        tingkat,
      });
      setSavedId(id);
      if (isDim) await simpanDimensi(id);
      onSaved();
      onClose();
      // form baru -> langsung ke halaman penyusun pertanyaan
      if (!isEdit && type === "form") router.push(`/admin/assessments/${id}/builder`);
    } catch (e: any) {
      setError(e?.message ?? "Gagal menyimpan asesmen.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 shadow-2xl animate-popIn">
        <div className="flex items-start justify-between mb-5">
          <div>
            <h2 className="text-lg font-extrabold text-ink tracking-tight">
              {isEdit ? "Edit Asesmen" : "Tambah Asesmen"}
            </h2>
            <p className="text-muted text-sm mt-0.5">
              Atur judul, layanan, tingkat kelas, serta materi dan tata cara pengisian.
            </p>
          </div>
          <button onClick={onClose} className="text-muted hover:text-ink transition-colors" aria-label="Tutup">
            <X size={20} />
          </button>
        </div>

        <div className="flex flex-col gap-4">
          <div>
            <label className={labelCls}>Judul Asesmen</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Angket Kebiasaan Belajar"
              className={controlCls}
            />
          </div>

          <div>
            <label className={labelCls}>Deskripsi Singkat</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Satu kalimat tentang asesmen ini"
              className={controlCls}
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Tipe Penilaian</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value)}
                disabled={isEdit}
                className={controlCls}
              >
                {opsiTipe.map((value) => (
                  <option key={value} value={value}>
                    {typeLabel(value)}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted mt-1.5 leading-relaxed">
                {isEdit ? "Tipe tidak bisa diubah setelah dibuat. " : ""}
                {TYPE_INFO[type]?.hint}
                {!isEdit && type !== "form" && !isDim && " Dimensi dan soalnya diatur lewat Kelola Soal."}
                {!isEdit && isDim && " Isi dimensinya di bawah, soalnya diatur lewat Kelola Soal."}
              </p>
            </div>

            <div>
              <label className={labelCls}>Berlaku untuk Tingkat</label>
              <div className="flex gap-2">
                {TINGKAT_LIST.map((t) => {
                  const on = tingkat.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleTingkat(t)}
                      className={`flex-1 py-2.5 rounded-xl text-sm font-semibold border transition-all ${
                        on
                          ? "bg-primary-700 text-white border-primary-700"
                          : "bg-white text-ink border-primary-100 hover:border-primary-300"
                      }`}
                    >
                      Kelas {ROMAWI[t]}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Dimensi: hanya untuk tipe Dimensi */}
          {isDim && (
            <div className="rounded-xl border border-primary-100 p-4">
              <div className="flex items-start justify-between gap-3 mb-1">
                <div>
                  <label className={`${labelCls} !mb-0`}>Dimensi</label>
                  <p className="text-xs text-muted mt-1 leading-relaxed">
                    Kategori hasil yang dinilai. Contoh gaya belajar: Visual, Auditori, Kinestetik. Kode dipakai
                    saat memetakan soal ke dimensi, jadi pilih singkatan pendek dan jangan diubah setelahnya.
                  </p>
                </div>
              </div>

              {loadingDims ? (
                <div className="flex items-center gap-2 text-sm text-muted py-4">
                  <Loader2 size={16} className="animate-spin" /> Memuat dimensi...
                </div>
              ) : (
                <div className="flex flex-col gap-3 mt-3">
                  {dims.map((d, i) => (
                    <div key={d.id ?? `baru-${i}`} className="rounded-xl bg-surface p-3">
                      <div className="flex gap-2">
                        <input
                          value={d.code}
                          onChange={(e) =>
                            ubahDim(i, { code: e.target.value.toUpperCase().replace(/\s+/g, "") })
                          }
                          disabled={!!d.id}
                          maxLength={12}
                          placeholder="Kode"
                          title={d.id ? "Kode dimensi yang sudah tersimpan tidak bisa diubah" : "Contoh: VIS"}
                          className={`${controlCls} !w-28 font-mono text-sm disabled:opacity-60`}
                        />
                        <input
                          value={d.label}
                          onChange={(e) => ubahDim(i, { label: e.target.value })}
                          placeholder="Nama dimensi, contoh: Visual"
                          className={`${controlCls} flex-1`}
                        />
                        <button
                          type="button"
                          onClick={() => hapusDim(i)}
                          aria-label="Hapus dimensi"
                          title="Hapus dimensi"
                          className="shrink-0 flex items-center justify-center text-red-600 bg-red-50 hover:bg-red-100 w-10 rounded-xl transition-colors"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                      <textarea
                        value={d.description}
                        onChange={(e) => ubahDim(i, { description: e.target.value })}
                        rows={2}
                        placeholder="Penjelasan hasil yang dibaca siswa jika dimensi ini paling tinggi (opsional)"
                        className={`${controlCls} resize-y leading-relaxed mt-2`}
                      />
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={tambahDim}
                    className="flex items-center justify-center gap-2 text-sm font-semibold text-primary-700 bg-primary-50 hover:bg-primary-100 py-2.5 rounded-xl transition-colors"
                  >
                    <Plus size={15} />
                    Tambah dimensi
                  </button>

                  {isEdit && (
                    <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2 leading-relaxed">
                      Hati-hati menghapus dimensi yang sudah dipakai soal. Soal yang dipetakan ke dimensi itu tidak
                      akan terhitung di hasil.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Layanan</label>
              <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className={controlCls}>
                <option value="">Tanpa layanan</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted mt-1.5 leading-relaxed">
                Bidang bimbingan (Belajar, Karier, Pribadi, atau Sosial) tempat asesmen ini dikelompokkan di
                aplikasi siswa.
              </p>
            </div>
            <div>
              <label className={labelCls}>Durasi (menit)</label>
              <input
                type="number"
                min={1}
                value={durasi}
                onChange={(e) => setDurasi(e.target.value)}
                placeholder="Contoh: 15"
                className={controlCls}
              />
            </div>
          </div>

          <div>
            <label className={labelCls}>Materi</label>
            <textarea
              value={materi}
              onChange={(e) => setMateri(e.target.value)}
              rows={4}
              placeholder="Penjelasan singkat tentang asesmen ini, tampil di layar pembuka sebelum siswa mulai."
              className={`${controlCls} resize-y leading-relaxed`}
            />
            <p className="text-xs text-muted mt-1.5">Pisahkan paragraf dengan satu baris kosong.</p>
          </div>

          <div>
            <label className={labelCls}>Tata Cara Pengisian</label>
            <textarea
              value={tataCara}
              onChange={(e) => setTataCara(e.target.value)}
              rows={4}
              placeholder={"Satu langkah per baris, contoh:\nBaca setiap pertanyaan dengan teliti.\nJawab sesuai kondisimu yang sebenarnya."}
              className={`${controlCls} resize-y leading-relaxed`}
            />
          </div>

          <div className="flex items-center justify-between rounded-xl bg-surface px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-ink">Asesmen aktif</p>
              <p className="text-xs text-muted">
                Nonaktif = disembunyikan dari siswa. Nyalakan setelah soal selesai disusun.
              </p>
            </div>
            <Switch on={isActive} onChange={setIsActive} />
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="flex gap-3 pt-1">
            <button
              onClick={onClose}
              className="flex-1 bg-white border border-primary-100 hover:bg-surface text-ink text-sm font-semibold py-3 rounded-xl transition-colors"
            >
              Batal
            </button>
            <button
              onClick={handleSave}
              disabled={saving || loadingDims}
              className="flex-1 flex items-center justify-center gap-2 bg-primary-700 hover:bg-primary-800 disabled:opacity-60 text-white text-sm font-semibold py-3 rounded-xl"
            >
              {saving && <Loader2 size={16} className="animate-spin" />}
              {isEdit ? "Simpan Perubahan" : "Buat Asesmen"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- Modal konfirmasi hapus ---------- */

/**
 * Meminta konfirmasi sebelum menghapus asesmen, dengan menyebut data yang ikut terhapus.
 * @param item Asesmen yang akan dihapus.
 * @param soal Jumlah soal asesmen ini.
 * @param isSuperAdmin Guru BK hanya melihat hasil kelasnya, jadi angka hasil dijelaskan berbeda.
 * @param onClose Menutup dialog tanpa menghapus.
 * @param onDeleted Memuat ulang daftar setelah penghapusan berhasil.
 */
function DeleteModal({
  item,
  soal,
  isSuperAdmin,
  onClose,
  onDeleted,
}: {
  item: AssessmentAdmin;
  soal: number;
  isSuperAdmin: boolean;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasil, setHasil] = useState<number | null>(null);

  useEffect(() => {
    countHasilAsesmen(item.id)
      .then(setHasil)
      .catch(() => setHasil(null));
  }, [item.id]);

  /** Menghapus asesmen dan melaporkan kegagalan di dialog agar dapat ditindaklanjuti. */
  const handleDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      await deleteAssessment(item.id);
      onDeleted();
      onClose();
    } catch (e: any) {
      setError(e?.message ?? "Gagal menghapus asesmen.");
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl animate-popIn">
        <div className="w-12 h-12 rounded-full bg-red-50 flex items-center justify-center mb-4">
          <AlertTriangle size={22} className="text-red-600" />
        </div>
        <h2 className="text-lg font-extrabold text-ink tracking-tight">Hapus asesmen ini?</h2>
        <p className="text-sm text-ink font-semibold mt-1">{item.title}</p>
        <p className="text-sm text-muted mt-3">Ikut terhapus permanen dan tidak bisa dikembalikan:</p>
        <ul className="text-sm text-ink mt-2 flex flex-col gap-1 list-disc pl-5">
          <li>
            <b>{soal}</b> soal
          </li>
          <li>
            <b>{hasil === null ? "…" : hasil}</b> hasil dan jawaban siswa
            {!isSuperAdmin && " yang terlihat olehmu, ditambah hasil dari kelas lain yang tidak terlihat"}
          </li>
        </ul>
        <p className="text-sm text-muted mt-3 leading-relaxed">
          Kalau hanya ingin menyembunyikannya dari siswa, cukup matikan tombol Tayang.
        </p>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5 text-sm text-red-700 mt-4">
            {error}
          </div>
        )}

        <div className="flex gap-3 mt-6">
          <button
            onClick={onClose}
            disabled={deleting}
            className="flex-1 bg-white border border-primary-100 hover:bg-surface disabled:opacity-60 text-ink text-sm font-semibold py-3 rounded-xl transition-colors"
          >
            Batal
          </button>
          <button
            onClick={handleDelete}
            disabled={deleting}
            className="flex-1 flex items-center justify-center gap-2 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-semibold py-3 rounded-xl transition-colors"
          >
            {deleting && <Loader2 size={16} className="animate-spin" />}
            Ya, Hapus
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Halaman ---------- */

const GRID = "grid grid-cols-[minmax(0,1fr)_56px_72px_72px_72px_88px] items-center gap-2";
const TANPA_LAYANAN = "Tanpa layanan";

/** Peringatan kecil berwarna kuning di bawah judul asesmen. */
function Warn({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
      <AlertTriangle size={11} />
      {children}
    </span>
  );
}

/** Matriks penugasan: baris = asesmen, kolom = tingkat kelas dan status tayang. */
export default function ManageAssessmentsPage() {
  const { isSuperAdmin } = useStaff();
  const [items, setItems] = useState<AssessmentAdmin[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [soal, setSoal] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [modal, setModal] = useState<"new" | AssessmentAdmin | null>(null);
  const [toDelete, setToDelete] = useState<AssessmentAdmin | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [bidang, setBidang] = useState("semua");
  const [toast, setToast] = useState<{ msg: string; error: boolean } | null>(null);

  const showToast = (msg: string, error = false) => {
    setToast({ msg, error });
    setTimeout(() => setToast(null), 2500);
  };

  /** Memuat asesmen, layanan, dan jumlah soal sekaligus. */
  const load = () => {
    setLoading(true);
    setLoadError(null);
    Promise.all([fetchAssessmentsWithTingkat(), fetchServiceOptions(), fetchSoalCounts()])
      .then(([a, s, c]) => {
        setItems(a);
        setServices(s);
        setSoal(c);
      })
      .catch((e: any) => setLoadError(e?.message ?? "Gagal memuat asesmen."))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const serviceName = (id: string | null) => services.find((s) => s.id === id)?.title ?? TANPA_LAYANAN;
  const soalOf = (id: string) => soal[id] ?? 0;

  const setBusyKey = (key: string, on: boolean) =>
    setBusy((prev) => {
      const n = new Set(prev);
      on ? n.add(key) : n.delete(key);
      return n;
    });

  /** Menyalakan atau mematikan satu tingkat kelas. Tampilan langsung berubah, dikembalikan jika database gagal. */
  const handleTingkat = async (a: AssessmentAdmin, t: number) => {
    const key = `${a.id}:${t}`;
    if (busy.has(key)) return;
    const on = !a.tingkat.includes(t);
    const apply = (v: boolean) =>
      setItems((prev) =>
        prev.map((x) =>
          x.id === a.id
            ? {
                ...x,
                tingkat: (v ? [...x.tingkat.filter((y) => y !== t), t] : x.tingkat.filter((y) => y !== t)).sort(
                  (p, q) => p - q
                ),
              }
            : x
        )
      );
    setBusyKey(key, true);
    apply(on);
    try {
      await setAssessmentTingkat(a.id, t, on);
    } catch (e: any) {
      apply(!on);
      showToast(e?.message ?? "Gagal mengubah tingkat kelas.", true);
    } finally {
      setBusyKey(key, false);
    }
  };

  /** Menayangkan atau menarik asesmen. Asesmen tanpa soal tidak boleh ditayangkan. */
  const handleToggle = async (a: AssessmentAdmin, value: boolean) => {
    if (value && soalOf(a.id) === 0) return showToast("Tambahkan soal dulu sebelum ditayangkan.", true);
    const key = `${a.id}:aktif`;
    setBusyKey(key, true);
    setItems((prev) => prev.map((x) => (x.id === a.id ? { ...x, is_active: value } : x)));
    try {
      await setAssessmentActive(a.id, value);
    } catch (e: any) {
      setItems((prev) => prev.map((x) => (x.id === a.id ? { ...x, is_active: !value } : x)));
      showToast(e?.message ?? "Gagal mengubah status asesmen.", true);
    } finally {
      setBusyKey(key, false);
    }
  };

  /** Daftar bidang (layanan) yang ada, untuk chip filter. */
  const bidangList = useMemo(() => {
    const names = new Set(items.map((a) => serviceName(a.service_id)));
    const urut = services.map((s) => s.title).filter((n) => names.has(n));
    if (names.has(TANPA_LAYANAN)) urut.push(TANPA_LAYANAN);
    return urut;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, services]);

  /** Asesmen yang lolos pencarian dan filter, dikelompokkan per bidang. */
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, AssessmentAdmin[]>();
    for (const a of items) {
      const nama = serviceName(a.service_id);
      if (bidang !== "semua" && nama !== bidang) continue;
      if (q && !a.title.toLowerCase().includes(q)) continue;
      map.set(nama, [...(map.get(nama) ?? []), a]);
    }
    return bidangList.filter((n) => map.has(n)).map((n) => ({ nama: n, list: map.get(n)! }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, query, bidang, bidangList]);

  const selected = items.find((a) => a.id === selectedId) ?? null;
  const tayang = items.filter((a) => a.is_active).length;
  const perhatian = items.filter((a) => soalOf(a.id) === 0 || a.tingkat.length === 0).length;

  return (
    <div className="p-4 sm:p-8 max-w-6xl">
      <PageHeader
        icon={ClipboardList}
        title="Kelola Asesmen"
        subtitle={
          loading
            ? "Memuat asesmen..."
            : `${items.length} asesmen • ${tayang} tayang${perhatian > 0 ? ` • ${perhatian} perlu perhatian` : ""}`
        }
        actions={
          <button
            onClick={() => setModal("new")}
            className="flex items-center gap-2 bg-primary-700 hover:bg-primary-800 text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors"
          >
            <Plus size={16} />
            Tambah Asesmen
          </button>
        }
      />

      {loadError && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700 mb-5">
          {loadError}
        </div>
      )}

      {/* Cari dan filter bidang */}
      {!loading && items.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari asesmen..."
              className="w-60 border border-primary-100 rounded-xl pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-300 bg-white"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {["semua", ...bidangList].map((n) => (
              <button
                key={n}
                onClick={() => setBidang(n)}
                className={`text-xs font-semibold px-3 py-2 rounded-full border transition-colors ${
                  bidang === n
                    ? "bg-primary-700 text-white border-primary-700"
                    : "bg-white text-ink border-primary-100 hover:border-primary-300"
                }`}
              >
                {n === "semua" ? "Semua" : n}
              </button>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex flex-col gap-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-14 rounded-xl bg-gradient-to-r from-primary-50 via-primary-100 to-primary-50 bg-[length:200%_100%] animate-shimmer"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-primary-100 rounded-2xl">
          <EmptyState icon={ClipboardList} text='Belum ada asesmen. Klik "Tambah Asesmen" untuk membuat.' />
        </div>
      ) : groups.length === 0 ? (
        <div className="bg-white border border-primary-100 rounded-2xl p-10 text-center text-sm text-muted">
          Tidak ada asesmen yang cocok.
        </div>
      ) : (
        <div className="bg-white border border-primary-100 rounded-2xl overflow-x-auto">
          <div className="min-w-[720px]">
            {/* Header kolom */}
            <div className={`${GRID} px-4 py-3 text-xs font-semibold text-muted border-b border-primary-50 bg-surface/60`}>
              <span>Asesmen</span>
              <span className="text-center">Soal</span>
              {TINGKAT_LIST.map((t) => (
                <span key={t} className="text-center">
                  Kelas {ROMAWI[t]}
                  <span className="block font-normal">{items.filter((a) => a.tingkat.includes(t)).length} asesmen</span>
                </span>
              ))}
              <span className="text-center">Tayang</span>
            </div>

            {groups.map((g) => (
              <div key={g.nama}>
                <div className="px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-primary-800 bg-primary-50/70">
                  {g.nama} · {g.list.length}
                </div>
                {g.list.map((a) => {
                  const n = soalOf(a.id);
                  const kunciTayang = !a.is_active && n === 0;
                  return (
                    <div
                      key={a.id}
                      className={`${GRID} px-4 py-3 border-b border-primary-50 last:border-b-0 hover:bg-surface/50 transition-colors ${
                        a.is_active ? "" : "bg-gray-50/70"
                      }`}
                    >
                      <button onClick={() => setSelectedId(a.id)} className="text-left min-w-0">
                        <span className={`block text-sm font-semibold truncate ${a.is_active ? "text-ink" : "text-muted"}`}>
                          {a.title}
                        </span>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted mt-0.5">
                          <span>{typeLabel(a.assessment_type)}</span>
                          {a.duration_minutes && <span>· {a.duration_minutes} menit</span>}
                          {n === 0 && <Warn>Belum ada soal</Warn>}
                          {a.tingkat.length === 0 && <Warn>Belum ada tingkat</Warn>}
                        </span>
                      </button>

                      <span className={`text-center text-sm font-semibold ${n === 0 ? "text-amber-700" : "text-ink"}`}>
                        {n}
                      </span>

                      {TINGKAT_LIST.map((t) => {
                        const on = a.tingkat.includes(t);
                        return (
                          <div key={t} className="flex justify-center">
                            <button
                              type="button"
                              onClick={() => handleTingkat(a, t)}
                              disabled={busy.has(`${a.id}:${t}`)}
                              aria-pressed={on}
                              aria-label={`Kelas ${ROMAWI[t]} untuk ${a.title}`}
                              className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-colors disabled:opacity-60 ${
                                on
                                  ? "bg-primary-700 border-primary-700 text-white"
                                  : "bg-white border-primary-100 text-transparent hover:border-primary-300 hover:text-primary-300"
                              }`}
                            >
                              <Check size={16} />
                            </button>
                          </div>
                        );
                      })}

                      <div className="flex justify-center" title={kunciTayang ? "Tambahkan soal dulu" : undefined}>
                        <Switch
                          on={a.is_active}
                          disabled={busy.has(`${a.id}:aktif`) || kunciTayang}
                          onChange={(v) => handleToggle(a, v)}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {!loading && items.length > 0 && (
        <p className="text-xs text-muted mt-3">
          Klik kotak kelas untuk mengatur tingkat yang mendapat asesmen. Klik judul untuk membuka detail.
        </p>
      )}

      {/* Panel detail dari sisi kanan */}
      {selected && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={() => setSelectedId(null)}>
          <aside
            className="w-full max-w-sm h-full bg-white shadow-2xl p-6 overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold text-ink leading-snug">{selected.title}</h2>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <span className="bg-primary-50 text-primary-800 text-[11px] font-semibold px-2.5 py-0.5 rounded-full">
                    {typeLabel(selected.assessment_type)}
                  </span>
                  <span className="bg-surface text-muted text-[11px] font-semibold px-2.5 py-0.5 rounded-full">
                    {serviceName(selected.service_id)}
                  </span>
                  {selected.duration_minutes && (
                    <span className="bg-surface text-muted text-[11px] font-semibold px-2.5 py-0.5 rounded-full">
                      {selected.duration_minutes} menit
                    </span>
                  )}
                </div>
              </div>
              <button onClick={() => setSelectedId(null)} aria-label="Tutup" className="text-muted hover:text-ink">
                <X size={20} />
              </button>
            </div>

            <p className="text-sm text-muted leading-relaxed mt-4">{selected.description || "Belum ada deskripsi."}</p>
            {TYPE_INFO[selected.assessment_type]?.hint && (
              <p className="text-xs text-muted leading-relaxed bg-surface rounded-xl px-3 py-2.5 mt-3">
                {TYPE_INFO[selected.assessment_type].hint}
              </p>
            )}

            <dl className="mt-5 flex flex-col gap-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Jumlah soal</dt>
                <dd className={`font-semibold ${soalOf(selected.id) === 0 ? "text-amber-700" : "text-ink"}`}>
                  {soalOf(selected.id)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Berlaku untuk</dt>
                <dd className="font-semibold text-ink">
                  {selected.tingkat.length ? selected.tingkat.map((t) => ROMAWI[t]).join(", ") : "Belum ada tingkat"}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Materi dan tata cara</dt>
                <dd className="font-semibold text-ink">{selected.materi || selected.tata_cara ? "Terisi" : "Kosong"}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Status</dt>
                <dd className="font-semibold text-ink">{selected.is_active ? "Tayang ke siswa" : "Disembunyikan"}</dd>
              </div>
            </dl>

            <div className="flex flex-col gap-2 mt-6">
              {selected.assessment_type === "form" && (
                <Link
                  href={`/admin/assessments/${selected.id}/builder`}
                  className="flex items-center justify-center gap-2 text-sm font-semibold text-white bg-primary-700 hover:bg-primary-800 py-3 rounded-xl transition-colors"
                >
                  <FileText size={15} />
                  Susun Form
                </Link>
              )}
              <button
                onClick={() => setModal(selected)}
                className="flex items-center justify-center gap-2 text-sm font-semibold text-primary-700 bg-primary-50 hover:bg-primary-100 py-3 rounded-xl transition-colors"
              >
                <Pencil size={15} />
                Edit asesmen
              </button>
            </div>

            <div className="mt-8 rounded-xl border border-red-100 bg-red-50/50 p-4">
              <p className="text-sm font-bold text-red-700">Hapus asesmen</p>
              <p className="text-xs text-muted mt-1">Soal dan hasil siswa ikut terhapus permanen.</p>
              <button
                onClick={() => setToDelete(selected)}
                className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-red-600 bg-white border border-red-200 hover:bg-red-50 px-3 py-2 rounded-lg"
              >
                <Trash2 size={14} />
                Hapus asesmen ini
              </button>
            </div>
          </aside>
        </div>
      )}

      {modal && (
        <AssessmentModal
          initial={modal === "new" ? null : modal}
          services={services}
          onClose={() => setModal(null)}
          onSaved={load}
        />
      )}

      {toDelete && (
        <DeleteModal
          item={toDelete}
          soal={soalOf(toDelete.id)}
          isSuperAdmin={isSuperAdmin}
          onClose={() => setToDelete(null)}
          onDeleted={() => {
            setSelectedId(null);
            load();
            showToast("Asesmen dihapus");
          }}
        />
      )}

      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-[70] flex items-center gap-2 text-white text-sm font-semibold px-4 py-3 rounded-xl shadow-lg ${
            toast.error ? "bg-red-600" : "bg-gray-900"
          }`}
        >
          {toast.error ? <AlertTriangle size={16} /> : <Check size={16} />} {toast.msg}
        </div>
      )}
    </div>
  );
}