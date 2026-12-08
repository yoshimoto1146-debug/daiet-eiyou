import React, { useState, useEffect } from 'react';
import { Lock, UserCheck, Eye, EyeOff, ShieldCheck, AlertCircle, CheckCircle2, Activity } from 'lucide-react';
import { authService, getRememberedStaffLoginId, StaffUser } from '../../services/authService';
import { getSupabaseEnv, isSupabaseConfigured, isSupabaseDashboardUrl } from '../../lib/supabase';

interface StaffLoginProps {
  onLoginSuccess: (user: StaffUser) => void;
  onCancel: () => void;
}

export const StaffLogin: React.FC<StaffLoginProps> = ({ onLoginSuccess }) => {
  const envDefaultEmail =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_STAFF_LOGIN_EMAIL) || '';
  const rememberedLoginId = getRememberedStaffLoginId();
  const initialAccount = rememberedLoginId || '';

  const [loginId, setLoginId] = useState(initialAccount);
  const [showAccountInput, setShowAccountInput] = useState<boolean>(false);
  const [serverHasDefaultAccount, setServerHasDefaultAccount] = useState<boolean>(
    Boolean(envDefaultEmail || rememberedLoginId)
  );
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isConfigured = isSupabaseConfigured();
  const rawUrl = getSupabaseEnv().url;
  const hasDashboardUrlError = isSupabaseDashboardUrl(rawUrl);

  useEffect(() => {
    if (!isConfigured || envDefaultEmail || rememberedLoginId) {
      return;
    }
    let mounted = true;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!mounted || !data) return;
        if (data.staffDefaultLoginConfigured) {
          setServerHasDefaultAccount(true);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [isConfigured, envDefaultEmail, rememberedLoginId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!password) {
      setErrorMessage('パスワードを入力してください。');
      return;
    }

    setIsLoading(true);

    try {
      const result = await authService.signInWithPassword(loginId, password);

      if (result.error || !result.user) {
        if (result.requiresLoginId) {
          setShowAccountInput(true);
        }
        setErrorMessage(result.error || 'ログインに失敗しました。');
      } else {
        onLoginSuccess(result.user);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || '予期せぬエラーが発生しました。');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="py-6 px-1">
      {/* ログインカード */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
        {/* ヘッダーアイコン・タイトル */}
        <div className="text-center space-y-1.5">
          <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-2xl mx-auto flex items-center justify-center border border-rose-100 shadow-xs">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-base font-bold text-slate-900">
            スタッフ専用 ログイン
          </h1>
          <p className="text-xs text-slate-500">
            サクラ整骨院 ダイエット指導管理ポータル
          </p>
        </div>

        {/* 認証プロバイダ状態バッジ */}
        <div className="flex items-center justify-center">
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
              isConfigured
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-50 text-slate-600 border-slate-200'
            }`}
          >
            <Activity className="w-3 h-3" />
            {isConfigured
              ? 'Supabase Auth 連携稼働中'
              : 'ローカル認証モード（Supabase設定待ち）'}
          </span>
        </div>

        {hasDashboardUrlError && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-xs text-amber-900">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              SupabaseのURLに管理画面URL（supabase.com/dashboard）が設定されています。Project Settings &gt; API の Project URL（https://〇〇〇.supabase.co）を設定してください。
            </span>
          </div>
        )}

        {/* エラーアラート */}
        {errorMessage && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-800">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{errorMessage}</span>
          </div>
        )}

        {/* ログインフォーム（メールアドレス入力不要） */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {isConfigured && (showAccountInput || (!serverHasDefaultAccount && !rememberedLoginId)) && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700">
                  スタッフID（任意・メール不要）
                </label>
                {serverHasDefaultAccount && (
                  <button
                    type="button"
                    onClick={() => {
                      setLoginId('');
                      setShowAccountInput(false);
                    }}
                    className="text-[11px] text-slate-500 hover:text-slate-700 underline cursor-pointer"
                  >
                    パスワードのみでログイン
                  </button>
                )}
              </div>
              <div className="relative">
                <UserCheck className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoComplete="username"
                  placeholder="空欄可（またはスタッフID）"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-500 focus:outline-none transition-all"
                />
              </div>
            </div>
          )}

          {/* パスワード */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700">
                パスワード
              </label>
              {isConfigured && !showAccountInput && (serverHasDefaultAccount || rememberedLoginId) && (
                <button
                  type="button"
                  onClick={() => setShowAccountInput(true)}
                  className="text-[11px] text-slate-500 hover:text-slate-700 underline cursor-pointer"
                >
                  IDを指定・切替
                </button>
              )}
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-10 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-500 focus:outline-none transition-all font-mono"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* ログインボタン */}
          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-2.5 px-4 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
          >
            {isLoading ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                認証確認中...
              </>
            ) : (
              'スタッフとしてログイン'
            )}
          </button>
        </form>

        {/* 案内注釈 */}
        <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 space-y-1 leading-relaxed">
          <p className="flex items-center gap-1 font-semibold text-slate-700">
            <CheckCircle2 className="w-3.5 h-3.5 text-rose-500" />
            患者カルテ保護のためのアクセス制限
          </p>
          <p>
            メールアドレスの入力は不要です。スタッフ用パスワードを入力してログインしてください。
          </p>
        </div>
      </div>
    </div>
  );
};
