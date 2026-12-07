import React, { useState } from 'react';
import { Patient } from '../../types';
import { Settings, User, Phone, MapPin, Calendar, FileText, CheckCircle2, AlertCircle, RefreshCw, Key, Lock, ShieldCheck, Download } from 'lucide-react';
import { dataService } from '../../services/dataService';
import { saveSupabaseClientKey, getSupabaseEnv } from '../../lib/supabase';
import { DataBackupModal } from '../common/DataBackupModal';

interface PatientSettingsProps {
  patient: Patient;
}

export const PatientSettings: React.FC<PatientSettingsProps> = ({ patient }) => {
  const [anonKeyInput, setAnonKeyInput] = useState('');
  const [keySavedMessage, setKeySavedMessage] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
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
    <div className="space-y-4 pb-20">
      <div>
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
          <Settings className="w-4 h-4 text-rose-600" />
          プログラム設定・会員情報
        </h2>
        <p className="text-xs text-slate-500">
          受講中のコース情報および登録プロフィール
        </p>
      </div>

      {/* 会員情報カード */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
          <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center font-bold text-base">
            <User className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs text-slate-400 font-medium">{patient.nameKana}</div>
            <div className="text-base font-bold text-slate-900">{patient.name} 様</div>
            <div className="text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full inline-block mt-0.5 font-semibold">
              受講中（アクティブ）
            </div>
          </div>
        </div>

        <div className="space-y-2 text-xs">
          <div className="flex justify-between py-1 border-b border-slate-50">
            <span className="text-slate-500">身長</span>
            <span className="font-semibold text-slate-800">
              {patient.profile?.height ? `${patient.profile.height} cm` : '未登録'}
            </span>
          </div>
          <div className="flex justify-between py-1 border-b border-slate-50">
            <span className="text-slate-500">プログラム期間</span>
            <span className="font-semibold text-slate-800">
              {patient.programStartDate} 〜 {patient.programEndDate} (4ヶ月)
            </span>
          </div>
          <div className="flex justify-between py-1 border-b border-slate-50">
            <span className="text-slate-500">現在週数</span>
            <span className="font-semibold text-slate-800">第 {patient.currentWeek} 週</span>
          </div>
          <div className="flex justify-between py-1 border-b border-slate-50">
            <span className="text-slate-500">担当スタッフ</span>
            <span className="font-semibold text-rose-700">{patient.assignedStaffName}</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-slate-500">アレルギー・既往歴</span>
            <span className="font-semibold text-slate-800">
              {patient.profile.allergies?.join(', ') || 'なし'}
            </span>
          </div>
        </div>
      </div>

      {/* 整骨院情報 */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-2.5">
        <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-rose-600" />
          通院先：サクラ整骨院
        </h3>
        <p className="text-[11px] text-slate-600 leading-relaxed">
          骨盤・姿勢矯正と科学的PFC栄養指導を組み合わせた4ヶ月体質改善ダイエット
        </p>
        <div className="text-xs space-y-1.5 pt-1 text-slate-700">
          <div className="flex items-center gap-2">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <span>次回InBody計測予約: 2026年10月6日 (火) 14:00</span>
          </div>
          <div className="flex items-center gap-2">
            <Phone className="w-3.5 h-3.5 text-slate-400" />
            <span>TEL: 03-XXXX-XXXX（予約変更・緊急連絡）</span>
          </div>
        </div>
      </div>

      {/* データベース永続化ステータス & 接続テスト */}
      <div className="bg-white border border-slate-200 p-4 rounded-2xl text-xs space-y-3 shadow-xs">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-bold text-slate-800">
            <FileText className="w-4 h-4 text-rose-600" />
            データベース接続状況
          </span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
              dataService.isSupabaseConnected()
                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                : 'bg-slate-100 text-slate-700 border border-slate-200'
            }`}
          >
            {dataService.isSupabaseConnected()
              ? 'Supabase 設定検知'
              : 'ローカル永続化モード（設定待ち）'}
          </span>
        </div>

        <p className="text-[11px] text-slate-500 leading-relaxed bg-slate-50 p-2.5 rounded-xl border border-slate-100">
          環境変数 <code className="bg-slate-200/80 px-1 py-0.5 rounded text-[10px] font-mono text-slate-800">VITE_SUPABASE_URL</code> と{' '}
          <code className="bg-slate-200/80 px-1 py-0.5 rounded text-[10px] font-mono text-slate-800">VITE_SUPABASE_ANON_KEY</code>{' '}
          を設定すると、クラウドのPostgreSQLデータベースと自動的に同期します。未設定時でもブラウザ内ローカルストレージで全データが安全に保持されます。
        </p>

        {/* 接続テスト実行ボタン */}
        <div className="pt-1 flex items-center justify-between">
          <span className="text-[11px] text-slate-600 font-medium">
            Supabase通信確認:
          </span>
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={testResult.loading}
            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold shadow-xs transition-all flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testResult.loading ? 'animate-spin' : ''}`} />
            {testResult.loading ? '接続テスト中...' : '接続テストを実行'}
          </button>
        </div>

        {/* テスト結果表示カード */}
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

        {/* 端末内プライベートキー設定（AIチャットにキーを送信せず安全に入力可能） */}
        <div className="mt-2 pt-3 border-t border-slate-100 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>端末内での直接キー設定（チャット非送信・完全非公開）</span>
          </div>
          <p className="text-[10px] text-slate-500 leading-normal">
            .envエディタが開けない場合、下の入力欄に anon key を貼り付けて保存できます。入力されたキーは<strong>AIやチャットに一切送信されず</strong>、お使いのブラウザ内のみに暗号保持されます。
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
                setTimeout(() => setKeySavedMessage(false), 4000);
              }}
              disabled={!anonKeyInput.trim() || testResult.loading}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 disabled:bg-slate-300 text-white text-xs font-bold rounded-xl whitespace-nowrap transition-all shadow-xs"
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
      </div>

      {/* 既存患者データ保全・JSONバックアップ（完全読み取り専用） */}
      <div className="bg-white border border-emerald-200 p-4 rounded-2xl text-xs space-y-3 shadow-xs">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-bold text-slate-800">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            患者データ安全バックアップ (JSON保存)
          </span>
          <span className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full font-semibold">
            完全読み取り専用
          </span>
        </div>
        <p className="text-[11px] text-slate-500 leading-relaxed bg-slate-50 p-2.5 rounded-xl border border-slate-100">
          ブラウザ内に保存されている全患者カルテ（佐藤 美咲 様ほか）・食事記録・InBody測定・目標・身体測定データを、構造化されたJSONファイルとしてローカルPCにダウンロード保存します。既存データへの変更・削除は一切ありません。
        </p>
        <button
          type="button"
          onClick={() => setIsBackupModalOpen(true)}
          className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>データバックアップ画面を開く</span>
        </button>
      </div>

      {/* バックアップモーダル */}
      <DataBackupModal
        isOpen={isBackupModalOpen}
        onClose={() => setIsBackupModalOpen(false)}
      />
    </div>
  );
};
