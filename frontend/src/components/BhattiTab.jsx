import React, { useEffect, useState } from "react";
import {
  Scale,
  UserPlus,
  Flame,
  Download,
  Search,
  Clock,
  Printer,
  MessageCircle,
  Trash2,
  Users,
  Truck,
  IndianRupee,
} from "lucide-react";
import { apiFetch, money } from "../utils";
import { Card, MetricCard, Modal, Drawer, inputCls, labelCls, btnPrimary, btnSec } from "./UI";

export default function BhattiTab({ t, notify, confirmAction, onPrint, onUnauthorized }) {
  const L = t.bhatti;
  const [state, setState] = useState(null);
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [pendingOnly, setPendingOnly] = useState(false);

  const [farmerModal, setFarmerModal] = useState(false);
  const [gudModal, setGudModal] = useState(false);
  const [drawerFarmerId, setDrawerFarmerId] = useState(null);

  const [fName, setFName] = useState("");
  const [fPhone, setFPhone] = useState("");

  const [tFarmerId, setTFarmerId] = useState("");
  const [tDateTime, setTDateTime] = useState("");
  const [tNo, setTNo] = useState("");
  const [tGross, setTGross] = useState("");
  const [tTare, setTTare] = useState("");
  const [tCut, setTCut] = useState("");
  const [tRate, setTRate] = useState("");

  const todayIso = new Date().toISOString().slice(0, 10);
  const [gDate, setGDate] = useState(todayIso);
  const [gQuality, setGQuality] = useState("Desi");
  const [b5, setB5] = useState("");
  const [b10, setB10] = useState("");
  const [b12, setB12] = useState("");
  const [b20, setB20] = useState("");
  const [s5, setS5] = useState("");
  const [s10, setS10] = useState("");
  const [s12, setS12] = useState("");
  const [s20, setS20] = useState("");
  const [gLooseSold, setGLooseSold] = useState("");
  const [gRate, setGRate] = useState("");
  const [gNote, setGNote] = useState("");

  const [pendingTares, setPendingTares] = useState({});
  const [payAmt, setPayAmt] = useState("");
  const [payDate, setPayDate] = useState(todayIso);
  const [payNote, setPayNote] = useState("");

  async function load(q = search, df = dateFrom, dt = dateTo) {
    try {
      const p = new URLSearchParams();
      if (q.trim()) p.set("q", q.trim());
      if (df) p.set("date_from", df);
      if (dt) p.set("date_to", dt);
      const qs = p.toString();
      const data = await apiFetch(qs ? `/api/bhatti?${qs}` : "/api/bhatti");
      setState(data);
      if (!tDateTime) setTDateTime(data.now_local);
      if (!tRate) setTRate(String(data.ongoing_rate));
      if (!tFarmerId && data.all_farmers?.length) setTFarmerId(String(data.all_farmers[0].id));
    } catch (ex) {
      if (ex.status === 401) onUnauthorized();
      else notify(ex.message, "err");
    }
  }

  useEffect(() => {
    load(search, dateFrom, dateTo);
  }, [search, dateFrom, dateTo]);

  const activeFarmer = state?.farmers.find((f) => f.id === drawerFarmerId) || null;

  async function handleAddFarmer(e) {
    e.preventDefault();
    try {
      const res = await apiFetch("/api/farmers", {
        method: "POST",
        body: JSON.stringify({ name: fName.trim(), phone: fPhone.trim() }),
      });
      setFName(""); setFPhone(""); setFarmerModal(false);
      setTFarmerId(String(res.id));
      notify(`Added farmer ${res.name}`);
      await load();
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleSaveTrolley(e) {
    e.preventDefault();
    try {
      await apiFetch("/api/trolleys", {
        method: "POST",
        body: JSON.stringify({
          farmer_id: Number(tFarmerId),
          entry_datetime: tDateTime,
          trolley_no: tNo.trim(),
          gross_weight: Number(tGross),
          tare_weight: tTare === "" ? null : Number(tTare),
          cut_weight: tCut === "" ? null : Number(tCut),
          rate: Number(tRate),
        }),
      });
      setTNo(""); setTGross(""); setTTare(""); setTCut("");
      notify("Trolley entry saved");
      await load();
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleCompleteTare(trId, fallbackTare) {
    const val = pendingTares[trId] ?? fallbackTare ?? "";
    if (val === "" || Number(val) < 0) return notify("Enter valid empty weight", "err");
    try {
      await apiFetch(`/api/trolleys/${trId}/tare`, {
        method: "PATCH",
        body: JSON.stringify({ tare_weight: Number(val) }),
      });
      notify("Empty weight saved");
      await load();
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleDeleteTrolley(trId) {
    if (!(await confirmAction("Delete this trolley entry?"))) return;
    await apiFetch(`/api/trolleys/${trId}`, { method: "DELETE" });
    notify("Trolley deleted");
    await load();
  }

  async function handleDeleteFarmer(f) {
    if (!(await confirmAction(`Delete farmer ${f.name} and all records?`))) return;
    await apiFetch(`/api/farmers/${f.id}`, { method: "DELETE" });
    setDrawerFarmerId(null);
    notify(`Deleted ${f.name}`);
    await load();
  }

  async function handleAddPayment(e) {
    e.preventDefault();
    try {
      await apiFetch("/api/farmer-payments", {
        method: "POST",
        body: JSON.stringify({
          farmer_id: activeFarmer.id,
          amount: Number(payAmt),
          paid_date: payDate,
          note: payNote.trim(),
        }),
      });
      setPayAmt(""); setPayNote("");
      notify("Payment recorded");
      await load();
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleAddGud(e) {
    e.preventDefault();
    try {
      await apiFetch("/api/gud-production", {
        method: "POST",
        body: JSON.stringify({
          prod_date: gDate,
          quality: gQuality,
          bheli_5kg: Number(b5 || 0),
          bheli_10kg: Number(b10 || 0),
          bheli_12kg: Number(b12 || 0),
          bheli_20kg: Number(b20 || 0),
          sold_5kg: Number(s5 || 0),
          sold_10kg: Number(s10 || 0),
          sold_12kg: Number(s12 || 0),
          sold_20kg: Number(s20 || 0),
          gud_sold_qtl: Number(gLooseSold || 0),
          sale_rate: Number(gRate || 0),
          note: gNote.trim(),
        }),
      });
      setB5(""); setB10(""); setB12(""); setB20(""); setS5(""); setS10(""); setS12(""); setS20(""); setGLooseSold(""); setGNote("");
      setGudModal(false);
      notify("Jaggery entry saved");
      await load();
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleDeleteGud(id) {
    if (!(await confirmAction("Delete this Gud entry?"))) return;
    await apiFetch(`/api/gud-production/${id}`, { method: "DELETE" });
    notify("Gud entry deleted");
    await load();
  }

  function shareWhatsApp(f, tr) {
    const digits = String(f.phone || "").replace(/\D/g, "");
    const phone = digits.length === 10 ? "91" + digits : digits;
    const msg = [
      `*गुड़ भट्टी तौल पर्ची*`,
      `किसान: ${f.name}`,
      `तारीख: ${tr.entry_datetime.replace("T", " ")}`,
      `भरा: ${Number(tr.gross_weight).toFixed(2)} Qtl | खाली: ${Number(tr.tare_weight).toFixed(2)} Qtl`,
      `कटौती: -${Number(tr.cut_1pct).toFixed(3)} Qtl`,
      `*अंतिम वजन: ${Number(tr.net_weight).toFixed(3)} Qtl*`,
      `रेट: ${money(tr.rate)}/Qtl`,
      `*कुल राशि: ${money(tr.total_amount)}*`,
    ].join("\n");
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, "_blank");
  }

  if (!state) {
    return <Card className="h-40 animate-pulse bg-[#f0ece3]/60 dark:bg-[#24201b]" />;
  }

  const s = state.summary;
  const ps = state.production_summary;

  // Flat list of pending trolleys for the Live Weighbridge Queue
  const pendingQueue = state.farmers.flatMap((f) =>
    f.trolleys
      .filter((tr) => tr.status === "pending")
      .map((tr) => ({ farmer: f, trolley: tr }))
  );

  const visibleFarmers = pendingOnly
    ? state.farmers.map((f) => ({ ...f, trolleys: f.trolleys.filter((tr) => tr.status === "pending") })).filter((f) => f.trolleys.length > 0)
    : state.farmers;

  const grossN = parseFloat(tGross);
  const tareN = tTare === "" ? null : parseFloat(tTare);
  const cutN = tCut === "" ? null : parseFloat(tCut);
  const rateN = parseFloat(tRate) || 0;
  let trolleyPreview = "Enter Full Weight (and Empty Weight when ready).";
  if (!isNaN(grossN) && grossN > 0) {
    if (tareN === null || isNaN(tareN)) {
      trolleyPreview = `Full: ${grossN.toFixed(2)} Qtl • Empty Weight pending (saves to queue).`;
    } else if (grossN < tareN) {
      trolleyPreview = "Empty weight cannot exceed Full weight!";
    } else {
      const diff = grossN - tareN;
      const cut = cutN !== null && !isNaN(cutN) ? Math.max(0, Math.min(diff, cutN)) : diff * 0.01;
      const net = diff - cut;
      const cutLabel = cutN !== null && !isNaN(cutN) ? "Manual Cut" : "1% Cut";
      trolleyPreview = `Diff: ${diff.toFixed(2)} • ${cutLabel}: -${cut.toFixed(3)} • Net: ${net.toFixed(3)} Qtl = ${money(net * rateN)}`;
    }
  }

  const madeKg =
    (parseInt(b5 || "0", 10) || 0) * 5 +
    (parseInt(b10 || "0", 10) || 0) * 10 +
    (parseInt(b12 || "0", 10) || 0) * 12 +
    (parseInt(b20 || "0", 10) || 0) * 20;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard label={L.totalFarmers} value={s.total_farmers} icon={Users} />
        <MetricCard label={L.totalTrolleys} value={s.total_trolleys} sub={`${s.pending_trolleys} pending`} icon={Truck} />
        <MetricCard label={L.netCane} value={`${s.total_net_weight.toFixed(2)} Qtl`} icon={Scale} />
        <MetricCard label={L.farmerBal} value={money(s.total_balance)} icon={IndianRupee} tone="amber" />
      </div>

      {/* Live Weighbridge Split-Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <Card className="lg:col-span-3">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-sm flex items-center gap-1.5">
              <Scale className="w-4 h-4 text-[#9a4d12]" /> {L.weighTitle}
            </h3>
            <button type="button" onClick={() => setFarmerModal(true)} className={btnSec}>
              <UserPlus className="w-3.5 h-3.5" /> {L.addFarmer}
            </button>
          </div>
          <form onSubmit={handleSaveTrolley} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2">
                <label className={labelCls}>Farmer *</label>
                <select className={inputCls} value={tFarmerId} onChange={(e) => setTFarmerId(e.target.value)} required>
                  {!state.all_farmers?.length && <option value="">-- Add a farmer first --</option>}
                  {state.all_farmers?.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.phone})</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Date & Time *</label>
                <input type="datetime-local" className={inputCls} value={tDateTime} onChange={(e) => setTDateTime(e.target.value)} required />
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div><label className={labelCls}>Full (Qtl) *</label><input type="number" step="0.01" min="0" className={inputCls} value={tGross} onChange={(e) => setTGross(e.target.value)} placeholder="45.5" required /></div>
              <div><label className={labelCls}>Empty (Opt.)</label><input type="number" step="0.01" min="0" className={inputCls} value={tTare} onChange={(e) => setTTare(e.target.value)} placeholder="12.0" /></div>
              <div><label className={labelCls}>Minus / Cut (Qtl)</label><input type="number" step="0.001" min="0" className={inputCls} value={tCut} onChange={(e) => setTCut(e.target.value)} placeholder="Auto 1%" /></div>
              <div><label className={labelCls}>Rate (₹/Qtl) *</label><input type="number" step="0.01" min="0" className={inputCls} value={tRate} onChange={(e) => setTRate(e.target.value)} required /></div>
              <div><label className={labelCls}>Trolley No.</label><input className={inputCls} value={tNo} onChange={(e) => setTNo(e.target.value)} placeholder="T-01" /></div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-xs font-semibold text-[#78716c] dark:text-[#a8a29e] tabular-nums">{trolleyPreview}</span>
              <button type="submit" className={btnPrimary}>{L.saveTrolley}</button>
            </div>
          </form>
        </Card>

        <Card className="lg:col-span-2 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-bold text-sm flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-amber-600" /> {L.pendingQueue}
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 text-xs font-bold">
                {pendingQueue.length}
              </span>
            </div>
            {!pendingQueue.length ? (
              <p className="text-xs text-[#78716c] py-6 text-center">{L.noPending}</p>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {pendingQueue.map(({ farmer, trolley }) => (
                  <div
                    key={trolley.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#faf8f4] dark:bg-[#24201b] border border-[#e6e0d4] dark:border-[#2e2923] text-xs"
                  >
                    <div>
                      <div className="font-bold">{farmer.name} {trolley.trolley_no ? `(${trolley.trolley_no})` : ""}</div>
                      <div className="text-[11px] text-[#78716c]">Full: {Number(trolley.gross_weight).toFixed(2)} Qtl</div>
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        step="0.01"
                        className="w-20 px-2 py-1 rounded border border-[#d6cfc2] dark:border-[#3a342c] text-xs bg-white dark:bg-[#12100e]"
                        placeholder="Empty"
                        value={pendingTares[trolley.id] ?? farmer.last_tare ?? ""}
                        onChange={(e) => setPendingTares({ ...pendingTares, [trolley.id]: e.target.value })}
                      />
                      <button onClick={() => handleCompleteTare(trolley.id, farmer.last_tare)} className={btnPrimary}>
                        {L.saveEmpty}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Filter & Date-wise Calendar Actions */}
      <Card className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-center">
        <div className="relative sm:col-span-2">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#78716c]" />
          <input className={`${inputCls} pl-8`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L.searchPh} />
        </div>
        <input
          type="date"
          className={inputCls}
          title="From Date (Calendar)"
          value={dateFrom}
          onChange={(e) => {
            const val = e.target.value;
            setDateFrom(val);
            if (val) setGDate(val);
          }}
        />
        <input
          type="date"
          className={inputCls}
          title="To Date (Calendar)"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
        />
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => {
              const isToday = dateFrom === todayIso && dateTo === todayIso;
              if (isToday) {
                setDateFrom("");
                setDateTo("");
              } else {
                setDateFrom(todayIso);
                setDateTo(todayIso);
                setGDate(todayIso);
              }
            }}
            className={dateFrom === todayIso && dateTo === todayIso ? "flex-1 px-2 py-2 rounded-lg text-xs font-semibold bg-[#9a4d12] text-white cursor-pointer" : `${btnSec} flex-1`}
          >
            {dateFrom === todayIso && dateTo === todayIso ? "All Dates" : "Today"}
          </button>
        </div>
        <div className="flex gap-1.5">
          <button
            onClick={() => setPendingOnly((p) => !p)}
            className={pendingOnly ? "flex-1 px-2 py-2 rounded-lg text-xs font-semibold bg-amber-600 text-white cursor-pointer" : `${btnSec} flex-1`}
          >
            {L.pendingBtn(s.pending_trolleys)}
          </button>
          <a href="/api/bhatti/export.csv" className={btnSec} title={L.exportCsv}>
            <Download className="w-3.5 h-3.5" />
          </a>
        </div>
      </Card>

      {/* Farmers Summary Table */}
      <Card className="p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm tabular-nums">
            <thead>
              <tr className="bg-[#faf8f4] dark:bg-[#24201b] text-[#78716c] dark:text-[#a8a29e] border-b border-[#e6e0d4] dark:border-[#2e2923]">
                <th className="py-2.5 px-3 font-semibold">{L.farmerCol}</th>
                <th className="py-2.5 px-3 font-semibold">{L.trolleysCol}</th>
                <th className="py-2.5 px-3 font-semibold">{L.netCaneCol}</th>
                <th className="py-2.5 px-3 font-semibold">{L.payableCol}</th>
                <th className="py-2.5 px-3 font-semibold">{L.balCol}</th>
                <th className="py-2.5 px-3 font-semibold text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e6e0d4] dark:divide-[#2e2923]">
              {!visibleFarmers.length ? (
                <tr><td colSpan="6" className="py-8 text-center text-[#78716c]">{pendingOnly ? L.noPending : L.noFarmers}</td></tr>
              ) : (
                visibleFarmers.map((f) => (
                  <tr key={f.id} className="hover:bg-[#faf8f4] dark:hover:bg-[#24201b]/60">
                    <td className="py-2.5 px-3">
                      <div className="font-semibold">{f.name}</div>
                      <div className="text-[11px] text-[#78716c]">{f.phone}</div>
                    </td>
                    <td className="py-2.5 px-3">{f.trolley_count}</td>
                    <td className="py-2.5 px-3">{f.total_net_weight.toFixed(2)} Qtl</td>
                    <td className="py-2.5 px-3">{money(f.total_payable)}</td>
                    <td className="py-2.5 px-3">
                      <span className={`font-bold ${f.balance > 0 ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}`}>
                        {money(f.balance)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button onClick={() => setDrawerFarmerId(f.id)} className={btnSec}>Open</button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Jaggery (गुड़) & Bheli Section */}
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-sm">{L.gudSection}</h3>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
              Today: {ps.today_total_kg} kg ({ps.today_total_qtl} Qtl) • {ps.today_recovery_pct}%
            </span>
            <button onClick={() => setGudModal(true)} className={btnPrimary}>
              <Flame className="w-3.5 h-3.5" /> {L.logGud}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <MetricCard label={L.totalMade} value={`${ps.total_gud_produced_qtl} Qtl`} sub={`Recovery: ${ps.overall_recovery_pct}%`} />
          <MetricCard label={L.godownStock} value={`${ps.gud_stock_qtl} Qtl`} sub={`5kg:${ps.stock_bheli_5kg} • 10kg:${ps.stock_bheli_10kg} • 12kg:${ps.stock_bheli_12kg ?? 0} • 20kg:${ps.stock_bheli_20kg}`} />
          <MetricCard label={L.gudSales} value={money(ps.total_gud_sales)} sub={`Sold: ${ps.total_gud_sold_qtl} Qtl`} />
          <MetricCard label={L.todayBhelis} value={`${ps.today_bheli_5kg + ps.today_bheli_10kg + (ps.today_bheli_12kg ?? 0) + ps.today_bheli_20kg} pcs`} sub={`5kg:${ps.today_bheli_5kg} • 10kg:${ps.today_bheli_10kg} • 12kg:${ps.today_bheli_12kg ?? 0} • 20kg:${ps.today_bheli_20kg}`} />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left tabular-nums">
            <thead>
              <tr className="border-b border-[#e6e0d4] dark:border-[#2e2923] text-[#78716c]">
                <th className="py-2">Date</th><th>Quality</th><th>5 kg</th><th>10 kg</th><th>12 kg</th><th>20 kg</th><th>Total Made</th><th>Sold</th><th>Sales</th><th></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e6e0d4] dark:divide-[#2e2923]">
              {!state.production.length ? (
                <tr><td colSpan="10" className="py-6 text-center text-[#78716c]">No Gud entries yet.</td></tr>
              ) : (
                state.production.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2">{p.prod_date}</td>
                    <td className="py-2"><span className="px-1.5 py-0.5 rounded bg-[#f0ece3] dark:bg-[#29241e] font-semibold">{p.quality}</span></td>
                    <td className="py-2">{p.bheli_5kg} ({p.bheli_5kg * 5}kg)</td>
                    <td className="py-2">{p.bheli_10kg} ({p.bheli_10kg * 10}kg)</td>
                    <td className="py-2">{p.bheli_12kg ?? 0} ({(p.bheli_12kg ?? 0) * 12}kg)</td>
                    <td className="py-2">{p.bheli_20kg} ({p.bheli_20kg * 20}kg)</td>
                    <td className="py-2 font-bold">{p.total_kg} kg</td>
                    <td className="py-2">{p.gud_sold_qtl} Qtl</td>
                    <td className="py-2 font-bold">{money(p.total_sale_amount)}</td>
                    <td className="py-2 text-right">
                      <button onClick={() => handleDeleteGud(p.id)} className="text-red-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modals */}
      <Modal open={farmerModal} onClose={() => setFarmerModal(false)} title={L.addFarmer}>
        <form onSubmit={handleAddFarmer} className="space-y-3">
          <div><label className={labelCls}>Farmer Name *</label><input className={inputCls} value={fName} onChange={(e) => setFName(e.target.value)} placeholder="Harpal Singh" required /></div>
          <div><label className={labelCls}>Phone Number *</label><input className={inputCls} value={fPhone} onChange={(e) => setFPhone(e.target.value)} placeholder="9876543210" required /></div>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setFarmerModal(false)} className={btnSec}>Cancel</button><button type="submit" className={btnPrimary}>Save</button></div>
        </form>
      </Modal>

      <Modal open={gudModal} onClose={() => setGudModal(false)} title={L.logGud} maxWidth="max-w-xl">
        <form onSubmit={handleAddGud} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className={labelCls}>Date</label><input type="date" className={inputCls} value={gDate} onChange={(e) => setGDate(e.target.value)} required /></div>
            <div>
              <label className={labelCls}>Quality / Grade</label>
              <select className={inputCls} value={gQuality} onChange={(e) => setGQuality(e.target.value)}>
                <option value="Desi">Desi (देसी)</option><option value="Chakku">Chakku (चक्कू)</option><option value="Shakkar">Shakkar (शक्कर)</option><option value="Other">Other</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div><label className={labelCls}>Made: 5 kg</label><input type="number" min="0" className={inputCls} value={b5} onChange={(e) => setB5(e.target.value)} placeholder="0" /></div>
            <div><label className={labelCls}>Made: 10 kg</label><input type="number" min="0" className={inputCls} value={b10} onChange={(e) => setB10(e.target.value)} placeholder="0" /></div>
            <div><label className={labelCls}>Made: 12 kg</label><input type="number" min="0" className={inputCls} value={b12} onChange={(e) => setB12(e.target.value)} placeholder="0" /></div>
            <div><label className={labelCls}>Made: 20 kg</label><input type="number" min="0" className={inputCls} value={b20} onChange={(e) => setB20(e.target.value)} placeholder="0" /></div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div><label className={labelCls}>Sold: 5 kg</label><input type="number" min="0" className={inputCls} value={s5} onChange={(e) => setS5(e.target.value)} placeholder="0" /></div>
            <div><label className={labelCls}>Sold: 10 kg</label><input type="number" min="0" className={inputCls} value={s10} onChange={(e) => setS10(e.target.value)} placeholder="0" /></div>
            <div><label className={labelCls}>Sold: 12 kg</label><input type="number" min="0" className={inputCls} value={s12} onChange={(e) => setS12(e.target.value)} placeholder="0" /></div>
            <div><label className={labelCls}>Sold: 20 kg</label><input type="number" min="0" className={inputCls} value={s20} onChange={(e) => setS20(e.target.value)} placeholder="0" /></div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div><label className={labelCls}>Loose Sold (Qtl)</label><input type="number" min="0" step="0.01" className={inputCls} value={gLooseSold} onChange={(e) => setGLooseSold(e.target.value)} placeholder="0" /></div>
            <div><label className={labelCls}>Sale Rate (₹/Qtl)</label><input type="number" min="0" className={inputCls} value={gRate} onChange={(e) => setGRate(e.target.value)} placeholder="4200" /></div>
            <div><label className={labelCls}>Note</label><input className={inputCls} value={gNote} onChange={(e) => setGNote(e.target.value)} placeholder="Mandi" /></div>
          </div>
          <div className="p-2.5 rounded-lg bg-[#fefaf2] dark:bg-amber-900/15 border border-[#ead9b7] dark:border-amber-800/40 text-xs font-semibold tabular-nums">
            Total Made: {madeKg} kg ({(madeKg / 100).toFixed(2)} Qtl)
          </div>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setGudModal(false)} className={btnSec}>Cancel</button><button type="submit" className={btnPrimary}>Save Entry</button></div>
        </form>
      </Modal>

      {/* Farmer Detail Drawer */}
      <Drawer
        open={Boolean(activeFarmer)}
        onClose={() => setDrawerFarmerId(null)}
        title={activeFarmer?.name || ""}
        subtitle={activeFarmer ? `${activeFarmer.phone} • ${activeFarmer.trolley_count} Trolleys • Net: ${activeFarmer.total_net_weight.toFixed(2)} Qtl` : ""}
      >
        {activeFarmer && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-2.5">
              <MetricCard label={L.payableCol} value={money(activeFarmer.total_payable)} />
              <MetricCard label="Paid" value={money(activeFarmer.total_paid)} tone="green" />
              <MetricCard label={L.balCol} value={money(activeFarmer.balance)} tone="amber" />
            </div>

            <div className="flex justify-between items-center">
              <button onClick={() => onPrint({ type: "statement", farmer: activeFarmer })} className={btnSec}>
                <Printer className="w-3.5 h-3.5" /> {L.statement}
              </button>
              <button onClick={() => handleDeleteFarmer(activeFarmer)} className="text-xs font-semibold text-red-600 hover:underline cursor-pointer">
                {L.deleteFarmer}
              </button>
            </div>

            <div className="pt-4 border-t border-[#e6e0d4] dark:border-[#2e2923]">
              <h3 className="font-bold text-sm mb-2">{L.trolleysCol}</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left tabular-nums">
                  <thead>
                    <tr className="border-b border-[#e6e0d4] dark:border-[#2e2923] text-[#78716c]">
                      <th className="py-1.5">Date</th><th>Full</th><th>Empty</th><th>Net</th><th>Total</th><th></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e6e0d4] dark:divide-[#2e2923]">
                    {activeFarmer.trolleys.map((tr) => (
                      <tr key={tr.id}>
                        <td className="py-2">{tr.entry_datetime.replace("T", " ")}</td>
                        <td className="py-2">{Number(tr.gross_weight).toFixed(2)}</td>
                        <td className="py-2">
                          {tr.status === "pending" ? (
                            <div className="flex gap-1">
                              <input
                                type="number"
                                step="0.01"
                                className="w-20 px-2 py-1 rounded border border-[#d6cfc2] dark:border-[#3a342c] text-xs"
                                placeholder="Empty"
                                value={pendingTares[tr.id] ?? activeFarmer.last_tare ?? ""}
                                onChange={(e) => setPendingTares({ ...pendingTares, [tr.id]: e.target.value })}
                              />
                              <button onClick={() => handleCompleteTare(tr.id, activeFarmer.last_tare)} className={btnPrimary}>{L.saveEmpty}</button>
                            </div>
                          ) : (
                            Number(tr.tare_weight).toFixed(2)
                          )}
                        </td>
                        <td className="py-2 font-bold">{tr.net_weight != null ? `${Number(tr.net_weight).toFixed(2)} Qtl` : "Pending"}</td>
                        <td className="py-2 font-bold">{tr.total_amount != null ? money(tr.total_amount) : "—"}</td>
                        <td className="py-2 text-right">
                          <div className="inline-flex gap-1">
                            {tr.status === "completed" && (
                              <>
                                <button onClick={() => onPrint({ type: "parchi", farmer: activeFarmer, trolley: tr })} className="p-1.5 rounded bg-[#f0ece3] dark:bg-[#29241e] cursor-pointer" title="Print Parchi"><Printer className="w-3.5 h-3.5" /></button>
                                <button onClick={() => shareWhatsApp(activeFarmer, tr)} className="p-1.5 rounded bg-emerald-700 text-white cursor-pointer" title="WhatsApp"><MessageCircle className="w-3.5 h-3.5" /></button>
                              </>
                            )}
                            <button onClick={() => handleDeleteTrolley(tr.id)} className="p-1.5 rounded text-red-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="pt-4 border-t border-[#e6e0d4] dark:border-[#2e2923]">
              <h3 className="font-bold text-sm mb-2">{L.recordPay}</h3>
              <form onSubmit={handleAddPayment} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end mb-3">
                <div><label className={labelCls}>Amount (₹)</label><input type="number" min="1" className={inputCls} value={payAmt} onChange={(e) => setPayAmt(e.target.value)} required /></div>
                <div><label className={labelCls}>Date</label><input type="date" className={inputCls} value={payDate} onChange={(e) => setPayDate(e.target.value)} required /></div>
                <div><label className={labelCls}>Note</label><input className={inputCls} value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Cash / UPI" /></div>
                <button type="submit" className="px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-700 text-white cursor-pointer">{L.savePay}</button>
              </form>
              <table className="w-full text-xs text-left">
                <thead><tr className="border-b border-[#e6e0d4] dark:border-[#2e2923] text-[#78716c]"><th className="py-1.5">Date</th><th>Amount</th><th>Note</th></tr></thead>
                <tbody className="divide-y divide-[#e6e0d4] dark:divide-[#2e2923]">
                  {activeFarmer.payments.map((p) => (
                    <tr key={p.id}><td className="py-1.5">{p.paid_date}</td><td className="font-bold">{money(p.amount)}</td><td>{p.note || "—"}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
