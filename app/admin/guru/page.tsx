"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2, UserCog, AlertTriangle, X } from "lucide-react";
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
type AngkatanInfo = { angkatan: number; aktif: number };

async function authHeader() {
  const { data } = await supabase.auth.getSession();
  return { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` };
}

/** Mengambil angkatan dan status semua siswa. Supabase membatasi 1000 baris per permintaan, jadi diambil bertahap. */
async function fetchAllSiswaAngkatan() {
  const size = 1000;
  const rows: { angkatan: number | null; status: string }[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await supabase
      .from("siswa")
      .select("angkatan, status")
      .order("id")
      .range(from, from + size - 1);
    if (error || !data) break;
    rows.push(...data);
    if (data.length < size) break;
  }
  return rows;
}

export default function KelolaGuruPage() {
  const [loading, setLoading] = useState(true);
  const [gurus, setGurus] = useState<Guru[]>([]);
  const [akses, setAkses] = useState<Akses[]>([]);
  const [kelasAktif, setKelasAktif] = useState<KelasAktif[]>([]);
  const [angkatanList, setAngkatanList] = useState<AngkatanInfo[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<Guru | null>(null);

  const load = async () => {
    setLoading(true);
    const [g, a, k, s] = await Promise.all([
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
      fetchAllSiswaAngkatan(),
    ]);
    setGurus((g.data ?? []) as Guru[]);
    setAkses((a.data ?? []) as unknown as Akses[]);
    setKelasAktif((k.data ?? []) as unknown as KelasAktif[]);

    const m = new Map<number, number>();
    s.forEach((r) => {
      if (r.angkatan == null) return;
      m.set(r.angkatan, (m.get(r.angkatan) ?? 0) + (r.status === "aktif" ? 1 : 0));
    });
    setAngkatanList([...m.entries()].map(([angkatan, aktif]) => ({ angkatan, aktif })).sort((x, y) => y.angkatan - x.angkatan));
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const aktifByAngkatan = new Map(angkatanList.map((x) => [x.angkatan, x.aktif]));

  const hapusGuru = async (g: Guru) => {
    if (!confirm(`Hapus akun guru "${g.full_name}"? Akunnya tidak bisa login lagi.`)) return;
    const res = await fetch("/api/admin/guru", { method: "DELETE", headers: await authHeader(), body: JSON.stringify({ id: g.id }) });
    const data = await res.json();
    if (!res.ok) return alert(data.error ?? "Gagal menghapus.");
    load();
  };

  return (
    <div className="p-8 max-w-4xl">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-ink mb-1">Kelola Guru BK</h1>
          <p className="text-muted text-sm">Buat akun guru dan atur angkatan atau kelas yang dipegangnya.</p>
        </div>
        <button
          onClick={() => setShowAdd(true)}
          className="flex items-center gap-2 bg-primary-700 hover:bg-primary-800 text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors"
        >
          <Plus size={16} />
          Tambah Guru BK
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary-700" /></div>
      ) : gurus.length === 0 ? (
        <div className="bg-white rounded-2xl border border-primary-100 p-10 text-center text-muted text-sm">
          Belum ada guru BK. Klik “Tambah Guru BK” untuk membuat akun pertama.
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {gurus.map((g) => {
            const mine = akses.filter((x) => x.guru_id === g.id);
            const adaAktif = mine.some((x) =>
              x.angkatan != null ? (aktifByAngkatan.get(x.angkatan) ?? 0) > 0 : x.kelas?.tahun_ajaran?.is_active
            );
            return (
              <div key={g.id} className="bg-white rounded-2xl border border-primary-100 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-ink truncate">{g.full_name}</p>
                    <p className="text-xs text-muted truncate">{g.email}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => setEditing(g)}
                      className="flex items-center gap-1.5 text-sm font-semibold text-primary-700 bg-primary-50 hover:bg-primary-100 px-3 py-2 rounded-xl"
                    >
                      <UserCog size={15} /> Atur akses
                    </button>
                    <button
                      onClick={() => hapusGuru(g)}
                      className="w-9 h-9 rounded-xl bg-red-50 hover:bg-red-100 flex items-center justify-center"
                      title="Hapus guru"
                    >
                      <Trash2 size={15} color="#dc2626" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 mt-4">
                  {mine.length === 0 && <span className="text-xs text-muted">Belum ada akses.</span>}
                  {mine.map((x) => {
                    if (x.angkatan != null) {
                      const aktif = aktifByAngkatan.get(x.angkatan) ?? 0;
                      return (
                        <span key={x.id} className={`text-xs font-semibold px-2.5 py-1 rounded-full ${aktif > 0 ? "bg-primary-50 text-primary-800" : "bg-red-50 text-red-700"}`}>
                          Angkatan {x.angkatan}{aktif > 0 ? ` · ${aktif} siswa aktif` : " · sudah lulus"}
                        </span>
                      );
                    }
                    const aktifKelas = x.kelas?.tahun_ajaran?.is_active;
                    return (
                      <span key={x.id} className={`text-xs font-semibold px-2.5 py-1 rounded-full ${aktifKelas ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-700"}`}>
                        {x.kelas?.nama ?? "Kelas"}{aktifKelas ? "" : ` · ${x.kelas?.tahun_ajaran?.nama ?? "lama"} (tidak aktif)`}
                      </span>
                    );
                  })}
                </div>

                {mine.length > 0 && !adaAktif && (
                  <p className="flex items-center gap-1.5 text-xs text-red-700 mt-3">
                    <AlertTriangle size={13} /> Semua akses sudah tidak aktif (kelas berganti atau lulus). Perlu diatur ulang.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {showAdd && <TambahGuruModal onClose={() => setShowAdd(false)} onDone={load} />}
      {editing && (
        <AturAksesModal
          guru={editing}
          akses={akses.filter((x) => x.guru_id === editing.id)}
          kelasAktif={kelasAktif}
          angkatanList={angkatanList}
          onClose={() => setEditing(null)}
          onDone={load}
        />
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

function AturAksesModal({
  guru, akses, kelasAktif, angkatanList, onClose, onDone,
}: {
  guru: Guru; akses: Akses[]; kelasAktif: KelasAktif[]; angkatanList: AngkatanInfo[];
  onClose: () => void; onDone: () => void;
}) {
  const [angkatan, setAngkatan] = useState<Set<number>>(new Set(akses.filter((a) => a.angkatan != null).map((a) => a.angkatan as number)));
  const [kelas, setKelas] = useState<Set<string>>(new Set(akses.filter((a) => a.kelas_id).map((a) => a.kelas_id as string)));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  // kelas lama (tahun ajaran sebelumnya) yang masih tercatat, supaya bisa dicabut
  const aktifIds = new Set(kelasAktif.map((k) => k.id));
  const kelasLama = akses.filter((a) => a.kelas_id && !aktifIds.has(a.kelas_id));

  const toggle = <T,>(set: Set<T>, v: T, fn: (s: Set<T>) => void) => {
    const n = new Set(set);
    n.has(v) ? n.delete(v) : n.add(v);
    fn(n);
  };

  const simpan = async () => {
    setSaving(true);
    setErr("");
    const del = await supabase.from("guru_akses").delete().eq("guru_id", guru.id);
    if (del.error) { setSaving(false); return setErr(del.error.message); }
    const rows = [
      ...[...angkatan].map((a) => ({ guru_id: guru.id, angkatan: a })),
      ...[...kelas].map((k) => ({ guru_id: guru.id, kelas_id: k })),
    ];
    if (rows.length) {
      const ins = await supabase.from("guru_akses").insert(rows);
      if (ins.error) { setSaving(false); return setErr(ins.error.message); }
    }
    setSaving(false);
    onDone();
    onClose();
  };

  const tingkatList = [10, 11, 12];

  return (
    <Modal title={`Atur akses · ${guru.full_name}`} onClose={onClose}>
      <p className="text-xs text-muted mb-4">
        Angkatan mengikuti siswanya terus walau naik kelas. Kelas hanya berlaku di tahun ajaran aktif dan perlu diatur ulang setiap pergantian tahun.
      </p>

      <p className="text-sm font-bold text-ink mb-2">Angkatan</p>
      <div className="flex flex-wrap gap-2 mb-5">
        {angkatanList.map((x) => (
          <label key={x.angkatan} className={`flex items-center gap-2 text-sm px-3 py-2 rounded-xl border cursor-pointer ${angkatan.has(x.angkatan) ? "border-primary-600 bg-primary-50" : "border-primary-100"}`}>
            <input type="checkbox" checked={angkatan.has(x.angkatan)} onChange={() => toggle(angkatan, x.angkatan, setAngkatan)} />
            Angkatan {x.angkatan}
            <span className="text-xs text-muted">{x.aktif > 0 ? `${x.aktif} aktif` : "lulus"}</span>
          </label>
        ))}
      </div>

      <p className="text-sm font-bold text-ink mb-2">Kelas tahun ajaran aktif</p>
      {tingkatList.map((t) => {
        const list = kelasAktif.filter((k) => k.tingkat === t);
        if (!list.length) return null;
        return (
          <div key={t} className="mb-3">
            <p className="text-xs text-muted mb-1.5">Tingkat {t === 10 ? "X" : t === 11 ? "XI" : "XII"}</p>
            <div className="flex flex-wrap gap-2">
              {list.map((k) => (
                <label key={k.id} className={`flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-lg border cursor-pointer ${kelas.has(k.id) ? "border-primary-600 bg-primary-50" : "border-primary-100"}`}>
                  <input type="checkbox" checked={kelas.has(k.id)} onChange={() => toggle(kelas, k.id, setKelas)} />
                  {k.nama}
                </label>
              ))}
            </div>
          </div>
        );
      })}

      {kelasLama.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-bold text-red-700 mb-1.5">Kelas lama (tidak aktif)</p>
          <div className="flex flex-wrap gap-2">
            {kelasLama.map((a) => (
              <label key={a.id} className="flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 cursor-pointer">
                <input type="checkbox" checked={kelas.has(a.kelas_id as string)} onChange={() => toggle(kelas, a.kelas_id as string, setKelas)} />
                {a.kelas?.nama} · {a.kelas?.tahun_ajaran?.nama}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted mt-1.5">Hapus centangnya untuk mencabut akses kelas lama.</p>
        </div>
      )}

      {err && <p className="text-sm text-red-600 mt-3">{err}</p>}
      <div className="flex justify-end gap-2 mt-5">
        <button onClick={onClose} className="text-sm font-semibold px-4 py-2.5">Batal</button>
        <button onClick={simpan} disabled={saving} className={btnCls}>{saving ? "Menyimpan..." : "Simpan akses"}</button>
      </div>
    </Modal>
  );
}