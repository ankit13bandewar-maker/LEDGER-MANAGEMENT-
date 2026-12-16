import React, { useState } from "react";
import { Lock, KeyRound, Eye, EyeOff } from "lucide-react";
import { apiFetch } from "../utils";
import { Card, inputCls, labelCls, btnPrimary, btnSec } from "./UI";

export default function LoginScreen({ t, onSuccess, notify }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr] = useState("");
  const [recoverMode, setRecoverMode] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleLogin(e) {
    e.preventDefault();
    setErr("");
    setLoading(true);
    try {
      await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      onSuccess();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRecover(e) {
    e.preventDefault();
    setErr("");
    setLoading(true);
    try {
      const data = await apiFetch("/api/auth/recover-password", {
        method: "POST",
        body: JSON.stringify({ recovery_key: recoveryKey, new_password: newPassword }),
      });
      notify(`Password reset for ${data.username}`);
      setRecoverMode(false);
      setRecoveryKey("");
      setNewPassword("");
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[80vh] flex items-center justify-center p-4">
      <Card className="w-full max-w-sm p-6">
        <div className="flex items-center gap-2.5 mb-2">
          <div className="w-9 h-9 rounded-lg bg-[#9a4d12] dark:bg-amber-600 text-white dark:text-[#12100e] grid place-items-center font-extrabold text-sm">
            GB
          </div>
          <div>
            <h2 className="text-lg font-bold leading-tight">{t.loginTitle}</h2>
            <p className="text-xs text-[#78716c] dark:text-[#a8a29e]">{t.brand}</p>
          </div>
        </div>
        <p className="text-xs text-[#78716c] dark:text-[#a8a29e] mb-5">{t.loginSub}</p>

        {!recoverMode ? (
          <form onSubmit={handleLogin} className="space-y-3">
            <div>
              <label className={labelCls}>Username</label>
              <input
                className={inputCls}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                autoComplete="username"
                required
              />
            </div>
            <div>
              <label className={labelCls}>Password</label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  className={`${inputCls} pr-10`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#78716c] hover:text-[#1c1917] dark:hover:text-[#f5f2eb] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <button type="submit" disabled={loading} className={`${btnPrimary} w-full py-2.5`}>
              <Lock className="w-3.5 h-3.5" />
              {loading ? "Signing in..." : t.signIn}
            </button>
            <div className="text-right">
              <button
                type="button"
                onClick={() => { setRecoverMode(true); setErr(""); }}
                className="text-xs text-[#78716c] hover:underline cursor-pointer"
              >
                Forgot password?
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleRecover} className="space-y-3">
            <div>
              <label className={labelCls}>Recovery Key</label>
              <input
                className={inputCls}
                value={recoveryKey}
                onChange={(e) => setRecoveryKey(e.target.value)}
                placeholder="ADMIN_RECOVERY_KEY"
                required
              />
            </div>
            <div>
              <label className={labelCls}>New Password (min 4 chars)</label>
              <input
                type="password"
                className={inputCls}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={loading} className={`${btnPrimary} flex-1`}>
                <KeyRound className="w-3.5 h-3.5" />
                Reset Password
              </button>
              <button type="button" onClick={() => setRecoverMode(false)} className={btnSec}>
                Back
              </button>
            </div>
          </form>
        )}

        {err && <p className="text-xs text-red-600 dark:text-red-400 mt-3 font-medium">{err}</p>}
      </Card>
    </div>
  );
}
