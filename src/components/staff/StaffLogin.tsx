import React, { useState, useEffect } from 'react';
import {
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Activity,
  Mail,
  UserPlus,
  User,
  KeyRound,
  Copy,
  RefreshCw,
  LogOut,
  Clock,
} from 'lucide-react';
import {
  authService,
  PendingStaffApprovalInfo,
  StaffUser,
} from '../../services/authService';
import {
  getSupabaseEnv,
  isSupabaseConfigured,
  isSupabaseDashboardUrl,
} from '../../lib/supabase';

interface StaffLoginProps {
  onLoginSuccess: (user: StaffUser) => void;
  onCancel: () => void;
}

type AuthMode = 'email' | 'register' | 'shared';

export const StaffLogin: React.FC<StaffLoginProps> = ({ onLoginSuccess }) => {
  const isConfigured = isSupabaseConfigured();
  const rawUrl = getSupabaseEnv().url;
  const hasDashboardUrlError = isSupabaseDashboardUrl(rawUrl);

  const [mode, setMode] = useState<AuthMode>(isConfigured ? 'email' : 'shared');
  const [pendingInfo, setPendingInfo] = useState<PendingStaffApprovalInfo | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  // 個別ログイン state
  const [email, setEmail] = useState('');
  const [individualPassword, setIndividualPassword] = useState('');
  const [showIndividualPassword, setShowIndividualPassword] = useState(false);

  // 共通パスワードログイン state（既存方式維持）
  const [sharedPassword, setSharedPassword] = useState('');
  const [showSharedPassword, setShowSharedPassword] = useState(false);

  // 初回登録 state
  const [regName, setRegName] = useState('');
  const [regTitle, setRegTitle] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPasswordConfirm, setRegPasswordConfirm] = useState('');
  const [regCode, setRegCode] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isConfigured) return;
    let mounted = true;
    authService
      .getPendingApprovalInfo()
      .then((info) => {
        if (mounted && info) {
          setPendingInfo(info);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [isConfigured]);

  const resetMessages = () => {
    setErrorMessage(null);
    setInfoMessage(null);
  };

  const handleModeSwitch = (nextMode: AuthMode) => {
    setMode(nextMode);
    resetMessages();
  };

  // 個別アカウントログイン（次回以降自動ログイン維持）
  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    if (!email.trim()) {
      setErrorMessage('メールアドレスを入力してください。');
      return;
    }
    if (!individualPassword) {
      setErrorMessage('パスワードを入力してください。');
      return;
    }

    setIsLoading(true);
    try {
      const result = await authService.signInWithEmailAndPassword(email, individualPassword);
      if (result.pendingApproval && result.pendingInfo) {
        setPendingInfo(result.pendingInfo);
        setInfoMessage(result.error);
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

  // 共通パスワードログイン（既存機能維持）
  const handleSharedLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    if (!sharedPassword.trim()) {
      setErrorMessage('パスワードを入力してください。 [STAFF_PASSWORD_EMPTY]');
      return;
    }

    setIsLoading(true);
    try {
      const result = await authService.signInWithPassword(sharedPassword);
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

  // スマホからの初回登録（サーバー側登録コード検証＋Supabase Authサインアップ）
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    if (!regName.trim()) {
      setErrorMessage('お名前を入力してください。');
      return;
    }
    if (!regEmail.trim()) {
      setErrorMessage('メールアドレスを入力してください。');
      return;
    }
    if (regPassword.length < 8) {
      setErrorMessage('パスワードは8文字以上で設定してください。');
      return;
    }
    if (regPassword !== regPasswordConfirm) {
      setErrorMessage('確認用パスワードが一致しません。');
      return;
    }
    if (!regCode.trim()) {
      setErrorMessage('スタッフ登録コードを入力してください。');
      return;
    }

    setIsLoading(true);
    try {
      const res = await authService.registerStaffAccount({
        name: regName,
        email: regEmail,
        password: regPassword,
        title: regTitle,
        registrationCode: regCode,
      });

      if (!res.ok || !res.pendingInfo) {
        setErrorMessage(res.error || '初回登録に失敗しました。');
        return;
      }

      setPendingInfo(res.pendingInfo);
      setRegPassword('');
      setRegPasswordConfirm('');
      setRegCode('');
      setInfoMessage(
        res.pendingInfo.requiresEmailConfirmation
          ? '登録を受け付けました。確認メール内のリンクを開いたあと、管理者の承認をお待ちください。'
          : 'アカウント登録が完了しました。管理者のスタッフ承認が完了するまで患者データにはアクセスできません。'
      );
    } catch (err: any) {
      setErrorMessage(err?.message || '登録中に予期せぬエラーが発生しました。');
    } finally {
      setIsLoading(false);
    }
  };

  // 承認状態の再確認
  const handleCheckApprovalStatus = async () => {
    resetMessages();
    setIsLoading(true);
    try {
      const staffUser = await authService.getCurrentStaffUser();
      if (staffUser) {
        authService.clearPendingApprovalInfo();
        setPendingInfo(null);
        onLoginSuccess(staffUser);
        return;
      }

      const refreshedPending = await authService.getPendingApprovalInfo();
      if (refreshedPending) {
        setPendingInfo(refreshedPending);
      }
      setInfoMessage(
        refreshedPending?.requiresEmailConfirmation
          ? 'まだメール確認または管理者承認が完了していません。確認メールのリンクを開いた後、個別ログインをお試しください。'
          : 'まだ管理者による承認（staff_users登録）が完了していません。下記の登録ユーザーIDを管理者（院長）へ共有してください。'
      );
    } catch (err: any) {
      setErrorMessage(err?.message || '承認状態の確認に失敗しました。');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPendingAccount = async () => {
    resetMessages();
    setIsLoading(true);
    try {
      await authService.signOut();
      authService.clearPendingApprovalInfo();
      setPendingInfo(null);
      setMode('email');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyUserId = async () => {
    if (!pendingInfo?.authUserId) return;
    try {
      await navigator.clipboard.writeText(pendingInfo.authUserId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {}
  };

  // 承認待ち画面（未承認新規登録者は患者データへ一切アクセス不可）
  if (pendingInfo) {
    return (
      <div className="py-6 px-1">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-2xl mx-auto flex items-center justify-center border border-amber-200 shadow-xs">
              <Clock className="w-6 h-6" />
            </div>
            <h1 className="text-base font-bold text-slate-900">
              管理者承認待ち
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              初回登録は完了していますが、院長（管理者）による権限承認が完了するまで患者データは保護されアクセスできません。
            </p>
          </div>

          {infoMessage && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-xs text-amber-900">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{infoMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-800">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMessage}</span>
            </div>
          )}

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5 text-xs">
            <div>
              <div className="text-[11px] text-slate-500">氏名</div>
              <div className="font-semibold text-slate-800">{pendingInfo.name || '未設定'}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">メールアドレス</div>
              <div className="font-mono text-slate-800 break-all">{pendingInfo.email}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 mb-1">
                登録ユーザーID（管理者へ共有してください）
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-slate-700 break-all">
                  {pendingInfo.authUserId}
                </code>
                <button
                  type="button"
                  onClick={handleCopyUserId}
                  className="px-2.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-700 flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedId ? 'コピー済' : 'コピー'}
                </button>
              </div>
            </div>
          </div>

          {pendingInfo.requiresEmailConfirmation && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-[11px] text-blue-900 leading-relaxed">
              確認メールが届いている場合は、先にメール内の認証リンクをタップしてください。承認後「個別ログイン」からサインインすると次回以降は自動ログインになります。
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={isLoading}
              onClick={handleCheckApprovalStatus}
              className="w-full py-2.5 px-4 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              承認済みか再確認する
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={handleResetPendingAccount}
              className="w-full py-2 px-4 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              ログアウト・ログイン画面に戻る
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="py-6 px-1">
      {/* ログイン・登録カード */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
        {/* ヘッダーアイコン・タイトル */}
        <div className="text-center space-y-1.5">
          <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-2xl mx-auto flex items-center justify-center border border-rose-100 shadow-xs">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-base font-bold text-slate-900">
            スタッフ専用 ポータル認証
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

        {/* モード切替タブ */}
        <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => handleModeSwitch('email')}
            className={`py-2 px-1.5 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1 ${
              mode === 'email'
                ? 'bg-white text-rose-600 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Mail className="w-3.5 h-3.5 shrink-0" />
            個別ログイン
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('register')}
            className={`py-2 px-1.5 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1 ${
              mode === 'register'
                ? 'bg-white text-rose-600 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" />
            初回登録
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('shared')}
            className={`py-2 px-1.5 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1 ${
              mode === 'shared'
                ? 'bg-white text-rose-600 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            共通パス
          </button>
        </div>

        {hasDashboardUrlError && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-xs text-amber-900">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              SupabaseのURLに管理画面URL（supabase.com/dashboard）が設定されています。Project Settings &gt; API の Project URL（https://〇〇〇.supabase.co）を設定してください。
            </span>
          </div>
        )}

        {/* 情報・エラーアラート */}
        {infoMessage && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-xs text-amber-900">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{infoMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-800">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{errorMessage}</span>
          </div>
        )}

        {/* 1. 個別スタッフログインフォーム */}
        {mode === 'email' && (
          <form onSubmit={handleEmailLogin} className="space-y-4">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                メールアドレス
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="staff@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-500 focus:outline-none transition-all"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                パスワード
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showIndividualPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="••••••••"
                  value={individualPassword}
                  onChange={(e) => setIndividualPassword(e.target.value)}
                  className="w-full pl-9 pr-10 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-500 focus:outline-none transition-all font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowIndividualPassword(!showIndividualPassword)}
                  aria-label={showIndividualPassword ? 'パスワードを隠す' : 'パスワードを表示'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                >
                  {showIndividualPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading || !isConfigured}
              className="w-full py-2.5 px-4 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              {isLoading ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  認証確認中...
                </>
              ) : (
                'ログイン'
              )}
            </button>
          </form>
        )}

        {/* 2. スマホ初回登録フォーム */}
        {mode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                お名前 <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  placeholder="例: 山田 花子"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-500 focus:outline-none transition-all"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                メールアドレス <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="name@example.com"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-500 focus:outline-none transition-all"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                役職・担当（任意）
              </label>
              <input
                type="text"
                placeholder="例: 柔道整復師 / 管理栄養士 / 受付スタッフ"
                value={regTitle}
                onChange={(e) => setRegTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-500 focus:outline-none transition-all"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                パスワード（8文字以上） <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showRegPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="8文字以上"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  className="w-full pl-9 pr-10 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-500 focus:outline-none transition-all font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowRegPassword(!showRegPassword)}
                  aria-label={showRegPassword ? 'パスワードを隠す' : 'パスワードを表示'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                >
                  {showRegPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                パスワード（確認） <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showRegPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="もう一度入力"
                  value={regPasswordConfirm}
                  onChange={(e) => setRegPasswordConfirm(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-500 focus:outline-none transition-all font-mono"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                スタッフ登録コード <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="院長から案内されたコード"
                  value={regCode}
                  onChange={(e) => setRegCode(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-500 focus:outline-none transition-all font-mono"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading || !isConfigured}
              className="w-full py-2.5 px-4 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              {isLoading ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  登録処理中...
                </>
              ) : (
                '初回登録を申請する'
              )}
            </button>
          </form>
        )}

        {/* 3. 共通パスワードログインフォーム（既存機能維持） */}
        {mode === 'shared' && (
          <form onSubmit={handleSharedLogin} className="space-y-4">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                スタッフ共通パスワード
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showSharedPassword ? 'text' : 'password'}
                  required
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="••••••••"
                  value={sharedPassword}
                  onChange={(e) => setSharedPassword(e.target.value)}
                  className="w-full pl-9 pr-10 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-500 focus:outline-none transition-all font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowSharedPassword(!showSharedPassword)}
                  aria-label={showSharedPassword ? 'パスワードを隠す' : 'パスワードを表示'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                >
                  {showSharedPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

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
                'ログイン'
              )}
            </button>
          </form>
        )}

        {/* 案内注釈 */}
        <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 space-y-1 leading-relaxed">
          <p className="flex items-center gap-1 font-semibold text-slate-700">
            <CheckCircle2 className="w-3.5 h-3.5 text-rose-500" />
            患者カルテ保護と自動ログインについて
          </p>
          <p>
            {mode === 'register'
              ? '初回登録後はセキュリティ保護のため管理者（院長）の承認後に患者カルテが閲覧可能になります。'
              : '一度ログインした端末ではセッションが自動保持され、次回以降はログアウトしない限りログイン操作なしでご利用いただけます。'}
          </p>
        </div>
      </div>
    </div>
  );
};
