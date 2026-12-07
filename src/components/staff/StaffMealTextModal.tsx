import React, { useState, useEffect } from 'react';
import {
  X,
  Sparkles,
  Utensils,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Edit3,
  Scale,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  MealAnalysisDishItem,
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

interface StaffMealTextModalProps {
  patientId: string;
  patientName: string;
  isOpen: boolean;
  onClose: () => void;
  defaultDate?: string;
  defaultMealType?: MealRecord['mealType'];
  onMealCreated: (newMeal: MealRecord) => Promise<void> | void;
}

export const StaffMealTextModal: React.FC<StaffMealTextModalProps> = ({
  patientId,
  patientName,
  isOpen,
  onClose,
  defaultDate,
  defaultMealType = 'breakfast',
  onMealCreated,
}) => {
  // 入力フォーム状態
  const [mealDate, setMealDate] = useState<string>(
    defaultDate || new Date().toISOString().split('T')[0]
  );
  const [mealType, setMealType] = useState<MealRecord['mealType']>(defaultMealType);
  const [mealText, setMealText] = useState<string>('');
  const [mealQuantity, setMealQuantity] = useState<string>('');
  const [memo, setMemo] = useState<string>('');

  // AI推定状態
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [hasAiEstimated, setHasAiEstimated] = useState(false);
  const [isStandardServingFallback, setIsStandardServingFallback] = useState(false);
  const [aiBaseline, setAiBaseline] = useState<MealEstimationBaseline | null>(null);

  // 栄養値（スタッフによる手動入力・修正用）
  const [mealName, setMealName] = useState<string>('');
  const [estimatedPortion, setEstimatedPortion] = useState<string>('');
  const [calories, setCalories] = useState<string>('');
  const [protein, setProtein] = useState<string>('');
  const [fat, setFat] = useState<string>('');
  const [carbs, setCarbs] = useState<string>('');
  const [aiDescription, setAiDescription] = useState<string>('');
  const [dishItems, setDishItems] = useState<MealAnalysisDishItem[]>([]);

  // 保存状態
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMealDate(defaultDate || new Date().toISOString().split('T')[0]);
      setMealType(defaultMealType || 'breakfast');
      setMealText('');
      setMealQuantity('');
      setMemo('');
      setMealName('');
      setEstimatedPortion('');
      setCalories('');
      setProtein('');
      setFat('');
      setCarbs('');
      setAiDescription('');
      setDishItems([]);
      setHasAiEstimated(false);
      setIsStandardServingFallback(false);
      setAiBaseline(null);
      setAnalysisError(null);
      setSaveError(null);
      setIsAnalyzing(false);
      setIsSaving(false);
    }
  }, [isOpen, defaultDate, defaultMealType]);

  if (!isOpen) return null;

  // AI栄養推定の実行
  const handleAnalyzeText = async () => {
    const trimmed = mealText.trim();
    if (!trimmed) {
      setAnalysisError('食事名・料理名・食材を入力してください。');
      return;
    }

    const trimmedQty = mealQuantity.trim();
    setIsAnalyzing(true);
    setAnalysisError(null);
    setSaveError(null);

    try {
      const rawResult = await dataService.analyzeMealWithAI(
        trimmed,
        trimmedQty || undefined
      );

      const normalized = normalizeMealAnalysisResult(rawResult, {
        inputMode: 'text',
        hadQuantityInput: Boolean(trimmedQty),
      });

      const itemsCopy = normalized.items ? normalized.items.map((i) => ({ ...i })) : [];

      setMealName(normalized.mealName);
      setEstimatedPortion(normalized.estimatedPortion || '');
      setCalories(String(normalized.calories));
      setProtein(String(normalized.protein));
      setFat(String(normalized.fat));
      setCarbs(String(normalized.carbs));
      setAiDescription(normalized.description || '');
      setDishItems(itemsCopy);
      setHasAiEstimated(true);
      setIsStandardServingFallback(Boolean(normalized.isStandardServingFallback));

      setAiBaseline({
        mealName: normalized.mealName,
        estimatedPortion: normalized.estimatedPortion || '',
        calories: normalized.calories,
        protein: normalized.protein,
        fat: normalized.fat,
        carbs: normalized.carbs,
        itemsSignature: buildDishItemsSignature(itemsCopy),
      });
    } catch (err: any) {
      console.error('[StaffMealTextModal] AI Analysis failed:', err);
      setAnalysisError(
        err.message || 'AI栄養推定に失敗しました。もう一度お試しいただくか、手動で数値を入力してください。'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  // 複数料理の内訳更新と合計への自動反映
  const applyDishItemsAndSyncTotals = (nextItems: MealAnalysisDishItem[]) => {
    setDishItems(nextItems);
    if (nextItems.length > 0) {
      const summed = sumDishNutrition(nextItems);
      setCalories(String(summed.calories));
      setProtein(String(summed.protein));
      setFat(String(summed.fat));
      setCarbs(String(summed.carbs));
    }
  };

  const handleDishTextChange = (
    index: number,
    field: 'dishName' | 'portion' | 'ingredients',
    value: string
  ) => {
    const next = dishItems.map((item, idx) =>
      idx === index ? { ...item, [field]: value } : item
    );
    setDishItems(next);
  };

  const handleDishNumericChange = (
    index: number,
    field: 'calories' | 'protein' | 'fat' | 'carbs',
    value: string
  ) => {
    const num = parseFloat(value);
    const safeVal = !isNaN(num) && isFinite(num) && num >= 0 ? num : 0;
    const next = dishItems.map((item, idx) =>
      idx === index
        ? {
            ...item,
            [field]: field === 'calories' ? Math.round(safeVal) : roundOneDecimal(safeVal),
          }
        : item
    );
    applyDishItemsAndSyncTotals(next);
  };

  const handleRemoveDishItem = (index: number) => {
    const next = dishItems.filter((_, idx) => idx !== index);
    applyDishItemsAndSyncTotals(next);
  };

  const handleAddDishItem = () => {
    setDishItems([
      ...dishItems,
      {
        dishName: '',
        portion: '1人前',
        ingredients: '',
        calories: 0,
        protein: 0,
        fat: 0,
        carbs: 0,
      },
    ]);
  };

  // 食事記録の保存処理
  const handleSaveMeal = async (asConfirmed: boolean) => {
    if (isSaving) return;

    const finalMealName = mealName.trim() || mealText.trim();
    if (!finalMealName) {
      setSaveError('食事内容または料理名を入力してください。');
      return;
    }

    let finalCal = 0;
    let finalP = 0;
    let finalF = 0;
    let finalC = 0;

    const hasAnyNutrientInput =
      calories.trim() !== '' ||
      protein.trim() !== '' ||
      fat.trim() !== '' ||
      carbs.trim() !== '';

    if (hasAnyNutrientInput) {
      finalCal = parseFloat(calories || '0');
      finalP = parseFloat(protein || '0');
      finalF = parseFloat(fat || '0');
      finalC = parseFloat(carbs || '0');

      if (
        isNaN(finalCal) || !isFinite(finalCal) || finalCal < 0 ||
        isNaN(finalP) || !isFinite(finalP) || finalP < 0 ||
        isNaN(finalF) || !isFinite(finalF) || finalF < 0 ||
        isNaN(finalC) || !isFinite(finalC) || finalC < 0
      ) {
        setSaveError('カロリーには0以上の数値を入力してください。');
        return;
      }
    }

    setIsSaving(true);
    setSaveError(null);

    try {
      const validDishItems = dishItems.filter((item) => item.dishName.trim() !== '');
      const portionToSave = estimatedPortion.trim() || mealQuantity.trim() || undefined;

      const finalStatus = determineConfirmedMealStatus(
        hasAiEstimated ? aiBaseline : null,
        {
          mealName: finalMealName,
          estimatedPortion: portionToSave || '',
          calories: Math.round(finalCal),
          protein: roundOneDecimal(finalP),
          fat: roundOneDecimal(finalF),
          carbs: roundOneDecimal(finalC),
          itemsSignature: buildDishItemsSignature(validDishItems),
        },
        asConfirmed
      );

      const combinedDescription = buildMealDescriptionWithEstimate({
        portion: portionToSave,
        items: validDishItems,
        aiDescription: aiDescription.trim() || undefined,
        staffMemo: memo.trim() || undefined,
        isStandardServingFallback,
      });

      const created = await dataService.addMealRecord({
        patientId,
        mealDate,
        mealType,
        mealName: finalMealName,
        calories: Math.round(finalCal),
        protein: roundOneDecimal(finalP),
        fat: roundOneDecimal(finalF),
        carbs: roundOneDecimal(finalC),
        description: combinedDescription,
        status: finalStatus,
      });

      await onMealCreated(created);
      onClose();
    } catch (err: any) {
      console.error('[StaffMealTextModal] Save meal failed:', err);
      setSaveError(err.message || '食事記録の保存に失敗しました。');
    } finally {
      setIsSaving(false);
    }
  };

  const canSave = Boolean(mealText.trim() || mealName.trim());

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white w-full max-w-xl rounded-2xl shadow-xl border border-slate-200 overflow-hidden my-6 flex flex-col max-h-[92vh]">
        {/* モーダルヘッダー */}
        <div className="bg-gradient-to-r from-rose-600 to-rose-700 text-white px-5 py-3.5 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center">
              <Utensils className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2 flex-wrap">
                <span>食事をテキスト入力・AI栄養推定</span>
                <span className="text-[11px] font-normal bg-white/20 px-2 py-0.5 rounded-md">
                  {patientName} 様
                </span>
              </h3>
              <p className="text-[10px] text-rose-100">
                食事名・料理名・食材と量を入力して概算カロリーを自動推定（複数料理の合算対応）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* モーダル本文（スクロール可能） */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
          {saveError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{saveError}</span>
            </div>
          )}

          {/* ① 食事日時 & 食事区分 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-rose-600" />
                食事日 <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                required
                value={mealDate}
                onChange={(e) => setMealDate(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-rose-500 font-medium"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-rose-600" />
                食事区分 <span className="text-rose-500">*</span>
              </label>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { key: 'breakfast', label: '朝食' },
                    { key: 'lunch', label: '昼食' },
                    { key: 'dinner', label: '夕食' },
                    { key: 'snack', label: '間食' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setMealType(opt.key)}
                    className={`py-1.5 text-xs font-bold rounded-lg border transition-all cursor-pointer ${
                      mealType === opt.key
                        ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* ② 食事内容（料理名・食材）＆ 食事量入力エリア */}
          <div className="space-y-2.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="block text-xs font-bold text-slate-700 flex items-center gap-1">
                  <Edit3 className="w-3.5 h-3.5 text-rose-600" />
                  食事名・料理名・食材 <span className="text-rose-500">*</span>
                </label>
                <span className="text-[10px] text-slate-400">
                  複数料理を「、」や改行で並べると品目別＋合計で推定します
                </span>
              </div>
              <textarea
                rows={3}
                placeholder="例: 焼き鮭、白ご飯、わかめと豆腐の味噌汁、ほうれん草のお浸し"
                value={mealText}
                onChange={(e) => setMealText(e.target.value)}
                disabled={isAnalyzing || isSaving}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-rose-500 transition-all leading-relaxed disabled:opacity-60"
              />
            </div>

            {/* 食事量・分量入力（任意） */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="block text-xs font-bold text-slate-700 flex items-center gap-1">
                  <Scale className="w-3.5 h-3.5 text-indigo-600" />
                  食事量・分量（任意）
                </label>
                <span className="text-[10px] text-indigo-600 font-medium">
                  空欄時は「一般的な成人1人前」を基準に推定します
                </span>
              </div>
              <input
                type="text"
                placeholder="例: ご飯小盛り(120g)、鮭1切れ(80g)、味噌汁1杯（未入力でも推定可能）"
                value={mealQuantity}
                onChange={(e) => setMealQuantity(e.target.value)}
                disabled={isAnalyzing || isSaving}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-indigo-500 transition-all disabled:opacity-60"
              />
            </div>

            {/* AI栄養推定トリガーボタン */}
            <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
              <p className="text-[10px] text-slate-500">
                AIが料理ごとの分量・食材から概算カロリーを自動計算します。
              </p>
              <button
                type="button"
                disabled={isAnalyzing || !mealText.trim()}
                onClick={handleAnalyzeText}
                className="px-3.5 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all shrink-0 cursor-pointer"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>AI推定中...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>AIでカロリーを推定</span>
                  </>
                )}
              </button>
            </div>

            {analysisError && (
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-1.5 mt-1">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>{analysisError}</span>
              </div>
            )}
          </div>

          {/* ③ 推定結果・栄養値の確認・手動修正エリア */}
          <div className={`p-3.5 rounded-xl border space-y-3 ${hasAiEstimated ? 'bg-amber-50/40 border-amber-200' : 'bg-slate-50/80 border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Utensils className="w-3.5 h-3.5 text-rose-500" />
                推定結果・栄養値（確認・修正可能）
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {isAnalyzing ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 border border-indigo-200 flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    AI推定中
                  </span>
                ) : hasAiEstimated ? (
                  <>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-amber-600" />
                      AI推定値（未確定）
                    </span>
                    {isStandardServingFallback && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200">
                        成人1人前基準で推定
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-[10px] text-slate-500 bg-white px-2 py-0.5 rounded-md border border-slate-200">
                    未推定（直接手入力も可能）
                  </span>
                )}
              </div>
            </div>

            {/* 料理名（メニュー名） & 推定した食事量 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-700">
                  料理名（表示メニュー名）
                </label>
                <input
                  type="text"
                  placeholder={mealText.trim() ? mealText.trim().slice(0, 30) : '例: 焼き鮭定食'}
                  value={mealName}
                  onChange={(e) => setMealName(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-rose-500 font-bold text-slate-900"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-700">
                  推定した食事量・分量
                </label>
                <input
                  type="text"
                  placeholder="例: ご飯150g・焼き鮭1切れ・味噌汁1杯"
                  value={estimatedPortion}
                  onChange={(e) => setEstimatedPortion(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-rose-500 text-slate-800"
                />
              </div>
            </div>

            {/* 複数料理の料理別内訳リスト */}
            {(hasAiEstimated || dishItems.length > 0) && (
              <div className="bg-white p-2.5 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-bold text-slate-800">
                    料理ごとの内訳（{dishItems.length}品 / 変更時は合計へ自動反映）
                  </span>
                  <button
                    type="button"
                    onClick={handleAddDishItem}
                    disabled={isSaving}
                    className="text-[10px] font-bold text-rose-700 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-0.5 rounded-lg flex items-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    料理を追加
                  </button>
                </div>

                {dishItems.length === 0 ? (
                  <p className="text-[10px] text-slate-400">
                    複数品目に分けたい場合は「料理を追加」から個別に入力できます。
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                    {dishItems.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5"
                      >
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={item.dishName}
                            onChange={(e) => handleDishTextChange(idx, 'dishName', e.target.value)}
                            placeholder="料理名"
                            className="flex-1 min-w-0 px-2 py-1 text-[11px] font-bold bg-white border border-slate-200 rounded-md text-slate-900"
                          />
                          <input
                            type="text"
                            value={item.portion}
                            onChange={(e) => handleDishTextChange(idx, 'portion', e.target.value)}
                            placeholder="分量 (例: 1人前)"
                            className="w-28 sm:w-32 px-2 py-1 text-[10px] bg-white border border-slate-200 rounded-md text-slate-700"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveDishItem(idx)}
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
                            onChange={(e) => handleDishTextChange(idx, 'ingredients', e.target.value)}
                            placeholder="食材"
                            className="sm:col-span-2 px-1.5 py-1 text-[10px] bg-white border border-slate-200 rounded text-slate-600"
                          />
                          <div className="flex items-center gap-0.5 bg-white border border-slate-200 rounded px-1.5 py-0.5">
                            <span className="text-[9px] text-rose-600 font-bold">kcal</span>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={item.calories}
                              onChange={(e) => handleDishNumericChange(idx, 'calories', e.target.value)}
                              className="w-full text-[11px] font-bold text-slate-900 text-right focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 合計カロリー */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] text-slate-500">
                <span className="font-semibold text-slate-700">合計の推定カロリー</span>
              </div>
              <div className="max-w-xs space-y-1">
                <label className="block text-[10px] font-bold text-slate-700">
                  カロリー (kcal)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0"
                  value={calories}
                  onChange={(e) => setCalories(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg text-center font-bold text-slate-800 focus:outline-none focus:border-rose-500"
                />
              </div>
            </div>

            {aiDescription && (
              <div className="p-2 bg-purple-50/50 rounded-lg border border-purple-100 text-[10px] text-purple-900 leading-relaxed">
                <span className="font-bold">AI推定の補足説明: </span>
                {aiDescription}
              </div>
            )}
          </div>

          {/* ④ スタッフメモ・聞き取り特記事項（任意） */}
          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-slate-600">
              スタッフ指導メモ・聞き取り補足（任意）
            </label>
            <input
              type="text"
              placeholder="例: 外食（和食ファミレス）、ドレッシング別添えで摂取"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-rose-500"
            />
          </div>

          {/* 運用上の安全ルール案内 */}
          <div className="p-2.5 bg-slate-100 rounded-xl text-[10px] text-slate-500 space-y-0.5 leading-relaxed">
            <p className="font-semibold text-slate-700">【安全設計ルール】</p>
            <p>
              ・「未確認（確認待ち）として保存」を選んだ場合、スタッフが確認・確定するまで1日の栄養集計やAI食事アドバイス分析には含まれません。
            </p>
            <p>
              ・「スタッフ確認済みとして確定保存」を選ぶと、朝食/昼食/夕食/間食の小計および1日の合計へ即時反映されます。
            </p>
          </div>
        </div>

        {/* モーダルフッター */}
        <div className="bg-slate-50 border-t border-slate-200 px-5 py-3 flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 rounded-xl hover:bg-slate-200 transition-colors cursor-pointer"
          >
            キャンセル
          </button>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={isSaving || isAnalyzing || !canSave}
              onClick={() => handleSaveMeal(false)}
              className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 rounded-xl text-xs font-bold transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="未確認・確認待ちとして登録（確定集計には含めない）"
            >
              {isSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Clock className="w-3.5 h-3.5 text-amber-600" />
              )}
              <span>未確認として保存</span>
            </button>

            <button
              type="button"
              disabled={isSaving || isAnalyzing || !canSave}
              onClick={() => handleSaveMeal(true)}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="スタッフ確認済みとして即時確定（確定集計に反映）"
            >
              {isSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-white" />
              )}
              <span>確認・確定して保存</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
