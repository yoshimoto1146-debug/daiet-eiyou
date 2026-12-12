import React, { useState, useEffect } from 'react';
import {
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Activity,
  KeyRound,
} from 'lucide-react';
import { authService, StaffUser } from '../../services/authService';
import {
  getSupabaseEnv,
  isSupabaseConfigured,
  isSupabaseDashboardUrl,
} from '../../lib/supabase';

interface StaffLoginProps {
  onLoginSuccess: (user: StaffUser) => void;
  onCancel: () => void;
}

export const StaffLogin: React.FC<StaffLoginProps> = ({ onLoginSuccess }) => {
  const isConfigured = isSupabaseConfigured();
  const rawUrl = getSupabaseEnv().url;
  const hasDashboardUrlError = isSupabaseDashboardUrl(rawUrl);

  const [setupRequired, setSetupRequired] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    authService
      .getSharedPasswordStatus()
      .then((status) => {
        if (mounted && status.setupRequired) {
          setSetupRequired(true);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const normalized = password.normalize('NFKC').trim();
    if (!normalized) {
      setErrorMessage('パスワードを入力してください。 [STAFF_PASSWORD_EMPTY]');
      return;
    }

    if (setupRequired) {
      const normalizedConfirm = confirmPassword.normalize('NFKC').trim();
      if (normalized.length < 4) {
        setErrorMessage('共通パスワードは4文字以上で入力してください。');
        return;
      }
      if (normalized !== normalizedConfirm) {
        setErrorMessage('確認用パスワードが一致しません。');
        return;
      }

      setIsLoading(true);
      try {
        const setupRes = await authService.setupSharedPassword(normalized, normalizedConfirm);
        if (!setupRes.ok) {
          setErrorMessage(setupRes.error || '初期設定に失敗しました。');
          return;
        }
        setSetupRequired(false);
        const loginRes = await authService.signInWithPassword(normalized);
        if (loginRes.error || !loginRes.user) {
          setErrorMessage(loginRes.error || 'ログインに失敗しました。');
        } else {
          onLoginSuccess(loginRes.user);
        }
      } catch (err: any) {
        setErrorMessage(err?.message || '予期せぬエラーが発生しました。');
      } finally {
        setIsLoading(false);
      }
      return;
    }

    setIsLoading(true);
    try {
      const result = await authService.signInWithPassword(normalized);
      if (result.setupRequired) {
        setSetupRequired(true);
        setErrorMessage(null);
        return;
      }
      if (result.error || !result.user) {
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
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
        <div className="text-center space-y-1.5">
          <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-2xl mx-auto flex items-center justify-center border border-rose-100 shadow-xs">
            {setupRequired ? (
              <KeyRound className="w-6 h-6" />
            ) : (
              <ShieldCheck className="w-6 h-6" />
            )}
          </div>
          <h1 className="text-base font-bold text-slate-900">
            {setupRequired ? '共通パスワード 初期設定' : 'スタッフ専用 ログイン'}
          </h1>
          <p className="text-xs text-slate-500">
            サクラ整骨院 ダイエット指導管理ポータル
          </p>
        </div>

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

        {setupRequired && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-xs text-amber-900">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              環境変数 STAFF_SHARED_PASSWORD が未設定のため、初回のみこの環境で使用する共通パスワードを設定してください（設定後はそのままログインされます）。
            </span>
          </div>
        )}

        {hasDashboardUrlError && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-xs text-amber-900">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              SupabaseのURLに管理画面URL（supabase.com/dashboard）が設定されています。Project Settings &gt; API の Project URL（https://〇〇〇.supabase.co）を設定してください。
            </span>
          </div>
        )}

        {errorMessage && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-800">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">
              {setupRequired ? '設定する共通パスワード（4文字以上）' : 'スタッフ共通パスワード'}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-10 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-500 focus:outline-none transition-all font-mono"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'パスワードを隠す' : 'パスワードを表示'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {setupRequired && (
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                共通パスワード（確認）
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="もう一度入力"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-500 focus:outline-none transition-all font-mono"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-2.5 px-4 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
          >
            {isLoading ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                {setupRequired ? '設定・ログイン中...' : '認証確認中...'}
              </>
            ) : setupRequired ? (
              '共通パスワードを設定してログイン'
            ) : (
              'ログイン'
            )}
          </button>
        </form>

        <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 space-y-1 leading-relaxed">
          <p className="flex items-center gap-1 font-semibold text-slate-700">
            <CheckCircle2 className="w-3.5 h-3.5 text-rose-500" />
            患者カルテ保護と自動ログインについて
          </p>
          <p>
            一度ログインした端末ではセッションが自動保持され、次回以降はログアウトしない限りログイン操作なしでご利用いただけます。
          </p>
        </div>
      </div>
    </div>
  );
};
