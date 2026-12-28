"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Loader2, Plus, Trash2, X } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";

type Akses = {
  id: string;
  guru_id: string;
  angkatan: number | null;
  kelas_id: string | null;
  kelas: { nama: string; tingkat: number; tahun_ajaran: { nama: string; is_active: boolean } | null } | null;
};
type Guru = { id: string; full_name: string; email: string };
type KelasAktif = { id: string; nama: string; tingkat: number };
type SiswaRow = { id: string; angkatan: number | null; status: string };
type KelasSiswaRow = { siswa_id: string; kelas_id: string };

const ROMAWI: Record<number, string> = { 10: "X", 11: "XI", 12: "XII" };

async function authHeader() {
  const { data } = await supabase.auth.getSession();
  return { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` };
}

/** Mengambil semua baris bertahap, karena Supabase membatasi 1000 baris per permintaan. */
async function fetchAllRows<T>(build: () => any): Promise<T[]> {
  const PAGE = 1000;
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

const sameSet = <T,>(a: Set<T>, b: Set<T>) => a.size === b.size && [...a].every((x) => b.has(x));

export default function KelolaGuruPage() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [gurus, setGurus] = useState<Guru[]>([]);
  const [akses, setAkses] = useState<Akses[]>([]);
  const [kelasAktif, setKelasAktif] = useState<KelasAktif[]>([]);
  const [siswa, setSiswa] = useState<SiswaRow[]>([]);
  const [kelasSiswa, setKelasSiswa] = useState<KelasSiswaRow[]>([]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dAngkatan, setDAngkatan] = useState<Set<number>>(new Set());
  const [dKelas, setDKelas] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2500);
  };

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [g, a, k, s, ks] = await Promise.all([
        supabase.from("profiles").select("id, full_name, email").eq("role", "guru_bk").order("full_name"),
        supabase
          .from("guru_akses")
          .select("id, guru_id, angkatan, kelas_id, kelas:kelas_id(nama, tingkat, tahun_ajaran:tahun_ajaran_id(nama, is_active))"),
        supabase
          .from("kelas")
          .select("id, nama, tingkat, tahun_ajaran!inner(is_active)")
          .eq("tahun_ajaran.is_active", true)
          .order("tingkat")
          .order("nama"),
        fetchAllRows<SiswaRow>(() => supabase.from("siswa").select("id, angkatan, status").order("id")),
        fetchAllRows<KelasSiswaRow>(() =>
          supabase.from("kelas_siswa_aktif").select("riwayat_kelas_id, siswa_id, kelas_id").order("riwayat_kelas_id")
        ),
      ]);
      if (g.error) throw g.error;
      if (a.error) throw a.error;
      if (k.error) throw k.error;

      const guruList = (g.data ?? []) as Guru[];
      setGurus(guruList);
      setAkses((a.data ?? []) as unknown as Akses[]);
      setKelasAktif((k.data ?? []) as unknown as KelasAktif[]);
      setSiswa(s);
      setKelasSiswa(ks);
      setSelectedId((prev) => (prev && guruList.some((x) => x.id === prev) ? prev : guruList[0]?.id ?? null));
    } catch (e: any) {
      setLoadError(e?.message ?? "Gagal memuat data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  /** Peta siswa aktif per angkatan dan per kelas, dipakai untuk semua hitungan jumlah siswa. */
  const stat = useMemo(() => {
    const aktif = siswa.filter((x) => x.status === "aktif");
    const aktifIds = new Set(aktif.map((x) => x.id));

    const byAngkatan = new Map<number, string[]>();
    for (const x of aktif) {
      if (x.angkatan == null) continue;
      const arr = byAngkatan.get(x.angkatan) ?? [];
      arr.push(x.id);
      byAngkatan.set(x.angkatan, arr);
    }
    const byKelas = new Map<string, string[]>();
    for (const r of kelasSiswa) {
      if (!aktifIds.has(r.siswa_id)) continue;
      const arr = byKelas.get(r.kelas_id) ?? [];
      arr.push(r.siswa_id);
      byKelas.set(r.kelas_id, arr);
    }

    const semuaAngkatan = [...new Set(siswa.map((x) => x.angkatan).filter((v): v is number => v != null))].sort(
      (x, y) => y - x
    );

    /** Jumlah siswa aktif unik dari gabungan angkatan dan kelas (tidak dihitung dobel). */
    const hitung = (angkatanSet: Set<number>, kelasSet: Set<string>) => {
      const ids = new Set<string>();
      angkatanSet.forEach((a) => byAngkatan.get(a)?.forEach((id) => ids.add(id)));
      kelasSet.forEach((k) => byKelas.get(k)?.forEach((id) => ids.add(id)));
      return ids.size;
    };

    return { byAngkatan, byKelas, semuaAngkatan, hitung };
  }, [siswa, kelasSiswa]);

  /** Ringkasan tiap guru dari akses yang sudah tersimpan: jumlah siswa dan apakah masih ada akses yang aktif. */
  const ringkasan = useMemo(() => {
    const m = new Map<string, { count: number; jumlahAkses: number; adaAktif: boolean }>();
    for (const g of gurus) {
      const mine = akses.filter((x) => x.guru_id === g.id);
      const a = new Set(mine.filter((x) => x.angkatan != null).map((x) => x.angkatan as number));
      const k = new Set(mine.filter((x) => x.kelas_id).map((x) => x.kelas_id as string));
      const adaAktif = mine.some((x) =>
        x.angkatan != null ? (stat.byAngkatan.get(x.angkatan)?.length ?? 0) > 0 : !!x.kelas?.tahun_ajaran?.is_active
      );
      m.set(g.id, { count: stat.hitung(a, k), jumlahAkses: mine.length, adaAktif });
    }
    return m;
  }, [gurus, akses, stat]);

  /** Guru yang sudah punya akses di atas, yang belum di bawah. */
  const gurusUrut = useMemo(
    () =>
      [...gurus].sort((x, y) => {
        const ax = (ringkasan.get(x.id)?.jumlahAkses ?? 0) > 0 ? 0 : 1;
        const ay = (ringkasan.get(y.id)?.jumlahAkses ?? 0) > 0 ? 0 : 1;
        return ax - ay || x.full_name.localeCompare(y.full_name);
      }),
    [gurus, ringkasan]
  );

  const selected = gurus.find((g) => g.id === selectedId) ?? null;
  const selectedAkses = useMemo(() => akses.filter((x) => x.guru_id === selectedId), [akses, selectedId]);

  // Isi ulang pilihan (draft) setiap pindah guru atau setelah data dimuat ulang.
  useEffect(() => {
    setDAngkatan(new Set(selectedAkses.filter((x) => x.angkatan != null).map((x) => x.angkatan as number)));
    setDKelas(new Set(selectedAkses.filter((x) => x.kelas_id).map((x) => x.kelas_id as string)));
    setConfirmDel(false);
    setErr("");
  }, [selectedAkses]);

  const savedAngkatan = useMemo(
    () => new Set(selectedAkses.filter((x) => x.angkatan != null).map((x) => x.angkatan as number)),
    [selectedAkses]
  );
  const savedKelas = useMemo(
    () => new Set(selectedAkses.filter((x) => x.kelas_id).map((x) => x.kelas_id as string)),
    [selectedAkses]
  );
  const dirty = !sameSet(dAngkatan, savedAngkatan) || !sameSet(dKelas, savedKelas);

  const toggle = <T,>(set: Set<T>, v: T, fn: (s: Set<T>) => void) => {
    const n = new Set(set);
    n.has(v) ? n.delete(v) : n.add(v);
    fn(n);
  };

  const simpan = async () => {
    if (!selected) return;
    setSaving(true);
    setErr("");
    const del = await supabase.from("guru_akses").delete().eq("guru_id", selected.id);
    if (del.error) {
      setSaving(false);
      return setErr(del.error.message);
    }
    const rows = [
      ...[...dAngkatan].map((a) => ({ guru_id: selected.id, angkatan: a })),
      ...[...dKelas].map((k) => ({ guru_id: selected.id, kelas_id: k })),
    ];
    if (rows.length) {
      const ins = await supabase.from("guru_akses").insert(rows);
      if (ins.error) {
        setSaving(false);
        return setErr(ins.error.message);
      }
    }
    setSaving(false);
    await load();
    showToast("Akses tersimpan");
  };

  const batalkan = () => {
    setDAngkatan(new Set(savedAngkatan));
    setDKelas(new Set(savedKelas));
    setErr("");
  };

  const hapusGuru = async () => {
    if (!selected) return;
    setDeleting(true);
    setErr("");
    const res = await fetch("/api/admin/guru", {
      method: "DELETE",
      headers: await authHeader(),
      body: JSON.stringify({ id: selected.id }),
    });
    const data = await res.json();
    setDeleting(false);
    if (!res.ok) return setErr(data.error ?? "Gagal menghapus.");
    setConfirmDel(false);
    await load();
    showToast("Akun guru dihapus");
  };

  const aktifIds = new Set(kelasAktif.map((k) => k.id));
  const kelasLama = selectedAkses.filter((a) => a.kelas_id && !aktifIds.has(a.kelas_id));
  const totalDipegang = stat.hitung(dAngkatan, dKelas);
  const ring = selected ? ringkasan.get(selected.id) : undefined;

  return (
    <div className="p-4 sm:p-8 max-w-6xl">
      <div className="flex items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-ink mb-1">Kelola Guru BK</h1>
          <p className="text-muted text-sm">Pilih guru di kiri, lalu atur angkatan atau kelas yang dipegangnya.</p>
        </div>
      </div>

      {loadError && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700 mb-5">{loadError}</div>
      )}

      {loading && gurus.length === 0 ? (
        <div className="flex justify-center py-16">
          <Loader2 className="animate-spin text-primary-700" />
        </div>
      ) : gurus.length === 0 ? (
        <div className="bg-white rounded-2xl border border-primary-100 p-10 text-center">
          <p className="text-muted text-sm mb-4">Belum ada guru BK. Buat akun pertama untuk mulai.</p>
          <button onClick={() => setShowAdd(true)} className={btnCls}>
            <span className="inline-flex items-center gap-2">
              <Plus size={16} /> Tambah Guru BK
            </span>
          </button>
        </div>
      ) : (
        <div className="grid lg:grid-cols-[290px_1fr] gap-5 items-start">
          {/* ---------- Panel kiri: daftar guru ---------- */}
          <div className="bg-white rounded-2xl border border-primary-100 p-2 lg:sticky lg:top-6">
            <div className="flex flex-col gap-1">
              {gurusUrut.map((g) => {
                const r = ringkasan.get(g.id);
                const aktifItem = g.id === selectedId;
                return (
                  <button
                    key={g.id}
                    onClick={() => setSelectedId(g.id)}
                    className={`flex items-center gap-3 text-left px-3 py-2.5 rounded-xl transition-colors ${
                      aktifItem ? "bg-primary-50 ring-1 ring-primary-200" : "hover:bg-surface"
                    }`}
                  >
                    <span
                      className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-sm font-bold ${
                        aktifItem ? "bg-primary-700 text-white" : "bg-primary-100 text-primary-800"
                      }`}
                    >
                      {(g.full_name || "?").trim().charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-ink truncate">{g.full_name}</span>
                      {r && r.jumlahAkses > 0 ? (
                        <span className={`block text-xs ${r.adaAktif ? "text-muted" : "text-red-700"}`}>
                          {r.adaAktif ? `${r.count} siswa aktif` : "Akses perlu diatur ulang"}
                        </span>
                      ) : (
                        <span className="block text-xs text-amber-700">Belum ada akses</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              onClick={() => setShowAdd(true)}
              className="mt-2 w-full flex items-center justify-center gap-2 text-sm font-semibold text-primary-700 bg-primary-50 hover:bg-primary-100 py-2.5 rounded-xl transition-colors"
            >
              <Plus size={15} /> Tambah Guru BK
            </button>
          </div>

          {/* ---------- Panel kanan: detail dan akses ---------- */}
          {selected && (
            <div className="bg-white rounded-2xl border border-primary-100 p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-primary-50">
                <div className="min-w-0">
                  <h2 className="text-lg font-bold text-ink truncate">{selected.full_name}</h2>
                  <p className="text-sm text-muted truncate">{selected.email}</p>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-extrabold text-primary-800 leading-none">{totalDipegang}</p>
                  <p className="text-xs text-muted mt-1">siswa aktif dipegang</p>
                </div>
              </div>

              {ring && ring.jumlahAkses > 0 && !ring.adaAktif && !dirty && (
                <p className="flex items-center gap-1.5 text-xs text-red-700 bg-red-50 rounded-lg px-3 py-2 mt-4">
                  <AlertTriangle size={13} /> Semua akses sudah tidak aktif (kelas berganti atau lulus). Perlu diatur ulang.
                </p>
              )}

              <p className="text-xs text-muted mt-4 leading-relaxed">
                Angkatan mengikuti siswanya terus walau naik kelas. Kelas hanya berlaku di tahun ajaran aktif dan perlu
                diatur ulang setiap pergantian tahun.
              </p>

              <p className="text-sm font-bold text-ink mt-5 mb-2">Angkatan</p>
              <div className="grid sm:grid-cols-3 gap-2">
                {stat.semuaAngkatan.map((a) => {
                  const n = stat.byAngkatan.get(a)?.length ?? 0;
                  const on = dAngkatan.has(a);
                  return (
                    <label
                      key={a}
                      className={`flex items-center gap-3 px-3.5 py-3 rounded-xl border cursor-pointer transition-colors ${
                        on ? "border-primary-600 bg-primary-50" : "border-primary-100 hover:border-primary-300"
                      }`}
                    >
                      <input type="checkbox" checked={on} onChange={() => toggle(dAngkatan, a, setDAngkatan)} />
                      <span>
                        <span className="block text-sm font-semibold text-ink">Angkatan {a}</span>
                        <span className="block text-xs text-muted">{n > 0 ? `${n} siswa aktif` : "sudah lulus"}</span>
                      </span>
                    </label>
                  );
                })}
              </div>

              <p className="text-sm font-bold text-ink mt-6 mb-2">Kelas tahun ajaran aktif</p>
              {[10, 11, 12].map((t) => {
                const list = kelasAktif.filter((k) => k.tingkat === t);
                if (!list.length) return null;
                return (
                  <div key={t} className="mb-3">
                    <p className="text-xs text-muted mb-1.5">Tingkat {ROMAWI[t]}</p>
                    <div className="flex flex-wrap gap-2">
                      {list.map((k) => {
                        const on = dKelas.has(k.id);
                        return (
                          <label
                            key={k.id}
                            className={`flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors ${
                              on ? "border-primary-600 bg-primary-50" : "border-primary-100 hover:border-primary-300"
                            }`}
                          >
                            <input type="checkbox" checked={on} onChange={() => toggle(dKelas, k.id, setDKelas)} />
                            {k.nama}
                            <span className="text-muted">· {stat.byKelas.get(k.id)?.length ?? 0}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {kelasLama.length > 0 && (
                <div className="mt-4">
                  <p className="text-sm font-bold text-red-700 mb-1.5">Kelas lama (tidak aktif)</p>
                  <div className="flex flex-wrap gap-2">
                    {kelasLama.map((a) => (
                      <label
                        key={a.id}
                        className="flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={dKelas.has(a.kelas_id as string)}
                          onChange={() => toggle(dKelas, a.kelas_id as string, setDKelas)}
                        />
                        {a.kelas?.nama} · {a.kelas?.tahun_ajaran?.nama}
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-muted mt-1.5">Hapus centangnya untuk mencabut akses kelas lama.</p>
                </div>
              )}

              {err && <p className="text-sm text-red-600 mt-4">{err}</p>}

              <div className="flex items-center justify-between gap-3 mt-6 pt-4 border-t border-primary-50">
                <p className="text-xs text-muted">{dirty ? "Ada perubahan yang belum disimpan." : "Semua perubahan tersimpan."}</p>
                <div className="flex gap-2">
                  {dirty && (
                    <button onClick={batalkan} disabled={saving} className="text-sm font-semibold px-4 py-2.5">
                      Batalkan
                    </button>
                  )}
                  <button onClick={simpan} disabled={!dirty || saving} className={btnCls}>
                    {saving ? "Menyimpan..." : "Simpan akses"}
                  </button>
                </div>
              </div>

              {/* Zona bahaya */}
              <div className="mt-8 rounded-xl border border-red-100 bg-red-50/50 p-4">
                <p className="text-sm font-bold text-red-700">Hapus akun guru</p>
                <p className="text-xs text-muted mt-1">Akunnya tidak bisa login lagi. Tindakan ini tidak bisa dibatalkan.</p>
                {!confirmDel ? (
                  <button
                    onClick={() => setConfirmDel(true)}
                    className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-red-600 bg-white border border-red-200 hover:bg-red-50 px-3 py-2 rounded-lg"
                  >
                    <Trash2 size={14} /> Hapus akun ini
                  </button>
                ) : (
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      onClick={hapusGuru}
                      disabled={deleting}
                      className="flex items-center gap-1.5 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 px-3 py-2 rounded-lg"
                    >
                      {deleting && <Loader2 size={14} className="animate-spin" />}
                      Ya, hapus {selected.full_name}
                    </button>
                    <button onClick={() => setConfirmDel(false)} disabled={deleting} className="text-sm font-semibold px-3 py-2">
                      Batal
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {showAdd && <TambahGuruModal onClose={() => setShowAdd(false)} onDone={() => { load(); showToast("Akun guru dibuat"); }} />}

      {toast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 bg-gray-900 text-white text-sm font-semibold px-4 py-3 rounded-xl shadow-lg">
          <Check size={16} /> {toast}
        </div>
      )}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-ink text-lg">{title}</h2>
          <button onClick={onClose} aria-label="Tutup"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

const inputCls = "w-full border border-primary-100 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-300";
const btnCls = "bg-primary-700 hover:bg-primary-800 disabled:opacity-60 text-white text-sm font-semibold px-4 py-2.5 rounded-xl";

function TambahGuruModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({ full_name: "", email: "", password: "" });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const submit = async () => {
    setSaving(true);
    setErr("");
    const res = await fetch("/api/admin/guru", { method: "POST", headers: await authHeader(), body: JSON.stringify(form) });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) return setErr(data.error ?? "Gagal membuat akun.");
    onDone();
    onClose();
  };

  return (
    <Modal title="Tambah Guru BK" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <input className={inputCls} placeholder="Nama lengkap" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
        <input className={inputCls} type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input className={inputCls} type="text" placeholder="Password sementara (min. 8 karakter)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <p className="text-xs text-muted">Beri tahu guru password ini dan minta menggantinya setelah login pertama. Akses angkatan atau kelas diatur setelah akun dibuat.</p>
        {err && <p className="text-sm text-red-600">{err}</p>}
        <div className="flex justify-end gap-2 mt-2">
          <button onClick={onClose} className="text-sm font-semibold px-4 py-2.5">Batal</button>
          <button onClick={submit} disabled={saving} className={btnCls}>{saving ? "Menyimpan..." : "Buat akun"}</button>
        </div>
      </div>
    </Modal>
  );
}