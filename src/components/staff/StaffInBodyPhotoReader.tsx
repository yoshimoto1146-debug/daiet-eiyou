import React, { useState, useRef, useMemo } from 'react';
import {
  Camera,
  Image as ImageIcon,
  Sparkles,
  AlertCircle,
  AlertTriangle,
  X,
  Loader2,
  CheckCircle2,
  ArrowDown,
  RotateCcw,
  FileSpreadsheet,
} from 'lucide-react';
import type { InBodySheetAnalysisResult } from '../../types';
import { dataService } from '../../services/dataService';
import {
  validateInBodyExtractedData,
  type FieldValidationWarning,
} from '../../utils/inbodyValidation';

interface StaffInBodyPhotoReaderProps {
  onApplyExtractedData: (data: InBodySheetAnalysisResult) => void;
  onCancel?: () => void;
}

export const StaffInBodyPhotoReader: React.FC<StaffInBodyPhotoReaderProps> = ({
  onApplyExtractedData,
  onCancel,
}) => {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageFileName, setImageFileName] = useState<string | null>(null);

  // 解析ステート
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [extractedData, setExtractedData] = useState<InBodySheetAnalysisResult | null>(null);
  const [isApplied, setIsApplied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  // バリデーション結果のメモ化
  const validationResult = useMemo(() => {
    if (!extractedData) return null;
    return validateInBodyExtractedData(extractedData);
  }, [extractedData]);

  // 各フィールドごとの警告マップ
  const warningMap = useMemo(() => {
    const map = new Map<keyof InBodySheetAnalysisResult, FieldValidationWarning>();
    if (validationResult?.warnings) {
      validationResult.warnings.forEach((w) => {
        map.set(w.field, w);
      });
    }
    return map;
  }, [validationResult]);

  // 画像のクライアント側リサイズ・圧縮（最大1280px、JPEG品質85%）
  // ※無料枠での高速レスポンスとネットワーク負荷・ペイロード削減、端末プライバシー保護
  const processImageFile = (file: File) => {
    setAnalysisError(null);
    setExtractedData(null);
    setIsApplied(false);

    if (!file.type.startsWith('image/')) {
      setAnalysisError('画像ファイル（JPG、PNG、WebP等）を選択してください。');
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      if (!dataUrl) {
        setAnalysisError('画像の読み込みに失敗しました。');
        return;
      }

      const img = new Image();
      img.onload = () => {
        const MAX_DIM = 1280;
        let width = img.width;
        let height = img.height;

        if (width > MAX_DIM || height > MAX_DIM) {
          if (width > height) {
            height = Math.round((height * MAX_DIM) / width);
            width = MAX_DIM;
          } else {
            width = Math.round((width * MAX_DIM) / height);
            height = MAX_DIM;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setPreviewUrl(dataUrl);
          setImageBase64(dataUrl);
          setImageFileName(file.name);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.85);

        setPreviewUrl(compressedDataUrl);
        setImageBase64(compressedDataUrl);
        setImageFileName(file.name);
      };

      img.onerror = () => {
        setAnalysisError('画像のデコードに失敗しました。別の画像をお試しください。');
      };

      img.src = dataUrl;
    };

    reader.onerror = () => {
      setAnalysisError('ファイルの読み込み中にエラーが発生しました。');
    };

    reader.readAsDataURL(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processImageFile(file);
    }
    e.target.value = '';
  };

  const handleClearImage = () => {
    setPreviewUrl(null);
    setImageBase64(null);
    setImageFileName(null);
    setAnalysisError(null);
    setExtractedData(null);
    setIsApplied(false);
  };

  // スタッフが明示的にボタンを押した時のみAPI呼び出し（自動実行や不要な再呼び出しを完全防止）
  const handleAnalyze = async () => {
    if (!imageBase64) {
      setAnalysisError('解析するInBody用紙写真を選択または撮影してください。');
      return;
    }

    if (isAnalyzing) return;

    setIsAnalyzing(true);
    setAnalysisError(null);
    setIsApplied(false);

    try {
      const result = await dataService.analyzeInBodyPhotoWithAI(
        imageBase64,
        'image/jpeg'
      );

      // 数値が1つも抽出できなかった場合のチェック
      const hasAnyMetric =
        result.weight != null ||
        result.skeletalMuscleMass != null ||
        result.bodyFatPercentage != null ||
        result.bodyFatMass != null ||
        result.bmr != null ||
        result.totalBodyWater != null ||
        result.visceralFatLevel != null ||
        result.inBodyScore != null;

      if (!hasAnyMetric) {
        setAnalysisError('用紙の測定数値を検出できませんでした。ピントを合わせ、用紙全体が写るように再撮影してください。');
      }

      setExtractedData(result);
    } catch (err: any) {
      console.error('[StaffInBodyPhotoReader] Analysis error:', err);
      setAnalysisError(err.message || 'InBody写真のAI解析中にエラーが発生しました。');
    } finally {
      setIsAnalyzing(false);
    }
  };

  // 抽出数値をフォームへ仮反映
  const handleApply = () => {
    if (!extractedData) return;
    const dataToApply = validationResult ? validationResult.sanitizedData : extractedData;
    onApplyExtractedData(dataToApply);
    setIsApplied(true);
  };

  return (
    <div className="bg-rose-50/70 border border-rose-200 rounded-2xl p-3.5 space-y-3">
      {/* ヘッダー */}
      <div className="flex items-center justify-between pb-2 border-b border-rose-100">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-rose-600" />
          <h4 className="text-xs font-bold text-slate-900">
            InBody測定用紙の写真からAI自動読み取り
          </h4>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="text-slate-400 hover:text-slate-600 p-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <p className="text-[11px] text-slate-600 leading-relaxed">
        来院時のInBody測定結果用紙を撮影すると、体重・骨格筋量・体脂肪率などをAIが自動抽出し、下部フォームへ仮入力します。
      </p>

      {/* エラー表示 */}
      {analysisError && (
        <div className="bg-rose-100 border border-rose-300 text-rose-800 p-2.5 rounded-xl flex items-start gap-2 text-[11px]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <div className="leading-relaxed">{analysisError}</div>
        </div>
      )}

      {/* 写真選択 / プレビュー */}
      {!previewUrl ? (
        <div className="space-y-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="py-2.5 px-3 bg-white border border-rose-200 hover:bg-rose-100/50 text-rose-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer"
            >
              <Camera className="w-4 h-4 text-rose-600" />
              カメラで撮影
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="py-2.5 px-3 bg-white border border-slate-200 hover:bg-slate-100/70 text-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer"
            >
              <ImageIcon className="w-4 h-4 text-slate-600" />
              画像を選択
            </button>
          </div>
          <span className="text-[10px] text-slate-400 block text-center">
            ※写真は一時的な解析処理のみに使用され、サーバーやDBには保存されません。
          </span>
        </div>
      ) : (
        <div className="space-y-3">
          {/* プレビュー画像 */}
          <div className="relative bg-slate-900 rounded-xl overflow-hidden max-h-48 flex items-center justify-center border border-slate-200">
            <img
              src={previewUrl}
              alt="InBody測定用紙プレビュー"
              className="w-full h-auto max-h-48 object-contain"
            />
            <button
              type="button"
              onClick={handleClearImage}
              className="absolute top-2 right-2 bg-black/60 hover:bg-black/80 text-white p-1 rounded-full backdrop-blur-xs transition-all"
              title="画像を削除して再選択"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            {imageFileName && (
              <span className="absolute bottom-1.5 left-2 bg-black/60 text-white text-[9px] px-1.5 py-0.5 rounded backdrop-blur-xs max-w-[200px] truncate">
                {imageFileName}
              </span>
            )}
          </div>

          {/* 解析実行ボタン */}
          {!extractedData && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleAnalyze}
                disabled={isAnalyzing}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-xs disabled:opacity-50 cursor-pointer"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    AI解析中...（数値を自動抽出）
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    この写真から数値を自動読み取り
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleClearImage}
                disabled={isAnalyzing}
                className="px-3 py-2.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 rounded-xl text-xs font-semibold"
              >
                やり直す
              </button>
            </div>
          )}
        </div>
      )}

      {/* 抽出結果一覧カード */}
      {extractedData && (
        <div className="bg-white rounded-xl p-3 border border-rose-200 space-y-2.5">
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
            <div className="flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span className="text-[11px] font-bold text-slate-900">
                AI読み取り完了（抽出結果）
              </span>
            </div>
            <button
              type="button"
              onClick={handleClearImage}
              className="text-[10px] text-slate-400 hover:text-slate-600 flex items-center gap-0.5"
            >
              <RotateCcw className="w-3 h-3" />
              再撮影
            </button>
          </div>

          {/* バリデーション警告表示 */}
          {validationResult && validationResult.warnings.length > 0 && (
            <div className={`p-2.5 rounded-xl border text-[11px] space-y-1.5 ${
              validationResult.hasCriticalErrors
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}>
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className={`w-4 h-4 shrink-0 ${
                  validationResult.hasCriticalErrors ? 'text-rose-600' : 'text-amber-600'
                }`} />
                <span>
                  {validationResult.hasCriticalErrors
                    ? '【要確認】数値の不整合または極端な外れ値を検出しました'
                    : '【確認推奨】用紙原本との照合をおすすめする項目があります'}
                </span>
              </div>
              <ul className="list-disc list-inside space-y-1 pl-1 text-[10.5px]">
                {validationResult.warnings.map((w, idx) => (
                  <li key={idx} className="leading-snug">
                    <span className="font-semibold">{w.label}:</span> {w.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 指標グリッド */}
          <div className="grid grid-cols-4 gap-1.5 text-center text-[11px]">
            {/* 体重 */}
            <div className={`p-1.5 rounded-lg border transition-all ${
              warningMap.has('weight')
                ? 'bg-rose-50 border-rose-300 ring-1 ring-rose-300'
                : 'bg-slate-50 border-slate-100'
            }`}>
              <span className="text-[9px] text-slate-400 block flex items-center justify-center gap-0.5">
                体重
                {warningMap.has('weight') && <AlertTriangle className="w-2.5 h-2.5 text-rose-500 inline" />}
              </span>
              <span className={`font-bold ${warningMap.has('weight') ? 'text-rose-700' : 'text-slate-900'}`}>
                {extractedData.weight != null ? `${extractedData.weight}kg` : '—'}
              </span>
            </div>

            {/* 骨格筋量 */}
            <div className={`p-1.5 rounded-lg border transition-all ${
              warningMap.has('skeletalMuscleMass')
                ? 'bg-amber-50 border-amber-300 ring-1 ring-amber-300'
                : 'bg-slate-50 border-slate-100'
            }`}>
              <span className="text-[9px] text-slate-400 block flex items-center justify-center gap-0.5">
                骨格筋量
                {warningMap.has('skeletalMuscleMass') && <AlertTriangle className="w-2.5 h-2.5 text-amber-500 inline" />}
              </span>
              <span className="font-bold text-emerald-700">
                {extractedData.skeletalMuscleMass != null ? `${extractedData.skeletalMuscleMass}kg` : '—'}
              </span>
            </div>

            {/* 体脂肪率 */}
            <div className={`p-1.5 rounded-lg border transition-all ${
              warningMap.has('bodyFatPercentage')
                ? 'bg-amber-50 border-amber-300 ring-1 ring-amber-300'
                : 'bg-slate-50 border-slate-100'
            }`}>
              <span className="text-[9px] text-slate-400 block flex items-center justify-center gap-0.5">
                体脂肪率
                {warningMap.has('bodyFatPercentage') && <AlertTriangle className="w-2.5 h-2.5 text-amber-500 inline" />}
              </span>
              <span className="font-bold text-rose-600">
                {extractedData.bodyFatPercentage != null ? `${extractedData.bodyFatPercentage}%` : '—'}
              </span>
            </div>

            {/* 体脂肪量 */}
            <div className={`p-1.5 rounded-lg border transition-all ${
              warningMap.has('bodyFatMass')
                ? 'bg-amber-50 border-amber-300 ring-1 ring-amber-300'
                : 'bg-slate-50 border-slate-100'
            }`}>
              <span className="text-[9px] text-slate-400 block flex items-center justify-center gap-0.5">
                体脂肪量
                {warningMap.has('bodyFatMass') && <AlertTriangle className="w-2.5 h-2.5 text-amber-500 inline" />}
              </span>
              <span className="font-bold text-amber-700">
                {extractedData.bodyFatMass != null ? `${extractedData.bodyFatMass}kg` : '—'}
              </span>
            </div>

            {/* 基礎代謝 */}
            <div className={`p-1.5 rounded-lg border transition-all ${
              warningMap.has('bmr')
                ? 'bg-amber-50 border-amber-300 ring-1 ring-amber-300'
                : 'bg-slate-50 border-slate-100'
            }`}>
              <span className="text-[9px] text-slate-400 block flex items-center justify-center gap-0.5">
                基礎代謝
                {warningMap.has('bmr') && <AlertTriangle className="w-2.5 h-2.5 text-amber-500 inline" />}
              </span>
              <span className="font-bold text-indigo-700">
                {extractedData.bmr != null ? `${extractedData.bmr}kcal` : '—'}
              </span>
            </div>

            {/* 体水分量 */}
            <div className={`p-1.5 rounded-lg border transition-all ${
              warningMap.has('totalBodyWater')
                ? 'bg-rose-50 border-rose-300 ring-1 ring-rose-300'
                : 'bg-slate-50 border-slate-100'
            }`}>
              <span className="text-[9px] text-slate-400 block flex items-center justify-center gap-0.5">
                体水分量
                {warningMap.has('totalBodyWater') && <AlertTriangle className="w-2.5 h-2.5 text-rose-500 inline" />}
              </span>
              <span className="font-bold text-cyan-700">
                {extractedData.totalBodyWater != null ? `${extractedData.totalBodyWater}kg` : '—'}
              </span>
            </div>

            {/* 内臓脂肪Lv */}
            <div className={`p-1.5 rounded-lg border transition-all ${
              warningMap.has('visceralFatLevel')
                ? 'bg-amber-50 border-amber-300 ring-1 ring-amber-300'
                : 'bg-slate-50 border-slate-100'
            }`}>
              <span className="text-[9px] text-slate-400 block flex items-center justify-center gap-0.5">
                内臓脂肪Lv
                {warningMap.has('visceralFatLevel') && <AlertTriangle className="w-2.5 h-2.5 text-amber-500 inline" />}
              </span>
              <span className="font-bold text-purple-700">
                {extractedData.visceralFatLevel != null ? extractedData.visceralFatLevel : '—'}
              </span>
            </div>

            {/* InBody点数 */}
            <div className={`p-1.5 rounded-lg border transition-all ${
              warningMap.has('inBodyScore')
                ? 'bg-amber-50 border-amber-300 ring-1 ring-amber-300'
                : 'bg-slate-50 border-slate-100'
            }`}>
              <span className="text-[9px] text-slate-400 block flex items-center justify-center gap-0.5">
                InBody点数
                {warningMap.has('inBodyScore') && <AlertTriangle className="w-2.5 h-2.5 text-amber-500 inline" />}
              </span>
              <span className="font-bold text-rose-700">
                {extractedData.inBodyScore != null ? `${extractedData.inBodyScore}点` : '—'}
              </span>
            </div>
          </div>

          {/* 測定日時 */}
          {extractedData.measuredAt && (
            <div className={`text-[10px] px-2 py-1.5 rounded flex items-center justify-between ${
              warningMap.has('measuredAt')
                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                : 'bg-slate-50 text-slate-600'
            }`}>
              <span>
                検出された測定日時: <span className="font-semibold">{extractedData.measuredAt}</span>
              </span>
              {warningMap.has('measuredAt') && (
                <span className="text-amber-700 font-semibold text-[9.5px]">要確認</span>
              )}
            </div>
          )}

          {/* 安全確認の注意書き */}
          <div className="bg-amber-50 border border-amber-200 text-amber-800 p-2 rounded-lg text-[10px] leading-relaxed">
            <span className="font-bold">【重要・スタッフ確認必須】</span>
            <br />
            AI抽出値は仮入力用です。数値をフォームに反映後、必ず測定用紙原本と目視照合・修正の上、保存してください。自動で本登録されることはありません。
          </div>

          {/* 反映ボタン */}
          <button
            type="button"
            onClick={handleApply}
            className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer ${
              isApplied
                ? 'bg-emerald-600 text-white'
                : 'bg-rose-600 hover:bg-rose-700 text-white'
            }`}
          >
            {isApplied ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                フォームに仮反映しました（下部で原本と確認・修正へ）
              </>
            ) : (
              <>
                <ArrowDown className="w-4 h-4" />
                抽出数値を入力フォームへ仮反映する
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};
