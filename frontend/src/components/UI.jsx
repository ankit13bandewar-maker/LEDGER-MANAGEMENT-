import React, { useEffect } from "react";
import { X, AlertTriangle, CheckCircle2, XCircle } from "lucide-react";

export function Card({ children, className = "" }) {
  return (
    <div
      className={`bg-white dark:bg-[#1a1714] border border-[#e6e0d4] dark:border-[#2e2923] rounded-xl p-4 shadow-xs ${className}`}
    >
      {children}
    </div>
  );
}

export function MetricCard({ label, value, sub, icon: Icon, tone = "default" }) {
  const valColor =
    tone === "green"
      ? "text-emerald-700 dark:text-emerald-400"
      : tone === "amber"
      ? "text-amber-700 dark:text-amber-400"
      : tone === "red"
      ? "text-red-700 dark:text-red-400"
      : "text-[#1c1917] dark:text-[#f5f2eb]";

  return (
    <Card className="flex flex-col justify-between gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#78716c] dark:text-[#a8a29e]">
          {label}
        </span>
        {Icon && <Icon className="w-4 h-4 text-[#9a4d12] dark:text-amber-500 shrink-0" />}
      </div>
      <div className={`text-xl sm:text-2xl font-bold tabular-nums tracking-tight ${valColor}`}>
        {value}
      </div>
      {sub && <div className="text-xs text-[#78716c] dark:text-[#a8a29e]">{sub}</div>}
    </Card>
  );
}

export function Modal({ open, onClose, title, children, maxWidth = "max-w-lg" }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={`bg-white dark:bg-[#1a1714] border border-[#e6e0d4] dark:border-[#2e2923] rounded-xl w-full ${maxWidth} max-h-[90vh] overflow-y-auto p-5 shadow-xl`}
      >
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#e6e0d4] dark:border-[#2e2923]">
          <h3 className="font-bold text-base">{title}</h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#f0ece3] dark:hover:bg-[#29241e] text-[#78716c] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, subtitle, children }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex justify-end"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-white dark:bg-[#1a1714] border-l border-[#e6e0d4] dark:border-[#2e2923] w-full max-w-2xl h-full overflow-y-auto p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3 pb-3 mb-4 border-b border-[#e6e0d4] dark:border-[#2e2923]">
          <div>
            <h2 className="text-lg font-bold">{title}</h2>
            {subtitle && <p className="text-xs text-[#78716c] dark:text-[#a8a29e] mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#f0ece3] dark:bg-[#29241e] hover:opacity-80 cursor-pointer"
          >
            Close (Esc)
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmModal({ state, onCancel, onConfirm }) {
  if (!state) return null;
  return (
    <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#1a1714] border border-[#e6e0d4] dark:border-[#2e2923] rounded-xl max-w-sm w-full p-5 shadow-2xl">
        <div className="flex items-center gap-2.5 mb-2">
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
          <h3 className="font-bold text-base">Confirm Action</h3>
        </div>
        <p className="text-sm text-[#78716c] dark:text-[#a8a29e] mb-5">{state.message}</p>
        <div className="flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#f0ece3] dark:bg-[#29241e] cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 cursor-pointer"
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}

export function ToastContainer({ toasts }) {
  return (
    <div className="fixed right-4 bottom-20 md:bottom-4 z-[70] flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="flex items-center gap-2 bg-[#1c1917] dark:bg-[#f5f2eb] text-white dark:text-[#1c1917] px-3.5 py-2.5 rounded-lg shadow-lg text-xs font-semibold"
        >
          {t.type === "err" ? (
            <XCircle className="w-4 h-4 text-red-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
          )}
          <span>{t.msg}</span>
        </div>
      ))}
    </div>
  );
}

export const inputCls =
  "w-full px-3 py-2 rounded-lg border border-[#d6cfc2] dark:border-[#3a342c] bg-white dark:bg-[#12100e] text-sm text-[16px] sm:text-sm outline-none focus:border-[#9a4d12] dark:focus:border-amber-500";
export const labelCls = "block text-xs font-semibold text-[#78716c] dark:text-[#a8a29e] mb-1";
export const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#9a4d12] dark:bg-amber-600 text-white dark:text-[#12100e] hover:opacity-90 cursor-pointer disabled:opacity-45";
export const btnSec =
  "inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#f0ece3] dark:bg-[#29241e] border border-[#e6e0d4] dark:border-[#2e2923] hover:opacity-85 cursor-pointer disabled:opacity-45";
