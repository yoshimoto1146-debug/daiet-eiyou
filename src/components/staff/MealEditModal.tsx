import React, { useState, useEffect } from 'react';
import { MealRecord } from '../../types';
import {
  X,
  CheckCircle2,
  AlertCircle,
  Save,
  Utensils,
  Calendar,
  Sparkles,
  Info,
  Scale,
  Clock,
} from 'lucide-react';

interface MealEditModalProps {
  meal: MealRecord;
  isOpen: boolean;
  onClose: () => void;
  onSaveCorrection: (
    mealId: string,
    correctedData: Partial<MealRecord>,
    reason: string
  ) => Promise<void>;
  onConfirmAsIs?: (mealId: string) => Promise<void>;
}

// 分量と詳細メモの分離ヘルパー
function extractPortionAndDescription(rawDesc?: string): {
  portion: string;
  description: string;
} {
  if (!rawDesc) return { portion: '', description: '' };
  const portionMatch = rawDesc.match(/【分量】([^\n]+)/);
  if (portionMatch) {
    const portion = portionMatch[1].trim();
    const rest = rawDesc
      .replace(/【分量】[^\n]+(\n)?/, '')
      .replace(/【詳細】(\n)?/, '')
      .trim();
    return { portion, description: rest };
  }
  return { portion: '', description: rawDesc };
}

