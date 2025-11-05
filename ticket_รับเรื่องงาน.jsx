import React, { useEffect, useMemo, useRef, useState } from "react";

// =============== Helper Utils ===============
const tz = "Asia/Bangkok";
const nowTH = () => new Date();
const fmtDateTime = (d: Date) =>
  new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: tz,
  }).format(d);
const fmtDateInput = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const parseDate = (s?: string | null) => (s ? new Date(s) : null);

const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const nextTicketId = (latest?: string) => {
  const d = nowTH();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const prefix = `LOG-${y}${m}${day}`;
  const seq = latest && latest.startsWith(prefix)
    ? String((parseInt(latest.split("-").pop() || "0", 10) + 1)).padStart(3, "0")
    : "001";
  return `${prefix}-${seq}`;
};

const STORAGE_KEY = "worklog.v1";

// =============== CSV helpers ===============
const CSV_HEADERS = [
  "TicketId","Date","Requester","Dept","Channel","Topic","Detail","Priority","Owner","Status","DueDate","RefNo","Phone","Email"
] as const;

type CsvRow = { [K in typeof CSV_HEADERS[number]]?: string } & { _id?: string };

// Escape & join
const toCSV = (rows: CsvRow[]) => {
  const esc = (v: any) => {
    if (v == null) return "";
    const s = String(v).replaceAll('"', '""');
    return /[",\n]/.test(s) ? `"${s}"` : s;
  };
  const body = rows
    .map((r) => CSV_HEADERS.map((h) => esc((r as any)[h] ?? "")).join(","))
    .join("\n");
  return CSV_HEADERS.join(",") + "\n" + body;
};

// Robust CRLF/CR/LF split and quoted-comma aware parse
const fromCSV = async (file: File): Promise<CsvRow[]> => {
  const text = await file.text();
  // normalize to \n then split
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split(/\n/).filter((x) => x.length > 0);
  if (!lines.length) return [];
  const headers = lines[0].split(",").map((h) => h.trim());
  const rows = lines.slice(1).map((line) => {
    const cells: string[] = [];
    let cur = "";
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === "," && !inQ) {
        cells.push(cur); cur = "";
      } else cur += ch;
    }
    cells.push(cur);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => (obj[h] = cells[idx] ?? ""));
    return obj as CsvRow;
  });
  return rows;
};

// =============== Auth (local-only) ===============
const AUTH_USERS_KEY = "worklog.auth.users"; // [{u:"admin", p:"1234", display:"มิวสิค"}]
const SESSION_KEY = "worklog.session.v1"; // {u, display, loginAt}

type User = { u: string; p: string; display?: string };

type Session = { u: string; display?: string; loginAt: string };

const loadUsers = (): User[] | null => {
  try { return JSON.parse(localStorage.getItem(AUTH_USERS_KEY) || "null") || null; } catch { return null; }
};
const saveUsers = (arr: User[]) => localStorage.setItem(AUTH_USERS_KEY, JSON.stringify(arr));
const loadSession = (): Session | null => {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; }
};
const saveSession = (s: Session) => localStorage.setItem(SESSION_KEY, JSON.stringify(s));
const clearSession = () => localStorage.removeItem(SESSION_KEY);

function useBootstrapUsers() {
  const [users, setUsers] = useState<User[] | null>(null);
  useEffect(() => {
    let u = loadUsers();
    if (!u) {
      // Seed default account. **ควรเปลี่ยนรหัสผ่านทันทีหลังเข้าใช้งานครั้งแรก**
      u = [{ u: "admin", p: "1234", display: "Administrator" }];
      saveUsers(u);
    }
    setUsers(u);
  }, []);
  const refresh = () => setUsers(loadUsers());
  return { users, setUsers: (arr: User[]) => { saveUsers(arr); refresh(); } };
}

