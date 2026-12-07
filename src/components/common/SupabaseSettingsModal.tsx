import React, { useState, useEffect } from 'react';
import {
  Database,
  X,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Lock,
} from 'lucide-react';
import { dataService } from '../../services/dataService';
import { saveSupabaseClientKey } from '../../lib/supabase';

interface SupabaseSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnectionUpdated?: () => void;
}

export const SupabaseSettingsModal: React.FC<SupabaseSettingsModalProps> = ({
  isOpen,
  onClose,
  onConnectionUpdated,
}) => {
  const [anonKeyInput, setAnonKeyInput] = useState('');
  const [keySavedMessage, setKeySavedMessage] = useState(false);
  const [testResult, setTestResult] = useState<{
    tested: boolean;
    loading: boolean;
    success: boolean;
    message: string;
    details?: string;
  }>({
    tested: false,
    loading: false,
    success: false,
    message: '',
  });

  useEffect(() => {
    if (!isOpen) {
      setAnonKeyInput('');
      setKeySavedMessage(false);
      setTestResult({
        tested: false,
        loading: false,
        success: false,
        message: '',
      });
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isConnected = dataService.isSupabaseConnected();

  const handleTestConnection = async () => {
    setTestResult({
      tested: true,
      loading: true,
      success: false,
      message: 'Supabaseサーバーへの疎通を確認中...',
    });

    try {
      const res = await dataService.testSupabaseConnection();
      setTestResult({
        tested: true,
        loading: false,
        success: res.connected,
        message: res.message,
        details: res.details,
      });
    } catch (e: any) {
      setTestResult({
        tested: true,
        loading: false,
        success: false,
        message: '接続確認中に例外が発生しました。',
        details: e?.message,
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/40 backdrop-blur-xs animate-fade-in overflow-y-auto">
      <div className="bg-white w-full max-w-md rounded-2xl shadow-xl border border-slate-200 overflow-hidden my-auto">
        <div className="flex items-center justify-between px-4 py-3 bg-slate-50 border-b border-slate-200">
          <div className="flex items-center gap-1.5">
            <Database className="w-4 h-4 text-rose-600" />
            <h3 className="text-sm font-bold text-slate-800">
              データベース接続確認・設定
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 text-xs space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-800">接続ステータス</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                isConnected
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                  : 'bg-slate-100 text-slate-700 border border-slate-200'
              }`}
            >
              {isConnected
                ? 'Supabase 設定検知'
                : 'ローカル永続化モード（設定待ち）'}
            </span>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            環境変数{' '}
            <code className="bg-slate-200/80 px-1 py-0.5 rounded text-[10px] font-mono text-slate-800">
              VITE_SUPABASE_URL
            </code>{' '}
            と{' '}
            <code className="bg-slate-200/80 px-1 py-0.5 rounded text-[10px] font-mono text-slate-800">
              VITE_SUPABASE_ANON_KEY
            </code>{' '}
            を設定すると、クラウドのPostgreSQLデータベースと自動的に同期します。未設定時でもブラウザ内ローカルストレージで全データが安全に保持されます。
          </p>

          <div className="pt-1 flex items-center justify-between">
            <span className="text-[11px] text-slate-600 font-medium">
              Supabase通信確認:
            </span>
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testResult.loading}
              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${testResult.loading ? 'animate-spin' : ''}`}
              />
              {testResult.loading ? '接続テスト中...' : '接続テストを実行'}
            </button>
          </div>

          {testResult.tested && (
            <div
              className={`p-3 rounded-xl border text-xs space-y-1 transition-all ${
                testResult.success
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-1.5 font-bold">
                {testResult.success ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>接続成功: Supabase PostgreSQLと同期可能です</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>接続ステータス</span>
                  </>
                )}
              </div>
              <div className="text-[11px] leading-relaxed pl-5">
                {testResult.message}
              </div>
              {testResult.details && (
                <div className="text-[10px] font-mono bg-white/70 p-1.5 rounded border border-amber-300/50 mt-1 pl-2 text-amber-950 break-all">
                  詳細: {testResult.details}
                </div>
              )}
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>端末内での直接キー設定（チャット非送信・完全非公開）</span>
            </div>
            <p className="text-[10px] text-slate-500 leading-normal">
              .envエディタが開けない場合、下の入力欄に anon key を貼り付けて保存できます。入力されたキーはお使いのブラウザ内のみに保持され、環境変数や認証設定は変更しません。
            </p>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  placeholder="Supabase anon public key (eyJ...)"
                  value={anonKeyInput}
                  onChange={(e) => setAnonKeyInput(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-rose-400 focus:outline-none transition-all font-mono"
                />
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (!anonKeyInput.trim()) return;
                  saveSupabaseClientKey(anonKeyInput.trim());
                  setKeySavedMessage(true);
                  await handleTestConnection();
                  setAnonKeyInput('');
                  if (onConnectionUpdated) {
                    onConnectionUpdated();
                  }
                  setTimeout(() => setKeySavedMessage(false), 4000);
                }}
                disabled={!anonKeyInput.trim() || testResult.loading}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 disabled:bg-slate-300 text-white text-xs font-bold rounded-xl whitespace-nowrap transition-all shadow-xs cursor-pointer"
              >
                保存してテスト
              </button>
            </div>
            {keySavedMessage && (
              <p className="text-[10px] text-emerald-600 font-bold flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                端末内にキーを安全に保存しました
              </p>
            )}
          </div>

          <div className="pt-2 flex justify-end border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-slate-600 bg-slate-100 hover:bg-slate-200 text-xs font-semibold cursor-pointer"
            >
              閉じる
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