export const MealEditModal: React.FC<MealEditModalProps> = ({
  meal,
  isOpen,
  onClose,
  onSaveCorrection,
  onConfirmAsIs,
}) => {
  const [mealDate, setMealDate] = useState<string>(meal.mealDate);
  const [mealType, setMealType] = useState<MealRecord['mealType']>(meal.mealType);
  const [mealName, setMealName] = useState<string>(meal.mealName);
  const [portion, setPortion] = useState<string>('');
  const [calories, setCalories] = useState<string>(String(meal.calories ?? 0));
  const [protein, setProtein] = useState<string>(String(meal.protein ?? 0));
  const [fat, setFat] = useState<string>(String(meal.fat ?? 0));
  const [carbs, setCarbs] = useState<string>(String(meal.carbs ?? 0));
  const [description, setDescription] = useState<string>('');
  const [reason, setReason] = useState<string>(
    meal.staffCorrection?.correctionReason || '写真・聞き取りによる分量および栄養素の補正'
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // モーダルオープン時または対象食事変更時に初期値を反映
  useEffect(() => {
    if (isOpen) {
      setMealDate(meal.mealDate);
      setMealType(meal.mealType);
      setMealName(meal.mealName || '');
      const parsed = extractPortionAndDescription(meal.description);
      setPortion(parsed.portion);
      setDescription(parsed.description);
      setCalories(String(meal.calories ?? 0));
      setProtein(String(meal.protein ?? 0));
      setFat(String(meal.fat ?? 0));
      setCarbs(String(meal.carbs ?? 0));
      setReason(
        meal.staffCorrection?.correctionReason ||
          (meal.status === 'ai_proposed'
            ? meal.calories === 0
              ? '患者登録食事内容の確認および栄養素の初回算定・確定'
              : '写真・聞き取りによる分量および栄養素の補正'
            : 'スタッフによる食事記録の再修正')
      );
      setErrorMessage(null);
    }
  }, [meal, isOpen]);

  if (!isOpen) return null;

  const getMealTypeLabel = (type: string) => {
    switch (type) {
      case 'breakfast': return '朝食';
      case 'lunch': return '昼食';
      case 'dinner': return '夕食';
      case 'snack': return '間食';
      default: return type;
    }
  };

  // バリデーション
  const validate = (): {
    isValid: boolean;
    data?: Partial<MealRecord>;
    error?: string;
  } => {
    if (!mealDate || !/^\d{4}-\d{2}-\d{2}$/.test(mealDate)) {
      return { isValid: false, error: '有効な食事日（YYYY-MM-DD）を選択してください。' };
    }

    if (!mealName.trim()) {
      return { isValid: false, error: '食事名（メニュー名）を入力してください。' };
    }

    const calNum = parseFloat(calories);
    if (isNaN(calNum) || !isFinite(calNum) || calNum < 0) {
      return {
        isValid: false,
        error: 'カロリーには0以上の有効な数値を入力してください（負数・非数は不可）。',
      };
    }

    const pNum = parseFloat(protein);
    if (isNaN(pNum) || !isFinite(pNum) || pNum < 0) {
      return {
        isValid: false,
        error: 'タンパク質（P）には0以上の有効な数値を入力してください（負数・非数は不可）。',
      };
    }

    const fNum = parseFloat(fat);
    if (isNaN(fNum) || !isFinite(fNum) || fNum < 0) {
      return {
        isValid: false,
        error: '脂質（F）には0以上の有効な数値を入力してください（負数・非数は不可）。',
      };
    }

    const cNum = parseFloat(carbs);
    if (isNaN(cNum) || !isFinite(cNum) || cNum < 0) {
      return {
        isValid: false,
        error: '炭水化物（C）には0以上の有効な数値を入力してください（負数・非数は不可）。',
      };
    }

    if (!reason.trim()) {
      return { isValid: false, error: 'スタッフによる修正理由・確認メモを入力してください。' };
    }

    // 分量と詳細を統合してdescriptionに保持
    let combinedDescription = description.trim();
    if (portion.trim()) {
      combinedDescription = `【分量】${portion.trim()}${
        combinedDescription ? `\n【詳細】${combinedDescription}` : ''
      }`;
    }

    return {
      isValid: true,
      data: {
        mealDate,
        mealType,
        mealName: mealName.trim(),
        calories: Math.round(calNum),
        protein: Math.round(pNum * 10) / 10,
        fat: Math.round(fNum * 10) / 10,
        carbs: Math.round(cNum * 10) / 10,
        description: combinedDescription || undefined,
      },
    };
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const validation = validate();
    if (!validation.isValid || !validation.data) {
      setErrorMessage(validation.error || '入力内容をご確認ください。');
      return;
    }

    setIsSubmitting(true);
    try {
      await onSaveCorrection(meal.id, validation.data, reason.trim());
      onClose();
    } catch (err: any) {
      console.error('[MealEditModal] Save correction failed:', err);
      // 保存失敗時はユーザーの入力値を消さずにエラーメッセージを表示
      setErrorMessage(
        err.message || '食事記録の保存に失敗しました。もう一度お試しください。'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white w-full max-w-lg rounded-2xl border border-slate-200 shadow-xl overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] flex flex-col">
        {/* モーダルヘッダー */}
        <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-3.5 border-b border-slate-100 bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <Utensils className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                食事記録の確認・修正・確定
              </h3>
              <span className="text-[10px] text-slate-400 block">
                患者食事記録の栄養価をスタッフ判断で確定・補正します
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 rounded-xl transition-all disabled:opacity-50 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* フォームコンテナ（スクロール可能） */}
        <form onSubmit={handleSave} className="p-4 sm:p-5 space-y-3.5 text-xs overflow-y-auto">
          {/* エラーメッセージ */}
          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-rose-700">
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              <div className="leading-snug text-xs font-medium">
                {errorMessage}
              </div>
            </div>
          )}

          {/* ① AI推定値・元の値のリファレンスカード（混同防止） */}
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
              <span className="flex items-center gap-1">
                {meal.status === 'ai_proposed' ? (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    <span>元の入力値 / AI推定値（確認待ち）</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
                    <span>現在の確定値（確定済み記録）</span>
                  </>
                )}
              </span>
              <span
                className={`text-[9px] px-2 py-0.5 rounded-full font-bold border ${
                  meal.status === 'ai_proposed'
                    ? 'bg-amber-100 text-amber-900 border-amber-300'
                    : meal.status === 'staff_confirmed'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                    : 'bg-blue-100 text-blue-800 border-blue-200'
                }`}
              >
                {meal.status === 'ai_proposed'
                  ? '未確定（AI推定/患者登録）'
                  : meal.status === 'staff_confirmed'
                  ? 'スタッフ確認済み'
                  : 'スタッフ修正済み'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px] text-slate-600 pt-1">
              <div>
                <span className="text-slate-400 block font-normal">登録日 / 区分</span>
                <strong>{meal.mealDate} / {getMealTypeLabel(meal.mealType)}</strong>
              </div>
              <div>
                <span className="text-slate-400 block font-normal">登録メニュー名</span>
                <strong className="truncate block" title={meal.mealName}>{meal.mealName || '—'}</strong>
              </div>
              <div className="sm:col-span-2">
                <span className="text-slate-400 block font-normal">元の栄養値</span>
                {meal.calories === 0 && meal.protein === 0 && meal.fat === 0 && meal.carbs === 0 ? (
                  <span className="text-amber-700 font-semibold">未算定（0 kcal扱いなし）</span>
                ) : (
                  <strong>{meal.calories} kcal</strong>
                )}
              </div>
            </div>

            {meal.description && (
              <div className="text-[10px] text-slate-500 bg-white p-1.5 rounded-lg border border-slate-200 truncate">
                <span className="font-semibold text-slate-600">元のメモ: </span>
                {meal.description}
              </div>
            )}

            <p className="text-[9px] text-slate-400 pt-0.5 leading-tight">
              ※下の各項目を入力・保存すると「スタッフ確定値」として確定保存され、1日・週次の栄養集計に即時反映されます。
            </p>
          </div>

          {/* ② 食事日 ＆ 食事区分 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-rose-500" />
                <span>食事日</span> <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                value={mealDate}
                onChange={(e) => setMealDate(e.target.value)}
                disabled={isSubmitting}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-rose-500 bg-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <Utensils className="w-3.5 h-3.5 text-rose-500" />
                <span>食事区分</span> <span className="text-rose-500">*</span>
              </label>
              <select
                value={mealType}
                onChange={(e) =>
                  setMealType(e.target.value as MealRecord['mealType'])
                }
                disabled={isSubmitting}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-rose-500 bg-white"
              >
                <option value="breakfast">朝食</option>
                <option value="lunch">昼食</option>
                <option value="dinner">夕食</option>
                <option value="snack">間食</option>
              </select>
            </div>
          </div>

          {/* ③ 食品名 ＆ 食品の分量 */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                食品名・メニュー名 <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={mealName}
                onChange={(e) => setMealName(e.target.value)}
                placeholder="例: ご飯、焼き鮭、味噌汁"
                disabled={isSubmitting}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-rose-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <Scale className="w-3.5 h-3.5 text-slate-500" />
                <span>食品の分量</span>
              </label>
              <input
                type="text"
                value={portion}
                onChange={(e) => setPortion(e.target.value)}
                placeholder="例: 150g, 1切れ"
                disabled={isSubmitting}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-rose-500"
              />
            </div>
          </div>

          {/* ④ カロリー数値 */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-[11px] font-semibold text-slate-700">
                スタッフ確定カロリー <span className="text-rose-500">*</span>
              </label>
              <span className="text-[10px] text-slate-400">
                0以上の整数を入力
              </span>
            </div>

            <div className="bg-rose-50/50 p-2.5 rounded-xl border border-rose-100 max-w-xs">
              <span className="text-[10px] text-rose-700 font-semibold block mb-0.5">
                カロリー (kcal)
              </span>
              <input
                type="number"
                step="1"
                min="0"
                value={calories}
                onChange={(e) => setCalories(e.target.value)}
                disabled={isSubmitting}
                className="w-full px-2 py-1 bg-white rounded-lg border border-rose-200 font-bold text-xs text-slate-900 focus:outline-rose-500"
              />
            </div>
          </div>

          {/* ⑤ 食事内容詳細・メモ */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              食事内容詳細・患者メモ
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="例: 白米150g、サケの塩焼き1切れ、油分控えめ、間食なし"
              disabled={isSubmitting}
              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-rose-500 resize-none"
            />
          </div>

          {/* ⑥ スタッフ修正理由・指導メモ */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              スタッフ修正理由・指導メモ <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="例: 写真・聞き取りによる分量および栄養素の補正"
              disabled={isSubmitting}
              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-rose-500"
            />
            <span className="text-[10px] text-slate-400 block mt-0.5">
              ※確定者・日時と共に監査ログおよびカルテ履歴へ記録されます
            </span>
          </div>

          {/* モーダルフッター */}
          <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-all cursor-pointer disabled:opacity-50"
            >
              キャンセル
            </button>
            {meal.status === 'ai_proposed' && onConfirmAsIs && meal.calories > 0 && (
              <button
                type="button"
                onClick={async () => {
                  setIsSubmitting(true);
                  try {
                    await onConfirmAsIs(meal.id);
                    onClose();
                  } catch (err: any) {
                    setErrorMessage(err.message || '確定処理に失敗しました。');
                  } finally {
                    setIsSubmitting(false);
                  }
                }}
                disabled={isSubmitting}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {isSubmitting ? '確定中...' : '元の推定値でそのまま確定'}
              </button>
            )}
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {isSubmitting ? '保存中...' : '修正内容で確定する'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