function LoginCard({ onLoggedIn }: { onLoggedIn: (s: Session) => void }) {
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [show, setShow] = useState(false);
  const { users, setUsers } = useBootstrapUsers() as any;
  const [err, setErr] = useState("");
  const [mode, setMode] = useState<"account"|"employee">("employee");

  // allow quick public employee login: enter employee code only
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!users) { setErr("ระบบกำลังตั้งค่า… ลองใหม่อีกครั้ง"); return; }
    if (mode === "account") {
      const found = users.find((x: User) => x.u === u && x.p === p);
      if (!found) { setErr("รหัสผ่านหรือผู้ใช้ไม่ถูกต้อง"); return; }
      const sess: Session = { u: found.u, display: found.display || found.u, loginAt: new Date().toISOString() };
      saveSession(sess); onLoggedIn(sess);
    } else {
      // employee code mode: allow login by code, create account on-the-fly if needed
      const code = u.trim(); if (!code) { setErr("กรุณาใส่รหัสพนักงาน"); return; }
      let found = users.find((x: User) => x.u === code);
      if (!found) {
        // auto-create user (password = code) — convenient for intranet; admin can later change
        const newUser: User = { u: code, p: code, display: code };
        const newArr = [...users, newUser]; setUsers(newArr); found = newUser;
      }
      const sess: Session = { u: found.u, display: found.display || found.u, loginAt: new Date().toISOString() };
      saveSession(sess); onLoggedIn(sess);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-6">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow">
        <h2 className="text-xl font-semibold">ลงชื่อเข้าใช้ – Ticket Log</h2>
        <div className="mt-1 text-xs text-gray-500">ระบบรองรับการเข้าสู่ระบบด้วยรหัสพนักงาน — เลือกโหมด "Employee Code" แล้วกรอกรหัสพนักงานเพื่อเข้าสู่ระบบ (ระบบจะสร้างบัญชีอัตโนมัติ หากยังไม่มี)</div>
        <form className="mt-4 space-y-3" onSubmit={handleSubmit}>
          <div className="flex gap-2 text-sm">
            <label className={`px-2 py-1 rounded ${mode==='employee'? 'bg-gray-100' : ''}`} onClick={() => setMode('employee')}>Employee Code</label>
            <label className={`px-2 py-1 rounded ${mode==='account'? 'bg-gray-100' : ''}`} onClick={() => setMode('account')}>Account</label>
          </div>

          {mode === 'employee' ? (
            <div>
              <label className="text-sm text-gray-600">รหัสพนักงาน</label>
              <input className="mt-1 w-full rounded-xl border px-3 py-2" value={u} onChange={(e) => setU(e.target.value)} placeholder="เช่น E001" />
              <div className="text-xs text-gray-500 mt-1">กรอกเฉพาะรหัสพนักงานแล้วกดเข้าสู่ระบบ — หากบัญชียังไม่มี ระบบจะสร้างให้โดยอัตโนมัติ (รหัสผ่านเริ่มต้น = รหัสพนักงาน)</div>
            </div>
          ) : (
            <>
              <div>
                <label className="text-sm text-gray-600">รหัสผู้ใช้</label>
                <input className="mt-1 w-full rounded-xl border px-3 py-2" value={u} onChange={(e) => setU(e.target.value)} placeholder="เช่น admin" />
              </div>
              <div>
                <label className="text-sm text-gray-600">รหัสผ่าน</label>
                <div className="mt-1 flex rounded-xl border px-3 py-2">
                  <input className="flex-1 outline-none" type={show ? "text" : "password"} value={p} onChange={(e) => setP(e.target.value)} placeholder="••••••" />
                  <button type="button" onClick={() => setShow((s) => !s)} className="text-xs text-gray-500">{show ? "ซ่อน" : "แสดง"}</button>
                </div>
              </div>
            </>
          )}

          {err && <div className="text-sm text-red-600">{err}</div>}
          <button type="submit" className="w-full rounded-2xl bg-blue-600 px-4 py-2 text-white shadow">เข้าสู่ระบบ</button>
        </form>
      </div>
    </div>
  );
}

function UserMenu({ session, onLogout, onChangePwd, onOpenDeploy }: { session: Session; onLogout: () => void; onChangePwd: () => void; onOpenDeploy: () => void }) {
  return (
    <div className="flex items-center gap-3">
      <button onClick={onOpenDeploy} className="rounded-2xl bg-white px-3 py-1 shadow">Get Link (Deploy)</button>
      <span className="text-sm text-gray-700">👤 {session?.display || session?.u}</span>
      <button onClick={onChangePwd} className="rounded-2xl bg-white px-3 py-1 shadow">เปลี่ยนรหัส</button>
      <button onClick={onLogout} className="rounded-2xl bg-gray-900 px-3 py-1 text-white shadow">ออกจากระบบ</button>
    </div>
  );
}

