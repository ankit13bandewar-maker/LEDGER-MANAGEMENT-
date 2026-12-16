import React, { useEffect, useState } from "react";
import { Plus, Trash2, Receipt, Store } from "lucide-react";
import { apiFetch, money } from "../utils";
import { Card, MetricCard, Modal, Drawer, inputCls, labelCls, btnPrimary, btnSec } from "./UI";

export default function AccountsTab({ t, notify, confirmAction, onUnauthorized }) {
  const L = t.accounts;
  const [expenses, setExpenses] = useState(null);
  const [buyers, setBuyers] = useState(null);
  const [expOpen, setExpOpen] = useState(false);
  const [buyerOpen, setBuyerOpen] = useState(false);
  const [drawerBuyerId, setDrawerBuyerId] = useState(null);

  const today = new Date().toISOString().slice(0, 10);
  const [expDate, setExpDate] = useState(today);
  const [expCat, setExpCat] = useState("Fuel / Bagasse");
  const [expAmt, setExpAmt] = useState("");
  const [expNote, setExpNote] = useState("");

  const [bName, setBName] = useState("");
  const [bPhone, setBPhone] = useState("");

  const [saleDate, setSaleDate] = useState(today);
  const [saleQty, setSaleQty] = useState("");
  const [saleRate, setSaleRate] = useState("");
  const [saleNote, setSaleNote] = useState("");

  const [payDate, setPayDate] = useState(today);
  const [payAmt, setPayAmt] = useState("");
  const [payNote, setPayNote] = useState("");

  async function load() {
    try {
      const [e, b] = await Promise.all([apiFetch("/api/expenses"), apiFetch("/api/buyers")]);
      setExpenses(e);
      setBuyers(b);
    } catch (ex) {
      if (ex.status === 401) onUnauthorized();
      else notify(ex.message, "err");
    }
  }

  useEffect(() => {
    load();
  }, []);

  const activeBuyer = buyers?.buyers.find((x) => x.id === drawerBuyerId) || null;

  async function handleAddExpense(e) {
    e.preventDefault();
    try {
      await apiFetch("/api/expenses", {
        method: "POST",
        body: JSON.stringify({ exp_date: expDate, category: expCat, amount: Number(expAmt), note: expNote }),
      });
      setExpAmt(""); setExpNote(""); setExpOpen(false);
      notify("Expense added");
      await load();
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleDeleteExpense(id) {
    if (!(await confirmAction("Delete this expense?"))) return;
    await apiFetch(`/api/expenses/${id}`, { method: "DELETE" });
    notify("Expense deleted");
    await load();
  }

  async function handleAddBuyer(e) {
    e.preventDefault();
    try {
      await apiFetch("/api/buyers", {
        method: "POST",
        body: JSON.stringify({ name: bName.trim(), phone: bPhone.trim() }),
      });
      setBName(""); setBPhone(""); setBuyerOpen(false);
      notify("Buyer added");
      await load();
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleDeleteBuyer(b) {
    if (!(await confirmAction(`Delete buyer ${b.name} and all records?`))) return;
    await apiFetch(`/api/buyers/${b.id}`, { method: "DELETE" });
    setDrawerBuyerId(null);
    notify(`Deleted ${b.name}`);
    await load();
  }

  async function handleAddSale(e) {
    e.preventDefault();
    try {
      await apiFetch("/api/buyer-sales", {
        method: "POST",
        body: JSON.stringify({
          buyer_id: activeBuyer.id,
          sale_date: saleDate,
          qty_qtl: Number(saleQty),
          rate: Number(saleRate),
          note: saleNote,
        }),
      });
      setSaleQty(""); setSaleRate(""); setSaleNote("");
      notify("Sale recorded");
      await load();
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function handleAddPayment(e) {
    e.preventDefault();
    try {
      await apiFetch("/api/buyer-payments", {
        method: "POST",
        body: JSON.stringify({
          buyer_id: activeBuyer.id,
          paid_date: payDate,
          amount: Number(payAmt),
          note: payNote,
        }),
      });
      setPayAmt(""); setPayNote("");
      notify("Payment received");
      await load();
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  if (!expenses || !buyers) {
    return <Card className="h-40 animate-pulse bg-[#f0ece3]/60 dark:bg-[#24201b]" />;
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <MetricCard label={L.totalExp} value={money(expenses.total_expenses)} icon={Receipt} tone="red" />
        <MetricCard label={L.buyerSales} value={money(buyers.total_buyer_sales)} icon={Store} />
        <MetricCard label={L.buyerUdhaar} value={money(buyers.total_udhaar)} icon={Store} tone="amber" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-sm">{L.expTitle}</h3>
            <button onClick={() => setExpOpen(true)} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" /> {L.addExp}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left tabular-nums">
              <thead>
                <tr className="border-b border-[#e6e0d4] dark:border-[#2e2923] text-[#78716c]">
                  <th className="py-2">Date</th><th className="py-2">Category</th><th className="py-2">Amount</th><th className="py-2">Note</th><th className="py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6e0d4] dark:divide-[#2e2923]">
                {!expenses.expenses.length ? (
                  <tr><td colSpan="5" className="py-6 text-center text-[#78716c]">No operating expenses yet.</td></tr>
                ) : (
                  expenses.expenses.map((e) => (
                    <tr key={e.id}>
                      <td className="py-2">{e.exp_date}</td>
                      <td className="py-2">{e.category}</td>
                      <td className="py-2 font-bold">{money(e.amount)}</td>
                      <td className="py-2 text-[#78716c]">{e.note || "—"}</td>
                      <td className="py-2 text-right">
                        <button onClick={() => handleDeleteExpense(e.id)} className="text-red-600 cursor-pointer">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-sm">{L.buyerTitle}</h3>
            <button onClick={() => setBuyerOpen(true)} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" /> {L.addBuyer}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left tabular-nums">
              <thead>
                <tr className="border-b border-[#e6e0d4] dark:border-[#2e2923] text-[#78716c]">
                  <th className="py-2">Buyer</th><th className="py-2">Sales</th><th className="py-2">Received</th><th className="py-2">Udhaar</th><th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6e0d4] dark:divide-[#2e2923]">
                {!buyers.buyers.length ? (
                  <tr><td colSpan="5" className="py-6 text-center text-[#78716c]">No buyers added yet.</td></tr>
                ) : (
                  buyers.buyers.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2">
                        <div className="font-semibold">{b.name}</div>
                        <div className="text-[11px] text-[#78716c]">{b.phone || "—"}</div>
                      </td>
                      <td className="py-2">{money(b.total_sales)}</td>
                      <td className="py-2">{money(b.total_paid)}</td>
                      <td className="py-2 font-bold text-amber-700 dark:text-amber-400">{money(b.balance)}</td>
                      <td className="py-2 text-right">
                        <button onClick={() => setDrawerBuyerId(b.id)} className={btnSec}>Open</button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Modal open={expOpen} onClose={() => setExpOpen(false)} title={L.addExp}>
        <form onSubmit={handleAddExpense} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className={labelCls}>Date</label><input type="date" className={inputCls} value={expDate} onChange={(e) => setExpDate(e.target.value)} required /></div>
            <div>
              <label className={labelCls}>Category</label>
              <select className={inputCls} value={expCat} onChange={(e) => setExpCat(e.target.value)}>
                <option value="Fuel / Bagasse">Fuel / Bagasse</option>
                <option value="Lime / Chemicals">Lime / Chemicals</option>
                <option value="Diesel / Power">Diesel / Power</option>
                <option value="Repairs">Repairs</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>
          <div><label className={labelCls}>Amount (₹) *</label><input type="number" min="1" step="1" className={inputCls} value={expAmt} onChange={(e) => setExpAmt(e.target.value)} required /></div>
          <div><label className={labelCls}>Note</label><input className={inputCls} value={expNote} onChange={(e) => setExpNote(e.target.value)} placeholder="Optional details" /></div>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setExpOpen(false)} className={btnSec}>Cancel</button><button type="submit" className={btnPrimary}>Save</button></div>
        </form>
      </Modal>

      <Modal open={buyerOpen} onClose={() => setBuyerOpen(false)} title={L.addBuyer}>
        <form onSubmit={handleAddBuyer} className="space-y-3">
          <div><label className={labelCls}>Buyer Name *</label><input className={inputCls} value={bName} onChange={(e) => setBName(e.target.value)} placeholder="Gupta Traders" required /></div>
          <div><label className={labelCls}>Phone (Opt.)</label><input className={inputCls} value={bPhone} onChange={(e) => setBPhone(e.target.value)} placeholder="9876543210" /></div>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setBuyerOpen(false)} className={btnSec}>Cancel</button><button type="submit" className={btnPrimary}>Save</button></div>
        </form>
      </Modal>

      <Drawer
        open={Boolean(activeBuyer)}
        onClose={() => setDrawerBuyerId(null)}
        title={activeBuyer?.name || ""}
        subtitle={activeBuyer ? `${activeBuyer.phone || "No phone"} • Udhaar: ${money(activeBuyer.balance)}` : ""}
      >
        {activeBuyer && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-2.5">
              <MetricCard label="Total Sales" value={money(activeBuyer.total_sales)} />
              <MetricCard label="Received" value={money(activeBuyer.total_paid)} tone="green" />
              <MetricCard label="Udhaar Due" value={money(activeBuyer.balance)} tone="amber" />
            </div>
            <div className="flex justify-end">
              <button onClick={() => handleDeleteBuyer(activeBuyer)} className="text-xs font-semibold text-red-600 hover:underline cursor-pointer">
                Delete Buyer
              </button>
            </div>
            <div className="pt-4 border-t border-[#e6e0d4] dark:border-[#2e2923]">
              <h3 className="font-bold text-sm mb-2">Add Sale to Buyer</h3>
              <form onSubmit={handleAddSale} className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end mb-3">
                <div><label className={labelCls}>Date</label><input type="date" className={inputCls} value={saleDate} onChange={(e) => setSaleDate(e.target.value)} required /></div>
                <div><label className={labelCls}>Qty (Qtl)</label><input type="number" min="0.01" step="0.01" className={inputCls} value={saleQty} onChange={(e) => setSaleQty(e.target.value)} required /></div>
                <div><label className={labelCls}>Rate (₹/Qtl)</label><input type="number" min="0" step="1" className={inputCls} value={saleRate} onChange={(e) => setSaleRate(e.target.value)} required /></div>
                <button type="submit" className={btnPrimary}>Save Sale</button>
              </form>
              <table className="w-full text-xs text-left">
                <thead><tr className="border-b border-[#e6e0d4] dark:border-[#2e2923] text-[#78716c]"><th className="py-1.5">Date</th><th>Qty</th><th>Rate</th><th>Total</th></tr></thead>
                <tbody className="divide-y divide-[#e6e0d4] dark:divide-[#2e2923]">
                  {activeBuyer.sales.map((s) => (
                    <tr key={s.id}><td className="py-1.5">{s.sale_date}</td><td>{s.qty_qtl} Qtl</td><td>{money(s.rate)}</td><td className="font-bold">{money(s.total_amount)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pt-4 border-t border-[#e6e0d4] dark:border-[#2e2923]">
              <h3 className="font-bold text-sm mb-2">Record Money Received</h3>
              <form onSubmit={handleAddPayment} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end mb-3">
                <div><label className={labelCls}>Date</label><input type="date" className={inputCls} value={payDate} onChange={(e) => setPayDate(e.target.value)} required /></div>
                <div><label className={labelCls}>Amount (₹)</label><input type="number" min="1" step="1" className={inputCls} value={payAmt} onChange={(e) => setPayAmt(e.target.value)} required /></div>
                <div><label className={labelCls}>Note</label><input className={inputCls} value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="UPI / Cash" /></div>
                <button type="submit" className="px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-700 text-white cursor-pointer">Save Receipt</button>
              </form>
              <table className="w-full text-xs text-left">
                <thead><tr className="border-b border-[#e6e0d4] dark:border-[#2e2923] text-[#78716c]"><th className="py-1.5">Date</th><th>Amount</th><th>Note</th></tr></thead>
                <tbody className="divide-y divide-[#e6e0d4] dark:divide-[#2e2923]">
                  {activeBuyer.payments.map((p) => (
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
