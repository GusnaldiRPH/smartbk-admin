"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ClipboardList,
  Clock,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  TINGKAT_LIST,
  deleteAssessment,
  fetchAssessmentsWithTingkat,
  fetchServiceOptions,
  saveAssessment,
  setAssessmentActive,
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
 * Meminta konfirmasi sebelum menghapus asesmen beserta data turunannya.
 * @param item Asesmen yang akan dihapus.
 * @param onClose Menutup dialog tanpa menghapus.
 * @param onDeleted Memuat ulang daftar setelah penghapusan berhasil.
 * @returns Dialog konfirmasi dan status proses penghapusan.
 */
function DeleteModal({
  item,
  onClose,
  onDeleted,
}: {
  item: AssessmentAdmin;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl animate-popIn">
        <div className="w-12 h-12 rounded-full bg-red-50 flex items-center justify-center mb-4">
          <AlertTriangle size={22} className="text-red-600" />
        </div>
        <h2 className="text-lg font-extrabold text-ink tracking-tight">Hapus asesmen ini?</h2>
        <p className="text-sm text-ink font-semibold mt-1">{item.title}</p>
        <p className="text-sm text-muted mt-2 leading-relaxed">
          Semua soal dan <b className="text-ink">seluruh hasil serta jawaban siswa</b> untuk asesmen ini ikut
          terhapus permanen dan tidak bisa dikembalikan. Kalau hanya ingin menyembunyikannya dari siswa, cukup
          matikan tombol Aktif.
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

/** Menyediakan daftar asesmen, status aktif, dan alur tambah/edit/hapus untuk admin. */
export default function ManageAssessmentsPage() {
  const [items, setItems] = useState<AssessmentAdmin[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [modal, setModal] = useState<"new" | AssessmentAdmin | null>(null);
  const [toDelete, setToDelete] = useState<AssessmentAdmin | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  /** Memuat asesmen dan layanan bersamaan agar form modal siap saat dibuka. */
  const load = () => {
    setLoading(true);
    setLoadError(null);
    Promise.all([fetchAssessmentsWithTingkat(), fetchServiceOptions()])
      .then(([a, s]) => {
        setItems(a);
        setServices(s);
      })
      .catch((e: any) => setLoadError(e?.message ?? "Gagal memuat asesmen."))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  /** Mencari nama layanan untuk ditampilkan pada kartu asesmen. */
  const serviceName = (id: string | null) => services.find((s) => s.id === id)?.title;

  /** Mengubah status aktif secara optimistis dan mengembalikan state jika database gagal. */
  const handleToggle = async (a: AssessmentAdmin, value: boolean) => {
    setTogglingId(a.id);
    setItems((prev) => prev.map((x) => (x.id === a.id ? { ...x, is_active: value } : x))); // optimistis
    try {
      await setAssessmentActive(a.id, value);
    } catch (e: any) {
      setItems((prev) => prev.map((x) => (x.id === a.id ? { ...x, is_active: !value } : x)));
      alert(e?.message ?? "Gagal mengubah status asesmen.");
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="p-4 sm:p-8 max-w-5xl">
      <PageHeader
        icon={ClipboardList}
        title="Kelola Asesmen"
        subtitle={
          loading
            ? "Memuat asesmen..."
            : `${items.length} asesmen • atur tingkat kelas, materi, dan tata cara pengisian`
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

      {loading ? (
        <div className="grid sm:grid-cols-2 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-56 rounded-2xl bg-gradient-to-r from-primary-50 via-primary-100 to-primary-50 bg-[length:200%_100%] animate-shimmer"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-primary-100 rounded-2xl">
          <EmptyState icon={ClipboardList} text='Belum ada asesmen. Klik "Tambah Asesmen" untuk membuat.' />
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-4">
          {items.map((a, i) => (
            <div
              key={a.id}
              className={`flex flex-col bg-white border border-primary-100 rounded-2xl p-5 animate-fadeUp transition-opacity ${
                a.is_active ? "" : "opacity-60"
              }`}
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <div className="min-w-0 mb-2">
                <h3 className="font-bold text-ink leading-snug">{a.title}</h3>
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  <span className="bg-primary-50 text-primary-800 text-[11px] font-semibold px-2.5 py-0.5 rounded-full">
                    {typeLabel(a.assessment_type)}
                  </span>
                  {serviceName(a.service_id) && (
                    <span className="bg-surface text-muted text-[11px] font-semibold px-2.5 py-0.5 rounded-full">
                      {serviceName(a.service_id)}
                    </span>
                  )}
                  {a.duration_minutes && (
                    <span className="flex items-center gap-1 bg-surface text-muted text-[11px] font-semibold px-2.5 py-0.5 rounded-full">
                      <Clock size={11} />
                      {a.duration_minutes} menit
                    </span>
                  )}
                </div>
              </div>

              <p className="text-sm text-muted leading-relaxed line-clamp-2 min-h-[2.5rem]">
                {a.description || "Belum ada deskripsi."}
              </p>

              <div className="flex flex-wrap items-center gap-1.5 mt-3 mb-4">
                {a.tingkat.length === 0 ? (
                  <span className="text-xs text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full font-semibold">
                    Belum ada tingkat
                  </span>
                ) : (
                  a.tingkat.map((t) => (
                    <span
                      key={t}
                      className="text-xs font-semibold text-primary-800 bg-primary-50 px-2.5 py-1 rounded-full"
                    >
                      Kelas {ROMAWI[t]}
                    </span>
                  ))
                )}
                <span
                  className={`text-xs px-2.5 py-1 rounded-full font-semibold ${
                    a.materi || a.tata_cara ? "text-primary-700 bg-primary-50" : "text-muted bg-surface"
                  }`}
                >
                  {a.materi || a.tata_cara ? "Materi terisi" : "Materi kosong"}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 mt-auto pt-4 border-t border-primary-50">
                <label className="flex items-center gap-2.5 text-sm text-ink font-medium">
                  <Switch
                    on={a.is_active}
                    disabled={togglingId === a.id}
                    onChange={(v) => handleToggle(a, v)}
                  />
                  {a.is_active ? "Aktif" : "Nonaktif"}
                </label>
                <div className="flex items-center gap-2">
                  {a.assessment_type === "form" && (
                    <Link
                      href={`/admin/assessments/${a.id}/builder`}
                      className="flex items-center gap-1.5 text-sm font-semibold text-white bg-primary-700 hover:bg-primary-800 px-3 py-2 rounded-lg transition-colors"
                    >
                      <FileText size={14} />
                      Susun Form
                    </Link>
                  )}
                  <button
                    onClick={() => setModal(a)}
                    className="flex items-center gap-1.5 text-sm font-semibold text-primary-700 bg-primary-50 hover:bg-primary-100 px-3 py-2 rounded-lg transition-colors"
                  >
                    <Pencil size={14} />
                    Edit
                  </button>
                  <button
                    onClick={() => setToDelete(a)}
                    aria-label={`Hapus ${a.title}`}
                    title="Hapus asesmen"
                    className="flex items-center justify-center text-red-600 bg-red-50 hover:bg-red-100 w-9 h-9 rounded-lg transition-colors"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            </div>
          ))}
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
        <DeleteModal item={toDelete} onClose={() => setToDelete(null)} onDeleted={load} />
      )}
    </div>
  );
}