function ChangePwdModal({ open, onClose, session }: { open: boolean; onClose: () => void; session: Session }) {
  const [oldp, setOldp] = useState("");
  const [newp, setNewp] = useState("");
  const [newp2, setNewp2] = useState("");
  const [msg, setMsg] = useState("");
  if (!open) return null;

  const apply = () => {
    const users = loadUsers() || [];
    const me = users.find((x) => x.u === session.u);
    if (!me) { setMsg("ไม่พบผู้ใช้"); return; }
    if (me.p !== oldp) { setMsg("รหัสผ่านเดิมไม่ถูกต้อง"); return; }
    if (newp.length < 4) { setMsg("ต้องอย่างน้อย 4 ตัวอักษร"); return; }
    if (newp !== newp2) { setMsg("รหัสผ่านใหม่ไม่ตรงกัน"); return; }
    me.p = newp; saveUsers(users); setMsg("อัปเดตรหัสผ่านเรียบร้อย");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow">
        <h3 className="text-lg font-semibold">เปลี่ยนรหัสผ่าน</h3>
        <div className="mt-3 space-y-3">
          <input className="w-full rounded-xl border px-3 py-2" placeholder="รหัสผ่านเดิม" type="password" value={oldp} onChange={(e) => setOldp(e.target.value)} />
          <input className="w-full rounded-xl border px-3 py-2" placeholder="รหัสผ่านใหม่ (≥4 ตัว)" type="password" value={newp} onChange={(e) => setNewp(e.target.value)} />
          <input className="w-full rounded-xl border px-3 py-2" placeholder="ยืนยันรหัสผ่านใหม่" type="password" value={newp2} onChange={(e) => setNewp2(e.target.value)} />
          {msg && <div className="text-sm text-blue-600">{msg}</div>}
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={onClose} className="rounded-2xl bg-white px-4 py-2 shadow">ปิด</button>
            <button onClick={apply} className="rounded-2xl bg-blue-600 px-4 py-2 text-white shadow">บันทึก</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DeployHelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow">
        <h3 className="text-lg font-semibold">เผยแพร่เป็นลิงก์ให้ใช้งานได้ทันที</h3>
        <ol className="mt-3 list-decimal space-y-2 pl-6 text-sm text-gray-700">
          <li>
            สร้างโปรเจ็กต์ React ด้วย Vite (แนะนำ):
            <pre className="mt-1 rounded bg-gray-100 p-2 text-xs overflow-auto">{`npm create vite@latest ticket-log -- --template react-ts
cd ticket-log
npm install`}</pre>
          </li>
          <li>
            นำไฟล์โค้ดหน้านี้วางแทน <code>src/App.tsx</code> แล้วรันทดสอบ:
            <pre className="mt-1 rounded bg-gray-100 p-2 text-xs overflow-auto">{`npm run dev`}</pre>
          </li>
          <li>
            สร้าง Git repo และ push ขึ้น GitHub:
            <pre className="mt-1 rounded bg-gray-100 p-2 text-xs overflow-auto">{`git init
git add .
git commit -m "init"
git branch -M main
git remote add origin https://github.com/<your-org>/ticket-log.git
git push -u origin main`}</pre>
          </li>
          <li>
            เชื่อมต่อเพื่อ Deploy อัตโนมัติ:
            <ul className="list-disc pl-5 mt-1 space-y-1">
              <li>
                <a className="text-blue-600 underline" href="https://vercel.com/new" target="_blank" rel="noreferrer">Vercel (สร้างลิงก์ *.vercel.app)</a>
              </li>
              <li>
                <a className="text-blue-600 underline" href="https://app.netlify.com/drop" target="_blank" rel="noreferrer">Netlify (ลากโฟลเดอร์ build/drop)</a>
              </li>
              <li>
                สำหรับ GitHub Pages: <span className="text-gray-600">ตั้งค่า build เป็น <code>npm run build</code> และโฟลเดอร์ <code>dist</code></span>
              </li>
            </ul>
          </li>
        </ol>
        <p className="mt-3 text-xs text-gray-500">หมายเหตุ: ระบบนี้เก็บข้อมูลในเบราว์เซอร์ (localStorage) เหมาะสำหรับใช้งานภายใน/ทดลอง หากต้องการหลายผู้ใช้แบบจริงจัง แนะนำต่อฐานข้อมูลภายนอกและเปิด auth จริง</p>
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className="rounded-2xl bg-white px-4 py-2 shadow">ปิด</button>
          <a href="https://vercel.com/new" target="_blank" rel="noreferrer" className="rounded-2xl bg-gray-900 px-4 py-2 text-white shadow">ไปที่ Vercel</a>
          <a href="https://app.netlify.com/drop" target="_blank" rel="noreferrer" className="rounded-2xl bg-gray-900 px-4 py-2 text-white shadow">ไปที่ Netlify</a>
        </div>
      </div>
    </div>
  );
}

