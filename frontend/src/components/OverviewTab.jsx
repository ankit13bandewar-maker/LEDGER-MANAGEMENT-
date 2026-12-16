import React, { useEffect, useState } from "react";
import { Scale, Flame, Percent, Users, TrendingUp, AlertCircle, CheckCircle2, ArrowRight } from "lucide-react";
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { apiFetch, money } from "../utils";
import { Card, MetricCard, btnSec } from "./UI";

export default function OverviewTab({ t, onSwitchTab, onUnauthorized }) {
  const [data, setData] = useState(null);
  const L = t.overview;

  useEffect(() => {
    apiFetch("/api/overview")
      .then(setData)
      .catch((e) => e.status === 401 && onUnauthorized());
  }, []);

  if (!data) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[1, 2, 3, 4].map((i) => (
          <Card key={i} className="h-24 animate-pulse bg-[#f0ece3]/60 dark:bg-[#24201b]" />
        ))}
      </div>
    );
  }

  const { today: td, profit: pf, trend_7d } = data;
  const hasActions = td.pending_trolleys > 0 || td.unmarked_workers_today > 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard label={L.todayCane} value={`${td.cane_qtl} Qtl`} sub={`${td.pending_trolleys} ${L.pendingEmpty}`} icon={Scale} />
        <MetricCard label={L.todayGud} value={`${td.gud_kg} kg`} sub={`${td.gud_qtl} Qtl`} icon={Flame} />
        <MetricCard label={L.todayRec} value={`${td.recovery_pct}%`} sub={L.gudPerCane} icon={Percent} tone="green" />
        <MetricCard label={L.presentToday} value={`${td.workers_present} / ${td.total_workers}`} sub={td.date} icon={Users} />
      </div>

      {/* Action Needed Today */}
      <Card>
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-bold text-sm flex items-center gap-2">
            {hasActions ? <AlertCircle className="w-4 h-4 text-amber-600" /> : <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
            {L.actionNeeded}
          </h3>
        </div>
        {!hasActions ? (
          <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">{L.allCaughtUp}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {td.pending_trolleys > 0 && (
              <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#fefaf2] dark:bg-amber-900/15 border border-[#ead9b7] dark:border-amber-800/40 text-xs">
                <span className="font-semibold">{L.pendingTrolleysMsg(td.pending_trolleys)}</span>
                <button onClick={() => onSwitchTab("bhatti")} className={btnSec}>
                  {L.goBhatti} <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            )}
            {td.unmarked_workers_today > 0 && (
              <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#fefaf2] dark:bg-amber-900/15 border border-[#ead9b7] dark:border-amber-800/40 text-xs">
                <span className="font-semibold">{L.unmarkedWorkersMsg(td.unmarked_workers_today)}</span>
                <button onClick={() => onSwitchTab("labour")} className={btnSec}>
                  {L.goLabour} <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-sm">{L.netProfitTitle}</h3>
            <TrendingUp className="w-4 h-4 text-[#9a4d12] dark:text-amber-500" />
          </div>
          <div className="divide-y divide-dashed divide-[#e6e0d4] dark:divide-[#2e2923] text-xs sm:text-sm tabular-nums">
            <div className="flex justify-between py-2"><span className="text-[#78716c]">{L.gudSales}</span><span className="font-semibold">{money(pf.gud_sales_total)}</span></div>
            <div className="flex justify-between py-2"><span className="text-[#78716c]">{L.buyerSales}</span><span className="font-semibold">{money(pf.buyer_sales_total)}</span></div>
            <div className="flex justify-between py-2"><span className="text-[#78716c]">{L.caneCost}</span><span className="font-semibold text-red-600 dark:text-red-400">-{money(pf.cane_cost)}</span></div>
            <div className="flex justify-between py-2"><span className="text-[#78716c]">{L.labourCost}</span><span className="font-semibold text-red-600 dark:text-red-400">-{money(pf.labour_cost)}</span></div>
            <div className="flex justify-between py-2"><span className="text-[#78716c]">{L.expCost}</span><span className="font-semibold text-red-600 dark:text-red-400">-{money(pf.expenses_cost)}</span></div>
            <div className="flex justify-between pt-3 font-extrabold text-base">
              <span>{L.netProfit}</span>
              <span className={pf.true_net_profit >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}>{money(pf.true_net_profit)}</span>
            </div>
          </div>
        </Card>

        <Card>
          <h3 className="font-bold text-sm">{L.chartTitle}</h3>
          <p className="text-xs text-[#78716c] dark:text-[#a8a29e] mb-3">{L.chartSub}</p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={trend_7d} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e6e0d4" opacity={0.45} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} unit="%" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#1c1917",
                    borderColor: "#2e2923",
                    color: "#f5f2eb",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Bar yAxisId="left" dataKey="cane_qtl" name="Cane (Qtl)" fill="#d6cfc2" radius={[4, 4, 0, 0]} />
                <Bar yAxisId="left" dataKey="gud_qtl" name="Gud (Qtl)" fill="#9a4d12" radius={[4, 4, 0, 0]} />
                <Line yAxisId="right" type="monotone" dataKey="recovery_pct" name="Recovery %" stroke="#15803d" strokeWidth={2} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </div>
  );
}
