import React from "react";
import { Printer, X } from "lucide-react";
import { money } from "../utils";

export default function PrintModal({ job, business, onClose }) {
  if (!job) return null;
  const bhattiTitle = business?.bhatti_name || "गुड़ भट्टी / Gud Bhatti";

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/60 flex items-center justify-center p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-white text-[#1c1917] rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl">
        <div className="flex justify-between items-center pb-3 mb-4 border-b border-stone-200 no-print">
          <span className="font-bold text-sm">Print Preview</span>
          <div className="flex gap-2">
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#9a4d12] text-white cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-stone-100 text-stone-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div id="printArea" className="space-y-4 text-sm tabular-nums">
          <div className="text-center border-b border-stone-300 pb-3">
            <h2 className="text-xl font-extrabold">{bhattiTitle}</h2>
            {(business?.bhatti_address || business?.bhatti_phone) && (
              <p className="text-xs text-stone-600 mt-0.5">
                {[business.bhatti_address, business.bhatti_phone].filter(Boolean).join(" • ")}
              </p>
            )}
          </div>

          {job.type === "parchi" && (
            <div>
              <div className="flex justify-between text-xs text-stone-600 mb-3">
                <span><strong>तौल पर्ची / Weight Slip</strong></span>
                <span>{job.trolley.entry_datetime.replace("T", " ")}</span>
              </div>
              <table className="w-full border-collapse text-sm">
                <tbody className="divide-y divide-dashed divide-stone-300">
                  <tr><td className="py-2 text-stone-600">किसान / Farmer</td><td className="py-2 text-right font-bold">{job.farmer.name}</td></tr>
                  <tr><td className="py-2 text-stone-600">मोबाइल / Phone</td><td className="py-2 text-right">{job.farmer.phone}</td></tr>
                  <tr><td className="py-2 text-stone-600">ट्रॉली नं. / Trolley No.</td><td className="py-2 text-right">{job.trolley.trolley_no || "—"}</td></tr>
                  <tr><td className="py-2 text-stone-600">भरा वजन / Full Weight</td><td className="py-2 text-right">{Number(job.trolley.gross_weight).toFixed(2)} Qtl</td></tr>
                  <tr><td className="py-2 text-stone-600">खाली वजन / Empty Weight</td><td className="py-2 text-right">{Number(job.trolley.tare_weight).toFixed(2)} Qtl</td></tr>
                  <tr><td className="py-2 text-stone-600">अंतर / Difference</td><td className="py-2 text-right">{Number(job.trolley.diff_weight).toFixed(2)} Qtl</td></tr>
                  <tr><td className="py-2 text-stone-600">कटौती / Deduction</td><td className="py-2 text-right">-{Number(job.trolley.cut_1pct).toFixed(3)} Qtl</td></tr>
                  <tr><td className="py-2 text-stone-600 font-bold">अंतिम वजन / Net Weight</td><td className="py-2 text-right font-bold">{Number(job.trolley.net_weight).toFixed(3)} Qtl</td></tr>
                  <tr><td className="py-2 text-stone-600">रेट / Rate</td><td className="py-2 text-right">{money(job.trolley.rate)} / Qtl</td></tr>
                  <tr className="bg-stone-100"><td className="py-2.5 px-2 font-extrabold text-base">कुल राशि / Total Payable</td><td className="py-2.5 px-2 text-right font-extrabold text-base">{money(job.trolley.total_amount)}</td></tr>
                </tbody>
              </table>
            </div>
          )}

          {job.type === "statement" && (
            <div>
              <div className="flex justify-between text-xs mb-3">
                <div><strong>Farmer Statement:</strong> {job.farmer.name} ({job.farmer.phone})</div>
                <div>Date: {new Date().toISOString().slice(0, 10)}</div>
              </div>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-stone-300 bg-stone-50">
                    <th className="py-2 text-left">Date/Time</th><th className="py-2 text-right">Full</th><th className="py-2 text-right">Empty</th><th className="py-2 text-right">Cut</th><th className="py-2 text-right">Net Qtl</th><th className="py-2 text-right">Rate</th><th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {job.farmer.trolleys.filter((t) => t.status === "completed").map((t) => (
                    <tr key={t.id}>
                      <td className="py-1.5">{t.entry_datetime.replace("T", " ")}</td>
                      <td className="py-1.5 text-right">{t.gross_weight}</td>
                      <td className="py-1.5 text-right">{t.tare_weight}</td>
                      <td className="py-1.5 text-right text-stone-600">-{Number(t.cut_1pct || 0).toFixed(3)}</td>
                      <td className="py-1.5 text-right font-semibold">{t.net_weight}</td>
                      <td className="py-1.5 text-right">{money(t.rate)}</td>
                      <td className="py-1.5 text-right font-semibold">{money(t.total_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-4 pt-3 border-t border-stone-300 flex flex-wrap justify-between gap-2 font-bold text-sm">
                <span>
                  Total Net Qtl:{" "}
                  {job.farmer.trolleys
                    .filter((t) => t.status === "completed")
                    .reduce((sum, t) => sum + Number(t.net_weight || 0), 0)
                    .toFixed(3)}{" "}
                  Qtl
                </span>
                <span>Payable: {money(job.farmer.total_payable)}</span>
                <span>Paid: {money(job.farmer.total_paid)}</span>
                <span>Balance: {money(job.farmer.balance)}</span>
              </div>
            </div>
          )}

          {job.type === "salary" && (
            <div>
              <div className="flex justify-between text-xs mb-3">
                <span><strong>Monthly Salary Slip ({job.worker.monthly.month})</strong></span>
                <span>{job.worker.worker_code} • <b>{job.worker.name}</b></span>
              </div>
              <table className="w-full border-collapse text-sm">
                <tbody className="divide-y divide-dashed divide-stone-300">
                  <tr><td className="py-2 text-stone-600">Per Day Rate</td><td className="py-2 text-right">{money(job.worker.daily_rate)}</td></tr>
                  <tr><td className="py-2 text-stone-600">Days Worked</td><td className="py-2 text-right">{job.worker.monthly.effective_days} days ({job.worker.monthly.present_days} P, {job.worker.monthly.half_days} H, {job.worker.monthly.absent_days} A)</td></tr>
                  <tr><td className="py-2 text-stone-600">Monthly Eligibility</td><td className="py-2 text-right">{job.worker.monthly.eligible ? "Eligible" : `Need ${job.worker.monthly.days_remaining} more days`}</td></tr>
                  <tr><td className="py-2 text-stone-600">Total Earned</td><td className="py-2 text-right">{money(job.worker.monthly.total_pay)}</td></tr>
                  <tr><td className="py-2 text-stone-600">Less: Advances Paid</td><td className="py-2 text-right">-{money(job.worker.total_advance)}</td></tr>
                  <tr className="bg-stone-100"><td className="py-2.5 px-2 font-extrabold text-base">Net Balance Payable</td><td className="py-2.5 px-2 text-right font-extrabold text-base">{money(job.worker.net_balance_payable)}</td></tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