// =============== Dev Self-Tests ===============
function TestPanel() {
  const [results, setResults] = useState<{ name: string; pass: boolean; msg?: string }[] | null>(null);

  const run = async () => {
    const out: { name: string; pass: boolean; msg?: string }[] = [];

    // 1) nextTicketId increment (keep existing test)
    try {
      const d = new Date();
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      const prefix = `LOG-${y}${m}${day}`;
      const a = nextTicketId();
      const b = nextTicketId(`${prefix}-001`);
      out.push({ name: "nextTicketId prefix", pass: a.startsWith(prefix) });
      out.push({ name: "nextTicketId sequence", pass: b.endsWith("002") });
    } catch (e: any) {
      out.push({ name: "nextTicketId", pass: false, msg: String(e) });
    }

    // 2) CSV roundtrip (keep existing test)
    try {
      const rows: CsvRow[] = [
        { TicketId: "T1", Detail: "มี,คอมมา", Topic: "ทดสอบ", Date: "2025-11-05" },
        { TicketId: "T2", Detail: "มี\nขึ้นบรรทัดใหม่", Topic: '"quote"', Date: "2025-11-05" },
      ];
      const csv = toCSV(rows);
      const fake = new File([csv], "x.csv", { type: "text/csv" });
      const arr = await fromCSV(fake);
      const ok = arr[0].Detail?.includes(",") && (arr[1].Detail || "").includes("\n");
      out.push({ name: "CSV parse quoted/comma/newline", pass: !!ok });
    } catch (e: any) {
      out.push({ name: "CSV roundtrip", pass: false, msg: String(e) });
    }

    // 3) Line splitting: LF, CRLF, CR-only
    try {
      const lf = new File(["A,B\n1,2\n"], "lf.csv");
      const crlf = new File(["A,B\r\n1,2\r\n"], "crlf.csv");
      const cr = new File(["A,B\r1,2\r"], "cr.csv");
      const a = await fromCSV(lf);
      const b = await fromCSV(crlf);
      const c = await fromCSV(cr);
      out.push({ name: "split LF count", pass: a.length === 1, msg: `got ${a.length}` });
      out.push({ name: "split CRLF count", pass: b.length === 1, msg: `got ${b.length}` });
      out.push({ name: "split CR-only count", pass: c.length === 1, msg: `got ${c.length}` });
    } catch (e: any) {
      out.push({ name: "line split variants", pass: false, msg: String(e) });
    }

    // 4) Empty file should return []
    try {
      const empty = new File([""], "empty.csv");
      const arr = await fromCSV(empty);
      out.push({ name: "empty file returns []", pass: Array.isArray(arr) && arr.length === 0 });
    } catch (e: any) {
      out.push({ name: "empty file parse", pass: false, msg: String(e) });
    }

    // 5) Quotes inside field preserved
    try {
      const rows: CsvRow[] = [{ TicketId: "Q1", Detail: 'He said "Hi"', Topic: "q", Date: "2025-11-05" }];
      const csv = toCSV(rows);
      const arr = await fromCSV(new File([csv], "qq.csv"));
      out.push({ name: 'double-quote preserved', pass: arr[0].Detail === 'He said "Hi"', msg: String(arr[0].Detail) });
    } catch (e: any) {
      out.push({ name: "quote preserve", pass: false, msg: String(e) });
    }

    // 6) Header-only file (no data rows) should not throw
    try {
      const headerOnly = new File([CSV_HEADERS.join(",") + "\n"], "h.csv");
      const arr = await fromCSV(headerOnly);
      out.push({ name: "header-only ok", pass: arr.length === 0 });
    } catch (e: any) {
      out.push({ name: "header-only parse", pass: false, msg: String(e) });
    }

    setResults(out);
  };

  return (
    <div className="rounded-xl border bg-white p-3 shadow">
      <div className="mb-2 flex items-center justify-between">
        <div className="font-medium">Self-Tests</div>
        <button className="rounded-lg bg-gray-900 px-3 py-1 text-white" onClick={run}>Run</button>
      </div>
      {results && (
        <ul className="space-y-1 text-sm">
          {results.map((r, i) => (
            <li key={i} className={r.pass ? "text-green-600" : "text-red-600"}>
              {r.pass ? "✔" : "✖"} {r.name} {r.msg ? `– ${r.msg}` : ""}
            </li>
          ))}
        </ul>
      )}
      {!results && <div className="text-xs text-gray-500">กด Run เพื่อทดสอบฟังก์ชัน CSV/Line split และการ gen เลข Ticket</div>}
    </div>
  );
}

