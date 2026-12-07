import React, { useState, useEffect } from 'react';
import {
  Download,
  Upload,
  ShieldCheck,
  FileText,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Copy,
  X,
  Users,
  UtensilsCrossed,
  Scale,
  Target,
  Activity,
  MessageSquare,
  Lock,
  Loader2,
  FileCheck,
  RefreshCw,
} from 'lucide-react';
import {
  backupService,
  BackupSummary,
  BackupValidationResult,
  RestoreResult,
} from '../../services/backupService';

interface DataBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DataBackupModal: React.FC<DataBackupModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<'export' | 'verify'>('export');

  // エクスポート側ステート
  const [summary, setSummary] = useState<BackupSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadSuccess, setDownloadSuccess] = useState<{
    filename: string;
    checksum: string;
    fileSizeBytes: number;
  } | null>(null);
  const [copiedSuccess, setCopiedSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // 検証・復元プレビュー側ステート
  const [inputJsonText, setInputJsonText] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<BackupValidationResult | null>(null);
  const [dryRunResult, setDryRunResult] = useState<RestoreResult | null>(null);
  const [isDryRunning, setIsDryRunning] = useState(false);

  // モーダル表示時に安全にサマリー情報を生成
  useEffect(() => {
    if (!isOpen) {
      setDownloadSuccess(null);
      setCopiedSuccess(false);
      setErrorMessage(null);
      setValidationResult(null);
      setDryRunResult(null);
      setInputJsonText('');
      setUploadedFileName(null);
      return;
    }

    let isMounted = true;
    setIsLoading(true);
    setErrorMessage(null);

    backupService
      .getSummary()
      .then((res) => {
        if (isMounted) {
          setSummary(res);
          setIsLoading(false);
        }
      })
      .catch((err) => {
        if (isMounted) {
          console.error('[DataBackupModal] Failed to load summary:', err);
          setErrorMessage('バックアップ情報の集計中にエラーが発生しました。');
          setIsLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  // JSONダウンロード実行ハンドラー
  const handleDownload = async () => {
    setIsDownloading(true);
    setErrorMessage(null);
    try {
      const result = await backupService.downloadBackupJson();
      setDownloadSuccess({
        filename: result.filename,
        checksum: result.backupData.metadata.checksum,
        fileSizeBytes: result.fileSizeBytes,
      });
    } catch (err: any) {
      console.error('[DataBackupModal] Download error:', err);
      setErrorMessage(err?.message || 'バックアップファイルのダウンロードに失敗しました。');
    } finally {
      setIsDownloading(false);
    }
  };

  // クリップボードへコピーハンドラー
  const handleCopyToClipboard = async () => {
    try {
      const backupData = await backupService.generateBackup();
      const jsonString = JSON.stringify(backupData, null, 2);
      await navigator.clipboard.writeText(jsonString);
      setCopiedSuccess(true);
      setTimeout(() => setCopiedSuccess(false), 3000);
    } catch (err: any) {
      console.error('[DataBackupModal] Clipboard error:', err);
      setErrorMessage('クリップボードへのコピーに失敗しました。');
    }
  };

  // ファイル読み込みハンドラー
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadedFileName(file.name);
    setValidationResult(null);
    setDryRunResult(null);
    setErrorMessage(null);

    const reader = new FileReader();
    reader.onload = async (event) => {
      const content = event.target?.result as string;
      setInputJsonText(content);
      await runValidation(content);
    };
    reader.onerror = () => {
      setErrorMessage('ファイルの読み込みに失敗しました。');
    };
    reader.readAsText(file);
  };

  // バリデーション実行ハンドラー
  const runValidation = async (textToValidate: string) => {
    if (!textToValidate.trim()) {
      setErrorMessage('検証するJSONデータを入力またはアップロードしてください。');
      return;
    }

    setIsValidating(true);
    setErrorMessage(null);
    setDryRunResult(null);

    try {
      const result = await backupService.validateBackupJson(textToValidate);
      setValidationResult(result);
    } catch (err: any) {
      console.error('[DataBackupModal] Validation error:', err);
      setErrorMessage(`検証処理中にエラーが発生しました: ${err.message}`);
    } finally {
      setIsValidating(false);
    }
  };

  // 復元シミュレーション（Dry-run）ハンドラー
  const handleDryRunSimulation = async () => {
    if (!inputJsonText.trim()) return;

    setIsDryRunning(true);
    try {
      const result = await backupService.restoreBackup({
        backupJson: inputJsonText,
        dryRun: true,
      });
      setDryRunResult(result);
    } catch (err: any) {
      console.error('[DataBackupModal] DryRun error:', err);
      setErrorMessage(`復元シミュレーション中にエラーが発生しました: ${err.message}`);
    } finally {
      setIsDryRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 flex flex-col my-6 max-h-[90vh]">
        {/* モーダルヘッダー */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex items-start justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
                患者データ安全バックアップ・復元
              </h2>
              <p className="text-[11px] text-slate-500">
                サクラ整骨院 4ヶ月ダイエット指導アプリ · LocalStorageデータ保全
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* タブ切り替え */}
        <div className="flex border-b border-slate-200 bg-slate-50/70 px-4 pt-2 gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'export'
                ? 'border-emerald-600 text-emerald-700 bg-white rounded-t-xl shadow-xs'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>データ書き出し (JSON保存)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('verify')}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'verify'
                ? 'border-emerald-600 text-emerald-700 bg-white rounded-t-xl shadow-xs'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>データ検証・復元プレビュー</span>
          </button>
        </div>

        {/* モーダルコンテンツ */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {activeTab === 'export' ? (
            /* ===== エクスポートタブ ===== */
            <>
              {/* 安全方針バナー */}
              <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-2xl space-y-1.5 text-emerald-950">
                <div className="font-bold flex items-center gap-1.5 text-emerald-900">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>完全読み取り専用 (Read-Only) 保証</span>
                </div>
                <p className="text-[11px] leading-relaxed text-emerald-800">
                  本機能はブラウザ（LocalStorage）に保存されているデータを<strong>読み取るのみ</strong>です。
                  既存の患者カルテや記録の追加・編集・削除・消去は一切行われません。
                </p>
              </div>

              {/* サマリー・プレビューカード */}
              {isLoading ? (
                <div className="py-8 text-center space-y-2">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-600 mx-auto" />
                  <p className="text-slate-500 text-[11px]">LocalStorage内の全データをスキャン中...</p>
                </div>
              ) : summary ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-slate-700 font-bold px-1">
                    <span className="flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-slate-500" />
                      エクスポート対象データ内訳
                    </span>
                    <span className="text-[10px] text-slate-400 font-normal">
                      推定容量: {(summary.fileSizeBytesEstimate / 1024).toFixed(1)} KB
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="bg-slate-50 border border-slate-200/80 p-2.5 rounded-xl">
                      <div className="flex items-center gap-1 text-[10px] text-slate-500 font-medium">
                        <Users className="w-3 h-3 text-rose-500" />
                        患者カルテ
                      </div>
                      <div className="text-base font-black text-slate-900 mt-0.5">
                        {summary.recordCounts.patients} <span className="text-[10px] font-normal text-slate-500">名</span>
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200/80 p-2.5 rounded-xl">
                      <div className="flex items-center gap-1 text-[10px] text-slate-500 font-medium">
                        <UtensilsCrossed className="w-3 h-3 text-amber-500" />
                        食事記録
                      </div>
                      <div className="text-base font-black text-slate-900 mt-0.5">
                        {summary.recordCounts.meals} <span className="text-[10px] font-normal text-slate-500">件</span>
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200/80 p-2.5 rounded-xl">
                      <div className="flex items-center gap-1 text-[10px] text-slate-500 font-medium">
                        <Scale className="w-3 h-3 text-indigo-500" />
                        InBody測定
                      </div>
                      <div className="text-base font-black text-slate-900 mt-0.5">
                        {summary.recordCounts.inbodyRecords} <span className="text-[10px] font-normal text-slate-500">件</span>
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200/80 p-2.5 rounded-xl">
                      <div className="flex items-center gap-1 text-[10px] text-slate-500 font-medium">
                        <MessageSquare className="w-3 h-3 text-emerald-500" />
                        相談履歴
                      </div>
                      <div className="text-base font-black text-slate-900 mt-0.5">
                        {summary.recordCounts.consultations} <span className="text-[10px] font-normal text-slate-500">件</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                    <div className="bg-slate-50 p-2 rounded-xl border border-slate-200 flex justify-between items-center">
                      <span className="text-slate-500 flex items-center gap-1">
                        <Target className="w-3 h-3 text-teal-500" /> 週次目標
                      </span>
                      <span className="font-bold text-slate-800">{summary.recordCounts.weeklyGoals} 件</span>
                    </div>

                    <div className="bg-slate-50 p-2 rounded-xl border border-slate-200 flex justify-between items-center">
                      <span className="text-slate-500 flex items-center gap-1">
                        <Activity className="w-3 h-3 text-blue-500" /> 身体計測
                      </span>
                      <span className="font-bold text-slate-800">{summary.recordCounts.bodyMeasurements} 件</span>
                    </div>

                    <div className="bg-slate-50 p-2 rounded-xl border border-slate-200 flex justify-between items-center col-span-2 sm:col-span-1">
                      <span className="text-slate-500 flex items-center gap-1">
                        <Lock className="w-3 h-3 text-purple-500" /> 監査ログ
                      </span>
                      <span className="font-bold text-slate-800">{summary.recordCounts.auditLogs} 件</span>
                    </div>
                  </div>

                  {/* 登録患者一覧プレビュー */}
                  <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 space-y-1.5">
                    <div className="text-[10px] font-bold text-slate-500">対象患者カルテ:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {summary.patientsList.map((p) => (
                        <span
                          key={p.id}
                          className="px-2 py-0.5 bg-white border border-slate-200 text-slate-700 rounded-md text-[10px] font-medium"
                        >
                          {p.name} 様 ({p.id})
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* ダウンロード成功表示 */}
              {downloadSuccess && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-1 text-emerald-950">
                  <div className="flex items-center gap-1.5 font-bold text-emerald-800">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>バックアップJSONファイルを正常に出力しました</span>
                  </div>
                  <div className="text-[10px] font-mono bg-white/70 p-2 rounded-xl border border-emerald-200/50 space-y-0.5 break-all">
                    <div>ファイル名: <strong>{downloadSuccess.filename}</strong></div>
                    <div>サイズ: {(downloadSuccess.fileSizeBytes / 1024).toFixed(1)} KB</div>
                    <div>SHA-256: {downloadSuccess.checksum}</div>
                  </div>
                </div>
              )}
            </>
          ) : (
            /* ===== 検証・復元プレビュータブ ===== */
            <>
              {/* STEP 54 安全条件案内 */}
              <div className="p-3 bg-amber-50/90 border border-amber-200 rounded-2xl space-y-1.5 text-amber-950">
                <div className="font-bold flex items-center gap-1.5 text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>STEP 54 安全保護ルール：実データへの自動上書きは行われません</span>
                </div>
                <p className="text-[11px] leading-relaxed text-amber-800">
                  バックアップファイルの構文・バージョン・SHA-256完全性・参照整合性を厳密に検査し、プレビューを提示します。
                  今回のSTEP 54では実データへの直接上書きは行わず、シミュレーション（Dry-Run）で復元予定件数を確認できます。
                </p>
              </div>

              {/* ファイル選択 ＆ 入力 */}
              <div className="space-y-2">
                <label className="block font-bold text-slate-700 text-xs">
                  バックアップJSONファイルを選択、または内容を貼り付け
                </label>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer border border-slate-300 transition-all">
                    <Upload className="w-3.5 h-3.5 text-slate-500" />
                    <span>ファイルを選択 (.json)</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                  {uploadedFileName && (
                    <span className="text-[11px] text-slate-600 font-medium truncate max-w-[200px]">
                      選択中: {uploadedFileName}
                    </span>
                  )}
                </div>

                <textarea
                  rows={4}
                  placeholder='{"metadata": {...}, "data": {...}}'
                  value={inputJsonText}
                  onChange={(e) => {
                    setInputJsonText(e.target.value);
                    setValidationResult(null);
                    setDryRunResult(null);
                  }}
                  className="w-full p-2.5 text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-emerald-500 focus:outline-none transition-all"
                />

                <button
                  type="button"
                  disabled={isValidating || !inputJsonText.trim()}
                  onClick={() => runValidation(inputJsonText)}
                  className="w-full py-2 bg-slate-800 hover:bg-slate-900 disabled:bg-slate-300 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-xs"
                >
                  {isValidating ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>検証中 (構文 / SHA-256 / 参照整合性)...</span>
                    </>
                  ) : (
                    <>
                      <FileCheck className="w-3.5 h-3.5" />
                      <span>バックアップJSONの完全性を検証する</span>
                    </>
                  )}
                </button>
              </div>

              {/* バリデーション結果表示 */}
              {validationResult && (
                <div className="space-y-3 pt-2 border-t border-slate-200">
                  {validationResult.isValid ? (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-1.5 text-emerald-950">
                      <div className="font-bold flex items-center gap-1.5 text-emerald-800 text-xs">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span>完全性検証に合格（SHA-256チェックサム一致・構文正常）</span>
                      </div>
                      <div className="text-[10px] space-y-0.5 text-emerald-900">
                        <div>・アプリバージョン: {validationResult.preview?.appVersion}</div>
                        <div>・スキーマバージョン: {validationResult.preview?.schemaVersion}</div>
                        <div>・SHA-256検証: 正常合致 ({validationResult.preview?.expectedChecksum})</div>
                        <div>・作成日時: {validationResult.preview?.exportTimestampJst || '不明'}</div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl space-y-1.5 text-rose-950">
                      <div className="font-bold flex items-center gap-1.5 text-rose-800 text-xs">
                        <AlertCircle className="w-4 h-4 text-rose-600" />
                        <span>完全性検証エラー（不正データまたは破損ファイルを拒否しました）</span>
                      </div>
                      <ul className="text-[10px] list-disc pl-4 space-y-0.5 text-rose-900">
                        {validationResult.errors.map((err, idx) => (
                          <li key={idx}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* 警告表示（孤立レコード等） */}
                  {validationResult.warnings.length > 0 && (
                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl space-y-1 text-amber-950">
                      <div className="font-bold flex items-center gap-1 text-[11px] text-amber-800">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                        <span>注意事項（孤立参照または拡張フィールド）</span>
                      </div>
                      <ul className="text-[10px] list-disc pl-4 space-y-0.5 text-amber-900">
                        {validationResult.warnings.map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* プレビュー件数内訳 */}
                  {validationResult.preview && (
                    <div className="space-y-2">
                      <div className="font-bold text-slate-700 text-[11px]">復元対象件数プレビュー:</div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                        <div className="bg-slate-50 p-2 rounded-xl border border-slate-200 text-center">
                          <div className="text-slate-500">患者数</div>
                          <div className="text-sm font-black text-slate-900">{validationResult.preview.patientCount}名</div>
                        </div>
                        <div className="bg-slate-50 p-2 rounded-xl border border-slate-200 text-center">
                          <div className="text-slate-500">食事記録</div>
                          <div className="text-sm font-black text-slate-900">{validationResult.preview.mealCount}件</div>
                        </div>
                        <div className="bg-slate-50 p-2 rounded-xl border border-slate-200 text-center">
                          <div className="text-slate-500">InBody記録</div>
                          <div className="text-sm font-black text-slate-900">{validationResult.preview.inbodyCount}件</div>
                        </div>
                        <div className="bg-slate-50 p-2 rounded-xl border border-slate-200 text-center">
                          <div className="text-slate-500">相談履歴</div>
                          <div className="text-sm font-black text-slate-900">{validationResult.preview.consultationCount}件</div>
                        </div>
                      </div>

                      {validationResult.preview.patientNames.length > 0 && (
                        <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-[10px]">
                          <span className="font-bold text-slate-600">含まれる患者: </span>
                          <span className="text-slate-800">{validationResult.preview.patientNames.join(', ')}</span>
                        </div>
                      )}

                      {/* 復元シミュレーション実行ボタン */}
                      {validationResult.isValid && (
                        <div className="pt-2">
                          <button
                            type="button"
                            disabled={isDryRunning}
                            onClick={handleDryRunSimulation}
                            className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-xs"
                          >
                            {isDryRunning ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>シミュレーション中...</span>
                              </>
                            ) : (
                              <>
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>復元シミュレーション（Dry-Run）を実行</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Dry-run結果 */}
                  {dryRunResult && (
                    <div className="p-3 bg-blue-50 border border-blue-200 rounded-2xl text-[11px] text-blue-950 space-y-1">
                      <div className="font-bold text-blue-900 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
                        <span>シミュレーション完了（実LocalStorageへの書き込みは行われていません）</span>
                      </div>
                      <div className="text-[10px] text-blue-800 space-y-0.5">
                        <div>・患者データ: {dryRunResult.restoredCounts.patients}件 復元可能</div>
                        <div>・食事データ: {dryRunResult.restoredCounts.meals}件 復元可能</div>
                        <div>・InBodyデータ: {dryRunResult.restoredCounts.inbodyRecords}件 復元可能</div>
                        <div>・目標・相談: {(dryRunResult.restoredCounts.weeklyGoals || 0) + (dryRunResult.restoredCounts.consultations || 0)}件 復元可能</div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* モーダルアクションフッター */}
        <div className="p-4 border-t border-slate-100 flex flex-col-reverse sm:flex-row items-center justify-between gap-2 bg-slate-50/50 rounded-b-3xl">
          {activeTab === 'export' ? (
            <>
              <button
                type="button"
                onClick={handleCopyToClipboard}
                disabled={isLoading}
                className="w-full sm:w-auto px-3 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all shadow-xs disabled:opacity-50"
              >
                {copiedSuccess ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-700 font-bold">コピー完了！</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                    <span>JSONをコピー</span>
                  </>
                )}
              </button>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 sm:flex-initial px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-semibold transition-all"
                >
                  閉じる
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={isLoading || isDownloading}
                  className="flex-1 sm:flex-initial px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-1.5"
                >
                  {isDownloading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>出力中...</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      <span>JSONを保存する</span>
                    </>
                  )}
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-end gap-2 w-full">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-semibold transition-all"
              >
                閉じる
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
