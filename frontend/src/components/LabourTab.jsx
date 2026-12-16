import React, { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CheckCheck,
  UserPlus,
  Search,
  Lock,
  Unlock,
  Printer,
  Trash2,
  Users,
  Wallet,
  Award,
  IndianRupee,
} from "lucide-react";
import { apiFetch, money } from "../utils";
import { Card, MetricCard, Modal, Drawer, inputCls, labelCls, btnPrimary, btnSec } from "./UI";

export default function LabourTab({ t, notify, confirmAction, onPrint, onUnauthorized }) {
  const L = t.labour;
  const [state, setState] = useState(null);
  const [weekParam, setWeekParam] = useState(null);
  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [drawerWorkerId, setDrawerWorkerId] = useState(null);

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [nick, setNick] = useState("");
  const [phone, setPhone] = useState("");
  const [rate, setRate] = useState("");

  const [editRate, setEditRate] = useState("");
  const [advAmount, setAdvAmount] = useState("");
  const [advDate, setAdvDate] = useState("");
  const [advNote, setAdvNote] = useState("");

  async function load(w = weekParam) {
    try {
      const url = w ? `/api/dashboard?week=${encodeURIComponent(w)}` : "/api/dashboard";
      const data = await apiFetch(url);
      setState(data);
      setWeekParam(data.week_start);
    } catch (ex) {
      if (ex.status === 401) onUnauthorized();
      else notify(ex.message, "err");
    }
  }

  useEffect(() => {
    load(null);
  }, []);

  const activeWorker = state?.workers.find((w) => w.id === drawerWorkerId) || null;

  useEffect(() => {
    if (activeWorker) {
      setEditRate(String(activeWorker.daily_rate));
      setAdvDate(state?.today || new Date().toISOString().slice(0, 10));
    }
  }, [drawerWorkerId, activeWorker?.daily_rate]);

  async function markDay(workerId, workDate, status) {
    setState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        workers: prev.workers.map((w) =>
          w.id !== workerId
            ? w
            : { ...w, days: w.days.map((d) => (d.date === workDate ? { ...d, status: status || null } : d)) }
        ),
      };
    });
    try {
      await apiFetch("/api/attendance", {
        method: "POST",
        body: JSON.stringify({ worker_id: workerId, work_date: workDate, status }),
      });
      await load(weekParam);
    } catch (ex) {
      notify(ex.message, "err");
      await load(weekParam);
    }
  }

  async function handleMarkAllToday() {
    try {
      const res = await apiFetch("/api/attendance/mark-all-present", {
        method: "POST",
        body: JSON.stringify({ work_date: state.today }),
      });
      notify(`Marked ${res.marked} present today`);
      await load(null);
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleAddWorker(e) {
    e.preventDefault();
    try {
      await apiFetch("/api/workers", {
        method: "POST",
        body: JSON.stringify({
          worker_code: code.trim(),
          name: name.trim(),
          father_or_nick: nick.trim(),
          phone: phone.trim(),
          daily_rate: Number(rate),
        }),
      });
      setCode(""); setName(""); setNick(""); setPhone(""); setRate("");
      setAddOpen(false);
      notify("Labour added");
      await load(weekParam);
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleToggleLock(w) {
    try {
      await apiFetch("/api/weeks/lock", {
        method: "POST",
        body: JSON.stringify({ worker_id: w.id, week_start: state.week_start, locked: !w.week_locked }),
      });
      notify(w.week_locked ? "Week unlocked" : "Week locked as paid");
      await load(weekParam);
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleUpdateRate(w) {
    try {
      await apiFetch(`/api/workers/${w.id}/rate`, {
        method: "PATCH",
        body: JSON.stringify({ daily_rate: Number(editRate), update_week: true, week: state.week_start }),
      });
      notify("Rate updated");
      await load(weekParam);
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleDeleteWorker(w) {
    if (!(await confirmAction(`Delete ${w.name} and all attendance records?`))) return;
    try {
      await apiFetch(`/api/workers/${w.id}`, { method: "DELETE" });
      setDrawerWorkerId(null);
      notify(`Deleted ${w.name}`);
      await load(weekParam);
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleAddAdvance(e) {
    e.preventDefault();
    try {
      await apiFetch("/api/labour-payments", {
        method: "POST",
        body: JSON.stringify({
          worker_id: activeWorker.id,
          amount: Number(advAmount),
          paid_date: advDate,
          note: advNote.trim(),
        }),
      });
      setAdvAmount(""); setAdvNote("");
      notify("Advance recorded");
      await load(weekParam);
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleDeleteAdvance(payId) {
    if (!(await confirmAction("Delete this advance entry?"))) return;
    try {
      await apiFetch(`/api/labour-payments/${payId}`, { method: "DELETE" });
      notify("Advance deleted");
      await load(weekParam);
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  if (!state) {
    return <Card className="h-40 animate-pulse bg-[#f0ece3]/60 dark:bg-[#24201b]" />;
  }

  const s = state.summary;
  const q = search.trim().toLowerCase();
  const filtered = q
    ? state.workers.filter(
        (w) =>
          w.name.toLowerCase().includes(q) ||
          w.worker_code.toLowerCase().includes(q) ||
          w.phone.toLowerCase().includes(q) ||
          w.father_or_nick.toLowerCase().includes(q)
      )
    : state.workers;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard label={L.totalWorkers} value={s.total_workers} icon={Users} />
        <MetricCard label={L.weeklyPayroll} value={money(s.total_weekly_payout)} icon={IndianRupee} />
        <MetricCard label={L.monthlyEligible} value={`${s.eligible_workers} / ${s.total_workers}`} icon={Award} tone="green" />
        <MetricCard label={L.advancesPaid} value={money(s.total_advance_paid)} icon={Wallet} tone="amber" />
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => load(state.prev_week)} className={btnSec}>
            <ChevronLeft className="w-3.5 h-3.5" /> {L.prev}
          </button>
          <button onClick={() => load(null)} className={btnSec}>{L.thisWeek}</button>
          <button onClick={() => load(state.next_week)} className={btnSec}>
            {L.next} <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleMarkAllToday}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-700 text-white hover:opacity-90 cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5" /> {L.markAll}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-52">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#78716c]" />
            <input className={`${inputCls} pl-8`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L.searchPh} />
          </div>
          <button onClick={() => setAddOpen(true)} className={btnPrimary}>
            <UserPlus className="w-3.5 h-3.5" /> {L.addBtn}
          </button>
        </div>
      </Card>

      <div className="text-xs text-[#78716c] dark:text-[#a8a29e] px-1">
        <strong className="text-[#1c1917] dark:text-[#f5f2eb]">{state.week_start}</strong> →{" "}
        <strong className="text-[#1c1917] dark:text-[#f5f2eb]">{state.week_end}</strong> • {state.month}
      </div>

      <Card className="p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm tabular-nums">
            <thead>
              <tr className="bg-[#faf8f4] dark:bg-[#24201b] text-[#78716c] dark:text-[#a8a29e] border-b border-[#e6e0d4] dark:border-[#2e2923]">
                <th className="py-2.5 px-3 font-semibold">{L.workerCol}</th>
                <th className="py-2.5 px-3 font-semibold">{L.todayCol} ({state.today.slice(5)})</th>
                <th className="py-2.5 px-3 font-semibold">{L.weekPayCol}</th>
                <th className="py-2.5 px-3 font-semibold">{L.monthCol}</th>
                <th className="py-2.5 px-3 font-semibold">{L.netCol}</th>
                <th className="py-2.5 px-3 font-semibold text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e6e0d4] dark:divide-[#2e2923]">
              {!filtered.length ? (
                <tr>
                  <td colSpan="6" className="py-8 text-center text-[#78716c]">
                    {state.workers.length ? L.noMatch : L.empty}
                  </td>
                </tr>
              ) : (
                filtered.map((w) => {
                  const todayRec = w.days.find((d) => d.date === state.today);
                  const todayStatus = todayRec?.status || null;
                  const m = w.monthly;
                  return (
                    <tr key={w.id} className="hover:bg-[#faf8f4] dark:hover:bg-[#24201b]/60">
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-[#f3ede2] dark:bg-[#2c241b] text-[#7c3d0e] dark:text-amber-400 text-[11px] font-bold">
                            {w.worker_code}
                          </span>
                          <span className="font-semibold">{w.name}</span>
                          {w.week_locked && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#f0ece3] dark:bg-[#29241e] text-[10px] font-bold">
                              {L.locked}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#78716c] mt-0.5">
                          {[w.father_or_nick, w.phone, `${money(w.daily_rate)}/d`].filter(Boolean).join(" • ")}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        {todayRec ? (
                          <div className="inline-flex gap-1">
                            {[
                              { k: "present", label: t.p, activeCls: "bg-emerald-100 text-emerald-800 border-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300" },
                              { k: "half", label: t.h, activeCls: "bg-amber-100 text-amber-800 border-amber-600 dark:bg-amber-900/40 dark:text-amber-300" },
                              { k: "absent", label: t.a, activeCls: "bg-red-100 text-red-800 border-red-600 dark:bg-red-900/40 dark:text-red-300" },
                            ].map((opt) => (
                              <button
                                key={opt.k}
                                disabled={w.week_locked}
                                onClick={() => markDay(w.id, state.today, todayStatus === opt.k ? "" : opt.k)}
                                className={`min-w-[34px] h-8 px-2 rounded-md text-xs font-bold border transition cursor-pointer disabled:opacity-40 ${
                                  todayStatus === opt.k
                                    ? opt.activeCls
                                    : "bg-[#f0ece3] dark:bg-[#29241e] border-transparent text-[#78716c]"
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#78716c]">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{money(w.weekly.total_pay)}</div>
                        <div className="text-[11px] text-[#78716c]">{w.weekly.effective_days} {L.days}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            m.eligible
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                              : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                          }`}
                        >
                          {m.eligible ? `${L.eligible} (${m.effective_days}d)` : `${m.effective_days}/${m.min_days_required}d`}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-bold">
                        {money(w.net_balance_payable)}
                        {w.total_advance > 0 && (
                          <div className="text-[10px] font-normal text-[#78716c]">Adv: {money(w.total_advance)}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button onClick={() => setDrawerWorkerId(w.id)} className={btnSec}>{L.open}</button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title={L.addBtn}>
        <form onSubmit={handleAddWorker} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className={labelCls}>Worker ID (Opt.)</label><input className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} placeholder="#01" /></div>
            <div><label className={labelCls}>{L.rate} *</label><input type="number" min="0" step="1" className={inputCls} value={rate} onChange={(e) => setRate(e.target.value)} placeholder="500" required /></div>
          </div>
          <div><label className={labelCls}>Name *</label><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ramesh Kumar" required /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className={labelCls}>Father / Nickname</label><input className={inputCls} value={nick} onChange={(e) => setNick(e.target.value)} placeholder="S/o Mohan" /></div>
            <div><label className={labelCls}>Phone (Opt.)</label><input className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9876543210" /></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddOpen(false)} className={btnSec}>Cancel</button>
            <button type="submit" className={btnPrimary}>Save</button>
          </div>
        </form>
      </Modal>

      <Drawer
        open={Boolean(activeWorker)}
        onClose={() => setDrawerWorkerId(null)}
        title={activeWorker ? `${activeWorker.worker_code} ${activeWorker.name}` : ""}
        subtitle={activeWorker ? [activeWorker.father_or_nick, activeWorker.phone, `${money(activeWorker.daily_rate)}/day`].filter(Boolean).join(" • ") : ""}
      >
        {activeWorker && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <MetricCard label={L.weekPayCol} value={money(activeWorker.weekly.total_pay)} />
              <MetricCard label="Month" value={money(activeWorker.monthly.total_pay)} />
              <MetricCard label={L.advancesPaid} value={money(activeWorker.total_advance)} tone="amber" />
              <MetricCard label={L.netCol} value={money(activeWorker.net_balance_payable)} tone="green" />
            </div>

            <div className="pt-4 border-t border-[#e6e0d4] dark:border-[#2e2923]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span className="text-xs font-bold">{state.week_start} → {state.week_end}</span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => handleToggleLock(activeWorker)}
                    className={activeWorker.week_locked ? "px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 text-white inline-flex items-center gap-1 cursor-pointer" : btnSec}
                  >
                    {activeWorker.week_locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                    {activeWorker.week_locked ? L.unlock : L.lockPaid}
                  </button>
                  <button onClick={() => onPrint({ type: "salary", worker: activeWorker })} className={btnSec}>
                    <Printer className="w-3.5 h-3.5" /> {L.slip}
                  </button>
                  <button
                    onClick={() => handleDeleteWorker(activeWorker)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-[#e6e0d4] dark:border-[#2e2923] text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> {L.delete}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {activeWorker.days.map((d) => (
                  <div
                    key={d.date}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border ${
                      d.date === state.today
                        ? "border-[#9a4d12] bg-[#fff7ed] dark:bg-amber-900/15"
                        : "border-[#e6e0d4] dark:border-[#2e2923] bg-[#faf8f4] dark:bg-[#24201b]"
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold">{t.daysMap[d.label] || d.label}</div>
                      <div className="text-[11px] text-[#78716c]">{d.day_num}</div>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 w-48">
                      {[
                        { k: "present", label: t.p, activeCls: "bg-emerald-100 text-emerald-800 border-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300" },
                        { k: "half", label: t.h, activeCls: "bg-amber-100 text-amber-800 border-amber-600 dark:bg-amber-900/40 dark:text-amber-300" },
                        { k: "absent", label: t.a, activeCls: "bg-red-100 text-red-800 border-red-600 dark:bg-red-900/40 dark:text-red-300" },
                      ].map((opt) => (
                        <button
                          key={opt.k}
                          disabled={activeWorker.week_locked}
                          onClick={() => markDay(activeWorker.id, d.date, d.status === opt.k ? "" : opt.k)}
                          className={`py-2 rounded-md text-xs font-bold border cursor-pointer disabled:opacity-40 ${
                            d.status === opt.k
                              ? opt.activeCls
                              : "bg-[#f0ece3] dark:bg-[#29241e] border-transparent text-[#78716c]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-2 mt-3">
                <label className="text-xs font-semibold text-[#78716c]">{L.rate}:</label>
                <input type="number" min="0" step="1" disabled={activeWorker.week_locked} value={editRate} onChange={(e) => setEditRate(e.target.value)} className={`${inputCls} w-28`} />
                <button disabled={activeWorker.week_locked} onClick={() => handleUpdateRate(activeWorker)} className={btnSec}>{L.updateRate}</button>
              </div>
            </div>

            <div className="pt-4 border-t border-[#e6e0d4] dark:border-[#2e2923]">
              <h3 className="font-bold text-sm mb-3">{L.recordAdv}</h3>
              <form onSubmit={handleAddAdvance} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end mb-3">
                <div><label className={labelCls}>Amount (₹)</label><input type="number" min="1" step="1" className={inputCls} value={advAmount} onChange={(e) => setAdvAmount(e.target.value)} required /></div>
                <div><label className={labelCls}>Date</label><input type="date" className={inputCls} value={advDate} onChange={(e) => setAdvDate(e.target.value)} required /></div>
                <div><label className={labelCls}>Note</label><input className={inputCls} value={advNote} onChange={(e) => setAdvNote(e.target.value)} placeholder="Kharcha" /></div>
                <button type="submit" className={btnPrimary}>{L.saveAdv}</button>
              </form>

              <table className="w-full text-xs text-left">
                <thead><tr className="border-b border-[#e6e0d4] dark:border-[#2e2923] text-[#78716c]"><th className="py-2">Date</th><th className="py-2">Amount</th><th className="py-2">Note</th><th className="py-2"></th></tr></thead>
                <tbody className="divide-y divide-[#e6e0d4] dark:divide-[#2e2923]">
                  {!activeWorker.advances.length ? (
                    <tr><td colSpan="4" className="py-3 text-[#78716c]">{L.noAdv}</td></tr>
                  ) : (
                    activeWorker.advances.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2">{a.paid_date}</td>
                        <td className="py-2 font-bold">{money(a.amount)}</td>
                        <td className="py-2">{a.note || "—"}</td>
                        <td className="py-2 text-right"><button onClick={() => handleDeleteAdvance(a.id)} className="text-red-600 hover:underline cursor-pointer">{L.delete}</button></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