// =============== Main App ===============
export default function App() {
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [lastTicketToday, setLastTicketToday] = useState("");
  const [filter, setFilter] = useState({ q: "", status: "", owner: "", dateFrom: "", dateTo: "" });
  const fileRef = useRef<HTMLInputElement | null>(null);

  // --- session ---
  const [session, setSession] = useState<Session | null>(() => loadSession());
  const [pwdOpen, setPwdOpen] = useState(false);
  const [deployOpen, setDeployOpen] = useState(false);

  const logout = () => { clearSession(); setSession(null); };

  // seed
  useEffect(() => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        const data = JSON.parse(raw);
        setRows(data.rows || []);
        setLastTicketToday(data.lastTicketToday || "");
      } catch {}
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ rows, lastTicketToday }));
  }, [rows, lastTicketToday]);

  const [form, setForm] = useState<CsvRow>(() => ({
    TicketId: "",
    Date: fmtDateTime(nowTH()),
    Requester: "",
    Dept: "",
    Channel: "หน้าร้าน/Walk-in",
    Topic: "",
    Detail: "",
    Priority: "Medium",
    Owner: (loadSession()?.display as string) || "มิวสิค",
    Status: "Open",
    DueDate: "",
    RefNo: "",
    Phone: "",
    Email: "",
  }));

  // update owner when session changes
  useEffect(() => { setForm((f) => ({ ...f, Owner: session?.display || "มิวสิค" })); }, [session]);

  useEffect(() => { setForm((f) => ({ ...f, TicketId: nextTicketId(lastTicketToday) })); }, [lastTicketToday]);

  const create = () => {
    if (!form.Requester || !form.Topic) { alert("กรอกผู้แจ้งและหัวข้อให้ครบก่อนครับ"); return; }
    const newRow = { ...form, _id: uid() } as CsvRow;
    setRows((prev) => [newRow, ...prev]);
    setLastTicketToday(newRow.TicketId || "");
    // reset minimal
    setForm((f) => ({
      ...f,
      TicketId: nextTicketId(newRow.TicketId),
      Date: fmtDateTime(nowTH()),
      Topic: "",
      Detail: "",
      RefNo: "",
      Status: "Open",
    }));
  };

  const updateRow = (id: string | undefined, patch: Partial<CsvRow>) =>
    setRows((prev) => prev.map((r) => (r._id === id ? { ...r, ...patch } : r)));

  const removeRow = (id?: string) => {
    if (!id) return;
    if (!confirm("ลบรายการนี้?")) return;
    setRows((prev) => prev.filter((r) => r._id !== id));
  };

  const filtered = useMemo(() => {
    const q = filter.q.toLowerCase();
    const df = filter.dateFrom ? new Date(filter.dateFrom) : null;
    const dt = filter.dateTo ? new Date(filter.dateTo) : null;
    return rows.filter((r) => {
      const passQ = !q || [r.TicketId, r.Requester, r.Topic, r.Detail, r.Owner, r.RefNo, r.Dept]
        .some((v) => (v || "").toLowerCase().includes(q));
      const passS = !filter.status || r.Status === filter.status;
      const passO = !filter.owner || r.Owner === filter.owner;
      const createdAt = r.Date ? new Date(r.Date) : new Date();
      const passD = (!df || createdAt >= df) && (!dt || createdAt <= new Date(dt.getTime() + 86399999));
      return passQ && passS && passO && passD;
    });
  }, [rows, filter]);

  const owners = useMemo(() => Array.from(new Set(rows.map((r) => r.Owner).filter(Boolean))) as string[], [rows]);
  const statuses = ["Open", "In Progress", "Pending", "Closed", "Cancelled"] as const;

  const downloadCSV = () => {
    const csv = toCSV(rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `worklog_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); URL.revokeObjectURL(url);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const arr = await fromCSV(f);
    const withIds = arr.map((r) => ({ ...r, _id: uid() }));
    setRows((prev) => [...withIds, ...prev]);
    e.target.value = "";
  };

  const copySummary = (row: CsvRow) => {
    const msg = [
      `[#${row.TicketId}] ${row.Topic}`,
      `ผู้แจ้ง: ${row.Requester} (${row.Dept || "-"}) ช่องทาง: ${row.Channel}`,
      `Owner: ${row.Owner} | Priority: ${row.Priority} | Status: ${row.Status}`,
      `อ้างอิง: ${row.RefNo || "-"} | Due: ${row.DueDate || "-"}`,
      `รายละเอียด: ${row.Detail || "-"}`,
    ].join("\n");
    navigator.clipboard.writeText(msg);
    alert("คัดลอกสรุปไปคลิปบอร์ดแล้ว");
  };

  // ==== Gate by login ====
  if (!session) { return <LoginCard onLoggedIn={setSession} />; }

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="mx-auto max-w-7xl">
        <header className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold">Register รับเรื่องงาน (Ticket Log)</h1>
          <div className="flex gap-2">
            <button onClick={downloadCSV} className="rounded-2xl bg-gray-900 px-4 py-2 text-white shadow">Export CSV</button>
            <button onClick={() => fileRef.current?.click()} className="rounded-2xl bg-white px-4 py-2 shadow">Import CSV</button>
            <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={handleImport} />
            <UserMenu session={session} onLogout={logout} onChangePwd={() => setPwdOpen(true)} onOpenDeploy={() => setDeployOpen(true)} />
          </div>
        </header>

        {/* Capture Form */}
        <div className="mb-6 grid grid-cols-1 gap-4 rounded-2xl bg-white p-4 shadow md:grid-cols-3">
          <div>
            <label className="text-sm text-gray-600">Ticket ID</label>
            <input value={form.TicketId} readOnly className="mt-1 w-full rounded-xl border px-3 py-2 bg-gray-50" />
          </div>
          <div>
            <label className="text-sm text-gray-600">วันที่รับเรื่อง</label>
            <input value={form.Date} readOnly className="mt-1 w-full rounded-xl border px-3 py-2 bg-gray-50" />
          </div>
          <div>
            <label className="text-sm text-gray-600">ผู้แจ้ง (Requester)</label>
            <input value={form.Requester} onChange={(e) => setForm({ ...form, Requester: (e.target as HTMLInputElement).value })} className="mt-1 w-full rounded-xl border px-3 py-2" placeholder="เช่น พี่เฟรม / ฝ่ายขาย" />
          </div>
          <div>
            <label className="text-sm text-gray-600">หน่วยงานผู้แจ้ง</label>
            <input value={form.Dept} onChange={(e) => setForm({ ...form, Dept: (e.target as HTMLInputElement).value })} className="mt-1 w-full rounded-xl border px-3 py-2" placeholder="เช่น ฝ่ายขาย / ฝ่ายผลิต / คลังสินค้า" />
          </div>
          <div>
            <label className="text-sm text-gray-600">ช่องทางรับเรื่อง</label>
            <select value={form.Channel} onChange={(e) => setForm({ ...form, Channel: (e.target as HTMLSelectElement).value })} className="mt-1 w-full rounded-xl border px-3 py-2">
              <option>หน้าร้าน/Walk-in</option>
              <option>โทรศัพท์</option>
              <option>LINE</option>
              <option>Teams</option>
              <option>Email</option>
              <option>อื่น ๆ</option>
            </select>
          </div>
          <div>
            <label className="text-sm text-gray-600">หัวข้อ (Topic)</label>
            <input value={form.Topic} onChange={(e) => setForm({ ...form, Topic: (e.target as HTMLInputElement).value })} className="mt-1 w-full rounded-xl border px-3 py-2" placeholder="เช่น ขอข้อมูลต้นทุน, ขอปิดงาน, ขอแก้ไข PD" />
          </div>
          <div className="md:col-span-3">
            <label className="text-sm text-gray-600">รายละเอียด</label>
            <textarea value={form.Detail} onChange={(e) => setForm({ ...form, Detail: (e.target as HTMLTextAreaElement).value })} className="mt-1 w-full rounded-xl border px-3 py-2" rows={2} placeholder="Key message + Action ที่ต้องทำ" />
          </div>
          <div>
            <label className="text-sm text-gray-600">Priority</label>
            <select value={form.Priority} onChange={(e) => setForm({ ...form, Priority: (e.target as HTMLSelectElement).value })} className="mt-1 w-full rounded-xl border px-3 py-2">
              <option>High</option>
              <option>Medium</option>
              <option>Low</option>
            </select>
          </div>
          <div>
            <label className="text-sm text-gray-600">Owner/ผู้รับผิดชอบ</label>
            <input value={form.Owner} onChange={(e) => setForm({ ...form, Owner: (e.target as HTMLInputElement).value })} className="mt-1 w-full rounded-xl border px-3 py-2" placeholder="ผู้ดูแลงานนี้" />
          </div>
          <div>
            <label className="text-sm text-gray-600">สถานะ</label>
            <select value={form.Status} onChange={(e) => setForm({ ...form, Status: (e.target as HTMLSelectElement).value })} className="mt-1 w-full rounded-xl border px-3 py-2">
              {Array.from(statuses).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-sm text-gray-600">Due date</label>
            <input type="date" value={form.DueDate} onChange={(e) => setForm({ ...form, DueDate: (e.target as HTMLInputElement).value })} className="mt-1 w-full rounded-xl border px-3 py-2" />
          </div>
          <div>
            <label className="text-sm text-gray-600">เลขอ้างอิง (PD/SO/NCR)</label>
            <input value={form.RefNo} onChange={(e) => setForm({ ...form, RefNo: (e.target as HTMLInputElement).value })} className="mt-1 w-full rounded-xl border px-3 py-2" placeholder="PD25-010071, SO25-02785, NCR279/68" />
          </div>
          <div>
            <label className="text-sm text-gray-600">เบอร์โทร</label>
            <input value={form.Phone} onChange={(e) => setForm({ ...form, Phone: (e.target as HTMLInputElement).value })} className="mt-1 w-full rounded-xl border px-3 py-2" />
          </div>
          <div>
            <label className="text-sm text-gray-600">อีเมล</label>
            <input type="email" value={form.Email} onChange={(e) => setForm({ ...form, Email: (e.target as HTMLInputElement).value })} className="mt-1 w-full rounded-xl border px-3 py-2" />
          </div>
          <div className="md:col-span-3 flex justify-end">
            <button onClick={create} className="rounded-2xl bg-blue-600 px-5 py-2 text-white shadow">บันทึกรับเรื่อง</button>
          </div>
        </div>

        {/* Filters & Tests */}
        <div className="mb-3 grid grid-cols-1 gap-3 md:grid-cols-5">
          <input className="rounded-xl border px-3 py-2" placeholder="ค้นหา (Ticket/หัวข้อ/ผู้แจ้ง/Owner/อ้างอิง)" value={filter.q} onChange={(e) => setFilter({ ...filter, q: (e.target as HTMLInputElement).value })} />
          <select className="rounded-xl border px-3 py-2" value={filter.status} onChange={(e) => setFilter({ ...filter, status: (e.target as HTMLSelectElement).value })}>
            <option value="">สถานะทั้งหมด</option>
            {Array.from(statuses).map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select className="rounded-xl border px-3 py-2" value={filter.owner} onChange={(e) => setFilter({ ...filter, owner: (e.target as HTMLSelectElement).value })}>
            <option value="">Owner ทั้งหมด</option>
            {owners.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
          <input type="date" className="rounded-xl border px-3 py-2" value={filter.dateFrom} onChange={(e) => setFilter({ ...filter, dateFrom: (e.target as HTMLInputElement).value })} />
          <input type="date" className="rounded-xl border px-3 py-2" value={filter.dateTo} onChange={(e) => setFilter({ ...filter, dateTo: (e.target as HTMLInputElement).value })} />
        </div>

        <div className="mb-6">
          <TestPanel />
        </div>

        {/* Table */}
        <div className="overflow-auto rounded-2xl border bg-white shadow">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-100 text-left text-xs uppercase text-gray-600">
              <tr>
                {["TicketId", "Date", "Requester", "Dept", "Channel", "Topic", "Priority", "Owner", "Status", "DueDate", "RefNo", "Actions"].map((h) => (
                  <th key={h} className="px-3 py-2 whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row._id} className="border-t align-top hover:bg-gray-50">
                  <td className="px-3 py-2 font-medium">{row.TicketId}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{row.Date}</td>
                  <td className="px-3 py-2">{row.Requester}<div className="text-gray-400 text-xs">{row.Phone || row.Email}</div></td>
                  <td className="px-3 py-2">{row.Dept}</td>
                  <td className="px-3 py-2">{row.Channel}</td>
                  <td className="px-3 py-2 max-w-[22rem]">
                    <div className="font-semibold">{row.Topic}</div>
                    <div className="text-gray-600 line-clamp-3">{row.Detail}</div>
                  </td>
                  <td className="px-3 py-2">
                    <select value={row.Priority} onChange={(e) => updateRow(row._id, { Priority: (e.target as HTMLSelectElement).value })} className="rounded-lg border px-2 py-1">
                      <option>High</option><option>Medium</option><option>Low</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <input value={row.Owner} onChange={(e) => updateRow(row._id, { Owner: (e.target as HTMLInputElement).value })} className="w-40 rounded-lg border px-2 py-1" />
                  </td>
                  <td className="px-3 py-2">
                    <select value={row.Status} onChange={(e) => updateRow(row._id, { Status: (e.target as HTMLSelectElement).value })} className="rounded-lg border px-2 py-1">
                      {Array.from(statuses).map((s) => (<option key={s}>{s}</option>))}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <input type="date" value={row.DueDate} onChange={(e) => updateRow(row._id, { DueDate: (e.target as HTMLInputElement).value })} className="w-36 rounded-lg border px-2 py-1" />
                  </td>
                  <td className="px-3 py-2">
                    <input value={row.RefNo} onChange={(e) => updateRow(row._id, { RefNo: (e.target as HTMLInputElement).value })} className="w-48 rounded-lg border px-2 py-1" />
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <div className="flex gap-2">
                      <button onClick={() => copySummary(row)} className="rounded-xl bg-white px-3 py-1 shadow">Copy</button>
                      <button onClick={() => removeRow(row._id)} className="rounded-xl bg-red-50 px-3 py-1 text-red-600 shadow">Del</button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={12} className="px-3 py-6 text-center text-gray-400">ไม่มีข้อมูล</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="mt-4 text-xs text-gray-500">
          * ข้อความอ้างอิงสำหรับ Deploy: โค้ดนี้สามารถนำไป deploy บนบริการฟรี เช่น Vercel หรือ Netlify เพื่อสร้างลิงก์เว็บไซต์ที่เข้าถึงได้เลย โดยต้องสร้างโปรเจ็กต์ React (Vite/CRA) แล้วนำไฟล์นี้ไปวางใน <code>src/App.tsx</code> จากนั้น push ขึ้น GitHub และเชื่อมกับ Vercel หรือ Netlify เพื่อสร้างลิงก์ถาวรให้ผู้ใช้เข้าระบบด้วยรหัสพนักงานได้ทันที<br/>
          * ข้อมูลถูกเก็บบนเบราว์เซอร์เครื่องคุณ (localStorage). หากต้องย้ายเครื่อง ให้ Export CSV แล้ว Import ที่เครื่องใหม่<br />
          * ระบบ Login นี้เป็นแบบ local (ทดลองใช้) – ไม่มีการเข้ารหัสขั้นสูง แนะนำใช้ในเครื่องภายในเท่านั้น
        </p>
      </div>

      <ChangePwdModal open={pwdOpen} onClose={() => setPwdOpen(false)} session={session} />
      <DeployHelpModal open={deployOpen} onClose={() => setDeployOpen(false)} />
    </div>
  );
}
