import React, { useEffect, useState } from "react";
import { Download, Sun, Moon, Monitor, Globe, KeyRound, Building2 } from "lucide-react";
import { apiFetch } from "../utils";
import { Modal, inputCls, labelCls, btnPrimary, btnSec } from "./UI";

export default function SettingsModal({ open, onClose, t, theme, setTheme, lang, setLang, business, onBusinessUpdated, notify }) {
  const L = t.settings;
  const [minDays, setMinDays] = useState("26");
  const [bName, setBName] = useState("");
  const [bAddr, setBAddr] = useState("");
  const [bPhone, setBPhone] = useState("");
  const [curPw, setCurPw] = useState("");
  const [newPw, setNewPw] = useState("");

  useEffect(() => {
    if (open) {
      apiFetch("/api/dashboard").then((d) => setMinDays(String(d.monthly_min_days))).catch(() => {});
      setBName(business?.bhatti_name || "");
      setBAddr(business?.bhatti_address || "");
      setBPhone(business?.bhatti_phone || "");
    }
  }, [open, business]);

  async function saveBusiness(e) {
    e.preventDefault();
    try {
      const updated = await apiFetch("/api/business", {
        method: "PATCH",
        body: JSON.stringify({ bhatti_name: bName, bhatti_address: bAddr, bhatti_phone: bPhone }),
      });
      onBusinessUpdated(updated);
      notify("Business profile saved");
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function saveMinDays(e) {
    e.preventDefault();
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ monthly_min_days: Number(minDays) }),
      });
      notify("Monthly eligibility days updated");
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  async function changePassword(e) {
    e.preventDefault();
    try {
      await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ current_password: curPw, new_password: newPw }),
      });
      setCurPw(""); setNewPw("");
      notify("Password updated");
    } catch (ex) {
      notify(ex.message, "err");
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={L.title} maxWidth="max-w-xl">
      <div className="space-y-5">
        <form onSubmit={saveBusiness} className="space-y-2.5">
          <div className="text-xs font-bold flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-[#9a4d12]" /> {L.businessProfile}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div><label className={labelCls}>{L.bhattiName}</label><input className={inputCls} value={bName} onChange={(e) => setBName(e.target.value)} placeholder="Shri Ganesh Gud Bhatti" /></div>
            <div><label className={labelCls}>{L.bhattiPhone}</label><input className={inputCls} value={bPhone} onChange={(e) => setBPhone(e.target.value)} placeholder="9876543210" /></div>
          </div>
          <div><label className={labelCls}>{L.bhattiAddress}</label><input className={inputCls} value={bAddr} onChange={(e) => setBAddr(e.target.value)} placeholder="Village / Tehsil / District" /></div>
          <button type="submit" className={btnPrimary}>{L.saveProfile}</button>
        </form>

        <div className="pt-3 border-t border-[#e6e0d4] dark:border-[#2e2923]">
          <label className={labelCls}>{L.theme}</label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: "light", label: "Light", Icon: Sun },
              { id: "dark", label: "Dark", Icon: Moon },
              { id: "system", label: "System", Icon: Monitor },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTheme(id)}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                  theme === id
                    ? "bg-[#9a4d12] dark:bg-amber-600 text-white dark:text-[#12100e] border-transparent"
                    : "bg-[#f0ece3] dark:bg-[#29241e] border-[#e6e0d4] dark:border-[#2e2923]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-[#e6e0d4] dark:border-[#2e2923]">
          <div className="text-xs font-semibold">{L.language}</div>
          <button type="button" onClick={() => setLang(lang === "en" ? "hi" : "en")} className={btnSec}>
            <Globe className="w-3.5 h-3.5" /> {lang === "en" ? "हिंदी में बदलें" : "Switch to English"}
          </button>
        </div>

        <form onSubmit={saveMinDays} className="pt-3 border-t border-[#e6e0d4] dark:border-[#2e2923]">
          <label className={labelCls}>{L.minDays}</label>
          <div className="flex gap-2">
            <input type="number" min="1" max="31" step="0.5" className={inputCls} value={minDays} onChange={(e) => setMinDays(e.target.value)} />
            <button type="submit" className={btnPrimary}>Save</button>
          </div>
        </form>

        <form onSubmit={changePassword} className="pt-3 border-t border-[#e6e0d4] dark:border-[#2e2923] space-y-2">
          <div className="text-xs font-semibold flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5" /> {L.changePw}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input type="password" placeholder="Current password" className={inputCls} value={curPw} onChange={(e) => setCurPw(e.target.value)} required />
            <input type="password" placeholder="New password" className={inputCls} value={newPw} onChange={(e) => setNewPw(e.target.value)} required />
          </div>
          <button type="submit" className={btnSec}>Update Password</button>
        </form>

        <div className="flex items-center justify-between pt-3 border-t border-[#e6e0d4] dark:border-[#2e2923]">
          <div className="text-xs font-semibold">{L.backup}</div>
          <a href="/api/backup" className={btnSec}>
            <Download className="w-3.5 h-3.5" /> {L.backupBtn}
          </a>
        </div>
      </div>
    </Modal>
  );
}
