import React, { useEffect, useState } from "react";
import { LayoutDashboard, Users, Flame, Receipt, Settings, LogOut, WifiOff, RefreshCw } from "lucide-react";
import { apiFetch, getOfflineQueue, syncOfflineQueue, I18N } from "./utils";
import { ConfirmModal, ToastContainer } from "./components/UI";
import LoginScreen from "./components/LoginScreen";
import OverviewTab from "./components/OverviewTab";
import LabourTab from "./components/LabourTab";
import BhattiTab from "./components/BhattiTab";
import AccountsTab from "./components/AccountsTab";
import SettingsModal from "./components/SettingsModal";
import PrintModal from "./components/PrintModal";

export default function App() {
  const [authed, setAuthed] = useState(null);
  const [tab, setTab] = useState(localStorage.getItem("active_tab") || "overview");
  const [lang, setLang] = useState(localStorage.getItem("labour_lang") || "en");
  const [theme, setTheme] = useState(localStorage.getItem("app_theme") || "system");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [printJob, setPrintJob] = useState(null);
  const [business, setBusiness] = useState({ bhatti_name: "", bhatti_address: "", bhatti_phone: "" });
  const [toasts, setToasts] = useState([]);
  const [confirmState, setConfirmState] = useState(null);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [queuedCount, setQueuedCount] = useState(() => getOfflineQueue().length);

  const t = I18N[lang];
  const displayBrand = business.bhatti_name || t.brand;

  function notify(msg, type = "ok") {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, msg, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 2600);
  }

  function confirmAction(message) {
    return new Promise((resolve) => {
      setConfirmState({ message, resolve });
    });
  }

  useEffect(() => {
    localStorage.setItem("app_theme", theme);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const resolved = theme === "system" ? (media.matches ? "dark" : "light") : theme;
      document.documentElement.setAttribute("data-theme", resolved);
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("labour_lang", lang);
  }, [lang]);

  function switchTab(next) {
    setTab(next);
    localStorage.setItem("active_tab", next);
  }

  async function checkAuth() {
    try {
      const data = await apiFetch("/api/auth/me");
      setAuthed(Boolean(data.authenticated));
      if (data.authenticated) {
        apiFetch("/api/business").then(setBusiness).catch(() => {});
      }
    } catch {
      setAuthed(false);
    }
  }

  useEffect(() => {
    checkAuth();
  }, []);

  async function runOfflineSync() {
    const { synced, remaining } = await syncOfflineQueue();
    setQueuedCount(remaining);
    if (synced > 0) {
      notify(`Synced ${synced} offline action(s)`);
      // Trigger active tab re-fetch by briefly toggling or reloading data
      setTab((prev) => prev);
    }
  }

  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => {
      setIsOffline(false);
      runOfflineSync();
    };
    const onQueue = (e) => setQueuedCount(typeof e.detail === "number" ? e.detail : getOfflineQueue().length);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline-queue-updated", onQueue);
    if (navigator.onLine && getOfflineQueue().length > 0) runOfflineSync();
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline-queue-updated", onQueue);
    };
  }, []);

  async function handleLogout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    setAuthed(false);
  }

  const navItems = [
    { id: "overview", label: t.nav.overview, Icon: LayoutDashboard },
    { id: "labour", label: t.nav.labour, Icon: Users },
    { id: "bhatti", label: t.nav.bhatti, Icon: Flame },
    { id: "accounts", label: t.nav.accounts, Icon: Receipt },
  ];

  return (
    <div className="min-h-screen flex flex-col">
      <ToastContainer toasts={toasts} />
      <ConfirmModal
        state={confirmState}
        onCancel={() => { confirmState?.resolve(false); setConfirmState(null); }}
        onConfirm={() => { confirmState?.resolve(true); setConfirmState(null); }}
      />
      <PrintModal job={printJob} business={business} onClose={() => setPrintJob(null)} />

      {authed === null ? (
        <div className="min-h-screen flex items-center justify-center text-sm text-[#78716c]">Loading...</div>
      ) : !authed ? (
        <LoginScreen t={t} onSuccess={checkAuth} notify={notify} />
      ) : (
        <div className="flex flex-1 min-h-screen">
          {/* Desktop Sidebar */}
          <aside className="hidden md:flex flex-col w-60 shrink-0 bg-white dark:bg-[#1a1714] border-r border-[#e6e0d4] dark:border-[#2e2923] p-4 justify-between">
            <div>
              <div className="flex items-center gap-2.5 pb-4 mb-4 border-b border-[#e6e0d4] dark:border-[#2e2923]">
                <div className="w-8 h-8 rounded-lg bg-[#9a4d12] dark:bg-amber-600 text-white dark:text-[#12100e] grid place-items-center font-extrabold text-xs shrink-0">
                  {displayBrand.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-sm leading-tight truncate">{displayBrand}</div>
                  <div className="text-[11px] text-[#78716c] truncate">{t.sub}</div>
                </div>
              </div>

              <nav className="space-y-1">
                {navItems.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    onClick={() => switchTab(id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      tab === id
                        ? "bg-[#9a4d12] dark:bg-amber-600 text-white dark:text-[#12100e]"
                        : "text-[#78716c] dark:text-[#a8a29e] hover:bg-[#f0ece3] dark:hover:bg-[#29241e]"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {label}
                  </button>
                ))}
              </nav>
            </div>

            <div className="space-y-1 pt-4 border-t border-[#e6e0d4] dark:border-[#2e2923]">
              <button
                onClick={() => setSettingsOpen(true)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#78716c] hover:bg-[#f0ece3] dark:hover:bg-[#29241e] cursor-pointer"
              >
                <Settings className="w-4 h-4" /> {t.nav.settings}
              </button>
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 cursor-pointer"
              >
                <LogOut className="w-4 h-4" /> {t.logout}
              </button>
            </div>
          </aside>

          {/* Main Workspace */}
          <div className="flex-1 flex flex-col min-w-0">
            <header className="md:hidden flex items-center justify-between px-4 py-3 bg-white dark:bg-[#1a1714] border-b border-[#e6e0d4] dark:border-[#2e2923]">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-md bg-[#9a4d12] dark:bg-amber-600 text-white dark:text-[#12100e] grid place-items-center font-extrabold text-xs shrink-0">
                  {displayBrand.slice(0, 2).toUpperCase()}
                </div>
                <span className="font-bold text-sm truncate">{displayBrand}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button onClick={() => setSettingsOpen(true)} className="p-2 rounded-lg bg-[#f0ece3] dark:bg-[#29241e]">
                  <Settings className="w-4 h-4" />
                </button>
                <button onClick={handleLogout} className="p-2 rounded-lg text-red-600 bg-red-50 dark:bg-red-900/20">
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </header>

            <main className="flex-1 max-w-6xl w-full mx-auto p-3 sm:p-6 pb-24 md:pb-8">
              {(isOffline || queuedCount > 0) && (
                <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-amber-100/90 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700/50 flex items-center justify-between gap-3 text-xs font-semibold text-amber-950 dark:text-amber-200">
                  <div className="flex items-center gap-2">
                    <WifiOff className="w-4 h-4 shrink-0" />
                    <span>
                      {isOffline
                        ? `Offline mode — ${queuedCount} change(s) queued for sync`
                        : `${queuedCount} offline change(s) waiting to sync`}
                    </span>
                  </div>
                  {!isOffline && queuedCount > 0 && (
                    <button
                      onClick={runOfflineSync}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-700 text-white cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" /> Sync Now
                    </button>
                  )}
                </div>
              )}
              {tab === "overview" && (
                <OverviewTab t={t} onSwitchTab={switchTab} onUnauthorized={() => setAuthed(false)} />
              )}
              {tab === "labour" && (
                <LabourTab t={t} notify={notify} confirmAction={confirmAction} onPrint={setPrintJob} onUnauthorized={() => setAuthed(false)} />
              )}
              {tab === "bhatti" && (
                <BhattiTab t={t} notify={notify} confirmAction={confirmAction} onPrint={setPrintJob} onUnauthorized={() => setAuthed(false)} />
              )}
              {tab === "accounts" && (
                <AccountsTab t={t} notify={notify} confirmAction={confirmAction} onUnauthorized={() => setAuthed(false)} />
              )}
            </main>

            {/* Mobile Bottom Nav */}
            <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white dark:bg-[#1a1714] border-t border-[#e6e0d4] dark:border-[#2e2923] grid grid-cols-4 px-2 py-1.5">
              {navItems.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  onClick={() => switchTab(id)}
                  className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-lg text-[11px] font-semibold ${
                    tab === id ? "text-[#9a4d12] dark:text-amber-400" : "text-[#78716c]"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="truncate max-w-full px-1">{label}</span>
                </button>
              ))}
            </nav>
          </div>
        </div>
      )}

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        t={t}
        theme={theme}
        setTheme={setTheme}
        lang={lang}
        setLang={setLang}
        business={business}
        onBusinessUpdated={setBusiness}
        notify={notify}
      />
    </div>
  );
}
