import React, { useState, useRef, useEffect } from 'react';
import {
  Camera,
  Image as ImageIcon,
  Sparkles,
  AlertCircle,
  X,
  Loader2,
  CheckCircle2,
  Check,
  Clock,
  RotateCcw,
  Plus,
  Trash2,
  Utensils,
  Scale,
} from 'lucide-react';
import type {
  MealAnalysisDishItem,
  MealAnalysisResult,
  MealRecord,
} from '../../types';
import { dataService } from '../../services/dataService';
import {
  buildDishItemsSignature,
  buildMealDescriptionWithEstimate,
  determineConfirmedMealStatus,
  normalizeMealAnalysisResult,
  roundOneDecimal,
  sumDishNutrition,
  type MealEstimationBaseline,
} from '../../utils/mealEstimationHelper';

interface StaffMealPhotoAnalyzerProps {
  patientId: string;
  defaultDate?: string;
  defaultMealType?: MealRecord['mealType'];
  onAnalysisSuccess: (newMeal: MealRecord) => void;
  onClose?: () => void;
  isModal?: boolean;
}

export const StaffMealPhotoAnalyzer: React.FC<StaffMealPhotoAnalyzerProps> = ({
  patientId,
  defaultDate,
  defaultMealType = 'breakfast',
  onAnalysisSuccess,
  onClose,
  isModal = false,
}) => {
  // 基本入力
  const [mealType, setMealType] = useState<MealRecord['mealType']>(defaultMealType);
  const [mealDate, setMealDate] = useState<string>(
    defaultDate || new Date().toISOString().split('T')[0]
  );

  useEffect(() => {
    if (defaultDate) {
      setMealDate(defaultDate);
    }
  }, [defaultDate]);

  useEffect(() => {
    if (defaultMealType) {
      setMealType(defaultMealType);
    }
  }, [defaultMealType]);

  const [noteText, setNoteText] = useState<string>('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageFileName, setImageFileName] = useState<string | null>(null);

  // AI解析状態
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analyzedResult, setAnalyzedResult] = useState<MealAnalysisResult | null>(null);
  const [aiBaseline, setAiBaseline] = useState<MealEstimationBaseline | null>(null);

  // スタッフ修正・編集状態（AI解析結果を受け取って編集可能にする）
  const [editedMealName, setEditedMealName] = useState<string>('');
  const [editedPortion, setEditedPortion] = useState<string>('');
  const [editedCalories, setEditedCalories] = useState<string>('');
  const [editedProtein, setEditedProtein] = useState<string>('');
  const [editedFat, setEditedFat] = useState<string>('');
  const [editedCarbs, setEditedCarbs] = useState<string>('');
  const [editedDescription, setEditedDescription] = useState<string>('');
  const [editedItems, setEditedItems] = useState<MealAnalysisDishItem[]>([]);

  // 保存状態
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // クライアント側で画像を最適リサイズ・圧縮（最大幅/高さ1280px、JPEG品質85%）
  const processImageFile = (file: File) => {
    setAnalysisError(null);
    setSaveError(null);
    setSuccessMessage(null);
    setAnalyzedResult(null);
    setAiBaseline(null);
    setEditedItems([]);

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
    setSaveError(null);
    setAnalyzedResult(null);
    setAiBaseline(null);
    setEditedItems([]);
  };

  // 「AIで解析する」ボタン押下時のみGemini APIを呼び出す
  const handleAnalyze = async () => {
    if (!imageBase64) {
      setAnalysisError('解析する食事写真を選択または撮影してください。');
      return;
    }

    if (isAnalyzing || isSaving) return;

    setIsAnalyzing(true);
    setAnalysisError(null);
    setSaveError(null);
    setSuccessMessage(null);

    try {
      const rawResult = await dataService.analyzeMealPhotoWithAI(
        imageBase64,
        'image/jpeg',
        noteText.trim() || undefined
      );

      const normalized = normalizeMealAnalysisResult(rawResult, {
        inputMode: 'photo',
        hadQuantityInput: Boolean(noteText.trim()),
      });

      const itemsCopy = normalized.items ? normalized.items.map((item) => ({ ...item })) : [];

      setAnalyzedResult(normalized);
      setAiBaseline({
        mealName: normalized.mealName,
        estimatedPortion: normalized.estimatedPortion || '',
        calories: normalized.calories,
        protein: normalized.protein,
        fat: normalized.fat,
        carbs: normalized.carbs,
        itemsSignature: buildDishItemsSignature(itemsCopy),
      });

      setEditedMealName(normalized.mealName);
      setEditedPortion(normalized.estimatedPortion || '');
      setEditedCalories(String(normalized.calories));
      setEditedProtein(String(normalized.protein));
      setEditedFat(String(normalized.fat));
      setEditedCarbs(String(normalized.carbs));
      setEditedDescription(normalized.description || '');
      setEditedItems(itemsCopy);
    } catch (err: any) {
      console.error('[StaffMealPhotoAnalyzer] Analysis failed:', err);
      setAnalysisError(
        err.message || 'AI解析に失敗しました。もう一度お試しいただくか、手動で入力してください。'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  // 料理別内訳の更新と合計への自動反映
  const applyItemsAndSyncTotals = (nextItems: MealAnalysisDishItem[]) => {
    setEditedItems(nextItems);
    if (nextItems.length > 0) {
      const summed = sumDishNutrition(nextItems);
      setEditedCalories(String(summed.calories));
      setEditedProtein(String(summed.protein));
      setEditedFat(String(summed.fat));
      setEditedCarbs(String(summed.carbs));
    }
  };

  const handleItemTextChange = (
    index: number,
    field: 'dishName' | 'portion' | 'ingredients',
    value: string
  ) => {
    const next = editedItems.map((item, idx) =>
      idx === index ? { ...item, [field]: value } : item
    );
    setEditedItems(next);
  };

  const handleItemNumericChange = (
    index: number,
    field: 'calories' | 'protein' | 'fat' | 'carbs',
    value: string
  ) => {
    const num = parseFloat(value);
    const safeVal = !isNaN(num) && isFinite(num) && num >= 0 ? num : 0;
    const next = editedItems.map((item, idx) =>
      idx === index
        ? {
            ...item,
            [field]: field === 'calories' ? Math.round(safeVal) : roundOneDecimal(safeVal),
          }
        : item
    );
    applyItemsAndSyncTotals(next);
  };

  const handleRemoveItem = (index: number) => {
    const next = editedItems.filter((_, idx) => idx !== index);
    applyItemsAndSyncTotals(next);
  };

  const handleAddItem = () => {
    const next: MealAnalysisDishItem[] = [
      ...editedItems,
      {
        dishName: '',
        portion: '1人前',
        ingredients: '',
        calories: 0,
        protein: 0,
        fat: 0,
        carbs: 0,
      },
    ];
    setEditedItems(next);
  };

  // 食事記録の保存処理（未確認提案 or スタッフ確定）
  const handleSaveMeal = async (asConfirmed: boolean) => {
    if (!analyzedResult) return;
    if (isSaving) return;

    const trimmedName = editedMealName.trim();
    if (!trimmedName) {
      setSaveError('料理名（メニュー名）を入力してください。');
      return;
    }

    const cal = parseFloat(editedCalories);
    const p = parseFloat(editedProtein);
    const f = parseFloat(editedFat);
    const c = parseFloat(editedCarbs);

    if (
      isNaN(cal) || !isFinite(cal) || cal < 0 ||
      isNaN(p) || !isFinite(p) || p < 0 ||
      isNaN(f) || !isFinite(f) || f < 0 ||
      isNaN(c) || !isFinite(c) || c < 0
    ) {
      setSaveError('カロリーには0以上の数値を入力してください。');
      return;
    }

    setIsSaving(true);
    setSaveError(null);

    try {
      const validEditedItems = editedItems.filter((item) => item.dishName.trim() !== '');
      const finalStatus = determineConfirmedMealStatus(
        aiBaseline,
        {
          mealName: trimmedName,
          estimatedPortion: editedPortion.trim(),
          calories: Math.round(cal),
          protein: roundOneDecimal(p),
          fat: roundOneDecimal(f),
          carbs: roundOneDecimal(c),
          itemsSignature: buildDishItemsSignature(validEditedItems),
        },
        asConfirmed
      );

      const combinedDescription = buildMealDescriptionWithEstimate({
        portion: editedPortion.trim() || undefined,
        items: validEditedItems,
        aiDescription: editedDescription.trim() || undefined,
        staffMemo: noteText.trim() || undefined,
        isStandardServingFallback: analyzedResult.isStandardServingFallback,
      });

      // 画像データは恒久保存せずメモリから破棄
      const newMeal = await dataService.addMealRecord({
        patientId,
        mealDate,
        mealType,
        mealName: trimmedName,
        calories: Math.round(cal),
        protein: roundOneDecimal(p),
        fat: roundOneDecimal(f),
        carbs: roundOneDecimal(c),
        description: combinedDescription,
        status: finalStatus,
      });

      if (asConfirmed) {
        setSuccessMessage(
          `「${newMeal.mealName}」をスタッフ確認済みとして登録しました（日次・週次栄養集計に反映済み）。`
        );
      } else {
        setSuccessMessage(
          `「${newMeal.mealName}」を未確認（AI推定・確認待ち）として登録しました（確定するまで集計には混入しません）。`
        );
      }

      handleClearImage();
      setNoteText('');
      setAnalyzedResult(null);
      setAiBaseline(null);
      setEditedItems([]);

      onAnalysisSuccess(newMeal);
      if (isModal && onClose) {
        onClose();
      }
    } catch (err: any) {
      console.error('[StaffMealPhotoAnalyzer] Save meal failed:', err);
      setSaveError(
        err.message || '食事記録の保存に失敗しました。通信状態をご確認のうえ、もう一度保存してください。'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const getMealTypeLabel = (type: MealRecord['mealType']) => {
    switch (type) {
      case 'breakfast': return '朝食';
      case 'lunch': return '昼食';
      case 'dinner': return '夕食';
      case 'snack': return '間食';
    }
  };

  const content = (
    <div className={`bg-white ${isModal ? 'p-4 sm:p-5' : 'p-3.5 sm:p-4 rounded-2xl border border-rose-200 shadow-xs'} space-y-3`}>
      {/* 非表示のファイル・カメラ入力 */}
      <input
        type="file"
        ref={cameraInputRef}
        accept="image/jpeg,image/png,image/webp,image/jpg"
        capture="environment"
        className="hidden"
        onChange={handleFileChange}
      />
      <input
        type="file"
        ref={fileInputRef}
        accept="image/jpeg,image/png,image/webp,image/jpg"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* ヘッダー */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
            <Camera className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
              <span>食事写真をAI解析</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                AI栄養推定（料理別内訳対応）
              </span>
            </h4>
            <span className="text-[10px] text-slate-400 block">
              写真から料理名・食材・推定量・カロリーを推定。スタッフ確認・確定後に栄養集計へ反映されます
            </span>
          </div>
        </div>
        {isModal && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 rounded-xl transition-all cursor-pointer"
            title="閉じる"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* フォーム入力エリア */}
      <div className="space-y-3">
        {/* 日付 ＆ 食事区分 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              記録日:
            </label>
            <input
              type="date"
              value={mealDate}
              onChange={(e) => setMealDate(e.target.value)}
              disabled={isAnalyzing || isSaving}
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-rose-500 disabled:opacity-60"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              食事区分:
            </label>
            <div className="grid grid-cols-4 gap-1">
              {(['breakfast', 'lunch', 'dinner', 'snack'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setMealType(type)}
                  disabled={isAnalyzing || isSaving}
                  className={`py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer disabled:opacity-60 ${
                    mealType === type
                      ? 'bg-rose-600 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {getMealTypeLabel(type)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 写真選択ボタン・プレビュー領域 */}
        {!previewUrl ? (
          <div className="border-2 border-dashed border-slate-200 rounded-2xl p-4 text-center bg-slate-50/60 hover:bg-slate-50 transition-all">
            <div className="flex flex-col items-center justify-center gap-2">
              <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-500 flex items-center justify-center">
                <Camera className="w-5 h-5" />
              </div>
              <div className="text-xs font-bold text-slate-800">
                食事写真を撮影または選択してください
              </div>
              <p className="text-[10px] text-slate-400">
                スマートフォンでのカメラ撮影、または端末内の写真（JPG/PNG/WebP）に対応
              </p>

              <div className="flex items-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  disabled={isAnalyzing || isSaving}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer disabled:opacity-50"
                >
                  <Camera className="w-3.5 h-3.5" />
                  カメラで撮影
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isAnalyzing || isSaving}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  写真を選択
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="relative w-20 h-20 rounded-xl overflow-hidden border border-slate-200 bg-black/5 shrink-0">
                  <img
                    src={previewUrl}
                    alt="食事写真プレビュー"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-900 block">
                    選択中の食事写真
                  </span>
                  {imageFileName && (
                    <span className="text-[10px] text-slate-400 block truncate max-w-[180px]">
                      {imageFileName}
                    </span>
                  )}
                  <span className="text-[10px] text-emerald-700 font-semibold mt-0.5 inline-block">
                    ✓ 画像読み込み完了
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isAnalyzing || isSaving}
                  className="text-[11px] text-slate-600 hover:text-slate-900 px-2 py-1 bg-white border border-slate-200 rounded-lg font-medium cursor-pointer disabled:opacity-50"
                  title="別の写真を選択"
                >
                  変更
                </button>
                <button
                  type="button"
                  onClick={handleClearImage}
                  disabled={isAnalyzing || isSaving}
                  className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer disabled:opacity-50"
                  title="写真を取り消す"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* 補足メモ（任意） */}
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                補足メモ・分量のヒント（任意: ご飯の量や食材の詳細など）
              </label>
              <input
                type="text"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="例: ご飯小盛り(120g)、皮なし鶏胸肉、ドレッシング別添え"
                disabled={isAnalyzing || isSaving || analyzedResult !== null}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-xl text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-rose-500 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            {/* AI解析ボタン（未解析時のみ表示） */}
            {!analyzedResult && (
              <button
                type="button"
                onClick={handleAnalyze}
                disabled={isAnalyzing}
                className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer ${
                  isAnalyzing
                    ? 'bg-rose-400 cursor-not-allowed'
                    : 'bg-rose-600 hover:bg-rose-700 active:scale-[0.99]'
                }`}
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>AI推定中...（写真から料理・分量・カロリーを解析中）</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>AIで解析する（料理名・量・カロリーを推定）</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}

        {/* AI解析エラー表示 */}
        {analysisError && (
          <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-1.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <div className="flex-1">{analysisError}</div>
          </div>
        )}

        {/* AI推定結果の確認・スタッフ修正・確定エリア */}
        {analyzedResult && (
          <div className="bg-amber-50/50 p-3.5 rounded-2xl border border-amber-200 space-y-3 animate-in fade-in duration-200">
            {/* 推定結果ヘッダー */}
            <div className="flex items-start justify-between gap-2 border-b border-amber-200/70 pb-2">
              <div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-bold text-amber-900">
                    AI推定結果プレビュー
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold border border-amber-300 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-amber-600" />
                    推定値（未確認）
                  </span>
                </div>
                <p className="text-[10px] text-amber-800 mt-0.5">
                  ※写真から推定した概算値です。スタッフが確認・確定するまで1日の集計には反映されません。
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setAnalyzedResult(null);
                  setAiBaseline(null);
                  setEditedItems([]);
                }}
                disabled={isSaving}
                className="text-[10px] text-slate-500 hover:text-slate-800 flex items-center gap-0.5 px-2 py-1 bg-white border border-slate-200 rounded-lg cursor-pointer shrink-0"
                title="別の写真でやり直す"
              >
                <RotateCcw className="w-3 h-3" />
                やり直す
              </button>
            </div>

            {/* 料理名 & 推定した食事量 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-800 mb-1 flex items-center justify-between gap-1">
                  <span>料理名・メニュー（修正可能）</span>
                </label>
                <input
                  type="text"
                  value={editedMealName}
                  onChange={(e) => setEditedMealName(e.target.value)}
                  disabled={isSaving}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-xl font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-amber-500 disabled:opacity-60"
                />
                <span className="text-[9px] text-slate-500 block mt-0.5">
                  AI推定: {analyzedResult.mealName}
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-800 mb-1 flex items-center gap-1">
                  <Scale className="w-3 h-3 text-amber-700" />
                  <span>推定した食事量（修正可能）</span>
                </label>
                <input
                  type="text"
                  value={editedPortion}
                  onChange={(e) => setEditedPortion(e.target.value)}
                  disabled={isSaving}
                  placeholder="例: ご飯150g、焼き魚1切れ"
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-xl font-medium text-slate-900 focus:outline-none focus:ring-1 focus:ring-amber-500 disabled:opacity-60"
                />
                <span className="text-[9px] text-slate-500 block mt-0.5">
                  AI推定量: {analyzedResult.estimatedPortion || '1人前相当'}
                </span>
              </div>
            </div>

            {/* 料理ごとの内訳表示・編集 */}
            <div className="bg-white/90 p-2.5 rounded-xl border border-amber-200/80 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-bold text-slate-800 flex items-center gap-1">
                  <Utensils className="w-3 h-3 text-rose-600" />
                  料理ごとの内訳（{editedItems.length}品）
                </span>
                <button
                  type="button"
                  onClick={handleAddItem}
                  disabled={isSaving}
                  className="text-[10px] font-bold text-rose-700 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-0.5 rounded-lg flex items-center gap-0.5 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3 h-3" />
                  品目を追加
                </button>
              </div>

              {editedItems.length === 0 ? (
                <p className="text-[10px] text-slate-500">
                  料理別の詳細内訳は未登録です。必要に応じて「品目を追加」または下の合計欄から直接調整できます。
                </p>
              ) : (
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                  {editedItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5"
                    >
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={item.dishName}
                          onChange={(e) => handleItemTextChange(idx, 'dishName', e.target.value)}
                          placeholder="料理名"
                          disabled={isSaving}
                          className="flex-1 min-w-0 px-2 py-1 text-[11px] font-bold bg-white border border-slate-200 rounded-md text-slate-900"
                        />
                        <input
                          type="text"
                          value={item.portion}
                          onChange={(e) => handleItemTextChange(idx, 'portion', e.target.value)}
                          placeholder="推定量 (例: 150g)"
                          disabled={isSaving}
                          className="w-28 sm:w-32 px-2 py-1 text-[10px] bg-white border border-slate-200 rounded-md text-slate-700"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(idx)}
                          disabled={isSaving}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                          title="この品目を削除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 items-center">
                        <input
                          type="text"
                          value={item.ingredients || ''}
                          onChange={(e) => handleItemTextChange(idx, 'ingredients', e.target.value)}
                          placeholder="主な食材"
                          disabled={isSaving}
                          className="sm:col-span-2 px-1.5 py-1 text-[10px] bg-white border border-slate-200 rounded text-slate-600"
                        />
                        <div className="flex items-center gap-0.5 bg-white border border-slate-200 rounded px-1.5 py-0.5">
                          <span className="text-[9px] text-rose-600 font-bold">kcal</span>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={item.calories}
                            onChange={(e) => handleItemNumericChange(idx, 'calories', e.target.value)}
                            disabled={isSaving}
                            className="w-full text-[11px] font-bold text-slate-900 text-right focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 合計推定カロリー確認・修正カード */}
            <div>
              <div className="flex items-center justify-between mb-1 flex-wrap gap-1">
                <label className="text-[11px] font-bold text-slate-800">
                  合計推定カロリー（スタッフ補正可能）:
                </label>
              </div>
              <div className="max-w-xs">
                <div className="bg-white p-2.5 rounded-xl border border-amber-200">
                  <span className="text-[10px] font-semibold text-rose-600 block">
                    カロリー (kcal)
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={editedCalories}
                    onChange={(e) => setEditedCalories(e.target.value)}
                    disabled={isSaving}
                    className="w-full text-sm font-bold text-slate-900 bg-transparent border-b border-slate-200 focus:border-rose-500 focus:outline-none py-0.5"
                  />
                  <span className="text-[9px] text-slate-400 block mt-0.5">
                    AI推定: {analyzedResult.calories} kcal
                  </span>
                </div>
              </div>
            </div>

            {/* 内訳・食材説明 */}
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                AI推定の補足・食材メモ（任意）:
              </label>
              <input
                type="text"
                value={editedDescription}
                onChange={(e) => setEditedDescription(e.target.value)}
                disabled={isSaving}
                placeholder="食材の内訳や調理法などのメモ"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-amber-200 rounded-xl text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500"
              />
            </div>

            {saveError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <div className="flex-1">{saveError}</div>
              </div>
            )}

            {/* 確定保存・未確認保存のアクションボタン群 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleSaveMeal(false)}
                disabled={isSaving}
                className="w-full py-2 px-3 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-2xs transition-all cursor-pointer disabled:opacity-50"
              >
                {isSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                )}
                <span>未確認（AI提案）として保存</span>
              </button>

              <button
                type="button"
                onClick={() => handleSaveMeal(true)}
                disabled={isSaving}
                className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer disabled:opacity-50"
              >
                {isSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>スタッフ確認済みとして保存</span>
              </button>
            </div>
          </div>
        )}

        {/* 保存成功通知 */}
        {successMessage && (
          <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-start gap-1.5 animate-in fade-in duration-150">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <div className="flex-1">{successMessage}</div>
          </div>
        )}
      </div>
    </div>
  );

  if (isModal) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
        <div className="bg-white w-full max-w-xl rounded-2xl border border-slate-200 shadow-xl overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-150 max-h-[92vh] flex flex-col overflow-y-auto">
          {content}
        </div>
      </div>
    );
  }

  return content;
};
