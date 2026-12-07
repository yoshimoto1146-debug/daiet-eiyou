import React, { useState } from 'react';
import { MealRecord } from '../../types';
import { dataService } from '../../services/dataService';
import {
  Utensils,
  CheckCircle2,
  Clock,
  Trash2,
  AlertCircle,
  Send,
  Loader2,
  Calendar,
  FileText,
  Info,
} from 'lucide-react';

interface PatientMealProps {
  patientId: string;
  meals: MealRecord[];
  onMealsUpdated: () => void;
}

export const PatientMeal: React.FC<PatientMealProps> = ({
  patientId,
  meals,
  onMealsUpdated,
}) => {
  // 入力フォーム状態（テキスト記録に専念）
  const [mealDate, setMealDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [mealType, setMealType] = useState<'breakfast' | 'lunch' | 'dinner' | 'snack'>('breakfast');
  const [mealName, setMealName] = useState<string>('');
  const [memo, setMemo] = useState<string>('');

  // 送信・UI状態
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // 削除確認モーダル状態
  const [mealToDelete, setMealToDelete] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // 食事登録送信ハンドラー（Gemini APIは呼び出さず、スタッフ確認待ちとして送信）
  const handleSubmitMeal = async (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedMealName = mealName.trim();
    if (!trimmedMealName) {
      setErrorMessage('食事内容（メニューや食べたもの）を入力してください。');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessNotice(null);

    try {
      const trimmedMemo = memo.trim();

      // 既存MealRecordモデルと整合させたスタッフ確認待ち登録
      // ※患者側では栄養値を無理に入力させず、初期値（未算定）として安全に保存
      // ※スタッフが確認・AI解析・修正を行って初めて正式な確定集計に算入される
      await dataService.addMealRecord({
        patientId,
        mealDate,
        mealType,
        mealName: trimmedMealName,
        calories: 0,
        protein: 0,
        fat: 0,
        carbs: 0,
        description: trimmedMemo ? trimmedMemo : undefined,
        status: 'ai_proposed', // スタッフ確認待ち（未確認）
      });

      // 送信成功時のみフォームリセット
      setMealName('');
      setMemo('');
      setSuccessNotice('食事記録を送信しました（スタッフ確認・栄養算定待ち）。');

      // リスト更新
      onMealsUpdated();
    } catch (err: any) {
      console.error('[PatientMeal] Submit meal failed:', err);
      // 失敗時はユーザーの入力値を消さずにエラーメッセージを表示
      setErrorMessage(
        err.message || '食事記録の送信に失敗しました。通信環境をご確認のうえ、もう一度お試しください。'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // 食事記録の削除確定ハンドラー
  const handleConfirmDeleteRecord = async () => {
    if (!mealToDelete) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await dataService.deleteMealRecord(mealToDelete);
      setMealToDelete(null);
      onMealsUpdated();
    } catch (err: any) {
      console.error('[PatientMeal] Delete meal failed:', err);
      setDeleteError(err.message || '削除に失敗しました。');
    } finally {
      setIsDeleting(false);
    }
  };

  // 本日の確定済み食事のみを安全に集計（スタッフ確認前の記録は絶対に含めない）
  const todayDateStr = new Date().toISOString().split('T')[0];
  const patientMeals = meals.filter((m) => m.patientId === patientId);

  const confirmedTodayMeals = patientMeals.filter(
    (m) =>
      m.mealDate === todayDateStr &&
      (m.status === 'staff_confirmed' || m.status === 'staff_corrected')
  );

  const pendingTodayMealsCount = patientMeals.filter(
    (m) => m.mealDate === todayDateStr && m.status === 'ai_proposed'
  ).length;

  const confirmedTotals = confirmedTodayMeals.reduce(
    (acc, cur) => ({
      calories: acc.calories + cur.calories,
      protein: acc.protein + cur.protein,
      fat: acc.fat + cur.fat,
      carbs: acc.carbs + cur.carbs,
    }),
    { calories: 0, protein: 0, fat: 0, carbs: 0 }
  );

  const getMealTypeLabel = (type: string) => {
    switch (type) {
      case 'breakfast': return '朝食';
      case 'lunch': return '昼食';
      case 'dinner': return '夕食';
      case 'snack': return '間食';
      default: return type;
    }
  };

  return (
    <div className="space-y-4 pb-20">
      {/* 画面見出し */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
            <Utensils className="w-4 h-4 text-rose-600" />
            毎日の食事記録
          </h2>
          <p className="text-xs text-slate-500">
            食事内容をテキストで記録して送信すると、スタッフが確認・栄養算定を行います。
          </p>
        </div>
      </div>

      {/* 食事入力フォーム */}
      <form
        onSubmit={handleSubmitMeal}
        className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3"
      >
        {/* ① 食事日 ＆ ② 食事区分 */}
        <div className="space-y-2.5">
          {/* 日付指定 */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-rose-500" />
              <span>食事日:</span>
              <span className="text-[10px] text-rose-500 font-semibold">*必須</span>
            </label>
            <input
              type="date"
              value={mealDate}
              onChange={(e) => setMealDate(e.target.value)}
              disabled={isSubmitting}
              className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:bg-white transition-all"
            />
          </div>

          {/* 食事区分ボタン */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              <span>食事区分:</span>
              <span className="text-[10px] text-rose-500 font-semibold ml-1">*必須</span>
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {(['breakfast', 'lunch', 'dinner', 'snack'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setMealType(type)}
                  disabled={isSubmitting}
                  className={`py-2 px-1 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                    mealType === type
                      ? 'bg-rose-50 border-rose-400 text-rose-700 shadow-2xs'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {getMealTypeLabel(type)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ③ 食事内容（必須） */}
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
            <span className="flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-rose-500" />
              <span>食事内容:</span>
              <span className="text-[10px] text-rose-500 font-semibold">*必須</span>
            </span>
            <span className="text-[10px] text-slate-400">食べたものを詳しく入力</span>
          </label>
          <textarea
            rows={3}
            placeholder="例: ご飯150g、焼き魚、味噌汁、サラダ（ドレッシング少々）"
            value={mealName}
            onChange={(e) => setMealName(e.target.value)}
            disabled={isSubmitting}
            className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500 focus:bg-white transition-all resize-none"
          />
        </div>

        {/* ④ 補足メモ（任意） */}
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
            <span className="flex items-center gap-1">
              <span>補足メモ:</span>
              <span className="text-[10px] text-slate-400 font-normal ml-1">（任意）</span>
            </span>
            <span className="text-[10px] text-slate-400">調理法や状況など</span>
          </label>
          <input
            type="text"
            placeholder="例: 外食で定食を食べた、油分控えめ、間食でナッツ少量"
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            disabled={isSubmitting}
            className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500 focus:bg-white transition-all"
          />
        </div>

        {/* 写真保存についての案内（誤認防止） */}
        <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 flex items-start gap-2 text-slate-600">
          <Info className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
          <p className="text-[11px] leading-relaxed">
            お食事の内容や分量はテキストで詳しくご記入ください。送信された内容はスタッフが確認し、正確なカロリーとPFC（タンパク質・脂質・炭水化物）を算定します。
          </p>
        </div>

        {/* ⑤ 送信ボタン */}
        <button
          type="submit"
          disabled={isSubmitting || !mealName.trim()}
          className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer ${
            isSubmitting || !mealName.trim()
              ? 'bg-slate-300 cursor-not-allowed'
              : 'bg-rose-600 hover:bg-rose-700 active:scale-[0.99]'
          }`}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>食事記録を送信中...</span>
            </>
          ) : (
            <>
              <Send className="w-4 h-4" />
              <span>食事を登録（スタッフへ送信）</span>
            </>
          )}
        </button>

        {/* エラーメッセージ */}
        {errorMessage && (
          <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-start gap-1.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <div>{errorMessage}</div>
          </div>
        )}

        {/* 成功通知 */}
        {successNotice && (
          <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-start gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <div>{successNotice}</div>
          </div>
        )}
      </form>

      {/* 本日の確定摂取量サマリー（スタッフ確認済みの食事のみを集計） */}
      <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200/80 p-4 rounded-2xl shadow-xs space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-blue-950 flex items-center gap-1">
            <Utensils className="w-3.5 h-3.5 text-blue-700" />
            <span>本日の確定摂取量</span>
          </h3>
          <span className="text-[10px] text-blue-700 bg-blue-100/70 px-2 py-0.5 rounded-full font-medium">
            スタッフ確認済みのみ
          </span>
        </div>

        <div className="grid grid-cols-4 gap-2 text-center text-xs">
          <div className="bg-white/80 p-2 rounded-xl border border-blue-100">
            <div className="text-[10px] text-slate-500">カロリー</div>
            <div className="font-extrabold text-blue-900 text-sm mt-0.5">
              {confirmedTodayMeals.length > 0 ? (
                <>
                  {Math.round(confirmedTotals.calories)}
                  <span className="text-[10px] font-normal">kcal</span>
                </>
              ) : (
                <span className="text-xs text-slate-400 font-medium">—</span>
              )}
            </div>
          </div>
          <div className="bg-white/80 p-2 rounded-xl border border-blue-100">
            <div className="text-[10px] text-slate-500">P(タンパク質)</div>
            <div className="font-extrabold text-blue-900 text-sm mt-0.5">
              {confirmedTodayMeals.length > 0 ? (
                <>
                  {Math.round(confirmedTotals.protein * 10) / 10}
                  <span className="text-[10px] font-normal">g</span>
                </>
              ) : (
                <span className="text-xs text-slate-400 font-medium">—</span>
              )}
            </div>
          </div>
          <div className="bg-white/80 p-2 rounded-xl border border-blue-100">
            <div className="text-[10px] text-slate-500">F(脂質)</div>
            <div className="font-extrabold text-blue-900 text-sm mt-0.5">
              {confirmedTodayMeals.length > 0 ? (
                <>
                  {Math.round(confirmedTotals.fat * 10) / 10}
                  <span className="text-[10px] font-normal">g</span>
                </>
              ) : (
                <span className="text-xs text-slate-400 font-medium">—</span>
              )}
            </div>
          </div>
          <div className="bg-white/80 p-2 rounded-xl border border-blue-100">
            <div className="text-[10px] text-slate-500">C(炭水化物)</div>
            <div className="font-extrabold text-blue-900 text-sm mt-0.5">
              {confirmedTodayMeals.length > 0 ? (
                <>
                  {Math.round(confirmedTotals.carbs * 10) / 10}
                  <span className="text-[10px] font-normal">g</span>
                </>
              ) : (
                <span className="text-xs text-slate-400 font-medium">—</span>
              )}
            </div>
          </div>
        </div>

        {/* 確認待ちの食事がある場合のアナウンス */}
        {pendingTodayMealsCount > 0 && (
          <div className="text-[11px] text-amber-800 bg-amber-50/80 p-2 rounded-xl border border-amber-200/60 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>
              本日登録されたお食事のうち <strong>{pendingTodayMealsCount}件</strong> がスタッフ確認待ちです。確認・算定完了後に合計へ反映されます。
            </span>
          </div>
        )}
      </div>

      {/* 登録済み食事一覧 */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-slate-800">
            登録済みの食事 ({patientMeals.length}件)
          </h3>
          <span className="text-[10px] text-slate-400">新しい順</span>
        </div>

        {patientMeals.length === 0 ? (
          <div className="p-8 text-center bg-white rounded-2xl border border-dashed border-slate-200 text-xs text-slate-400">
            まだ食事記録はありません。上のフォームから本日の食事を登録してください。
          </div>
        ) : (
          <div className="space-y-2.5">
            {patientMeals.map((rec) => {
              const isConfirmed = rec.status === 'staff_confirmed' || rec.status === 'staff_corrected';

              return (
                <div
                  key={rec.id}
                  className={`bg-white border p-3.5 rounded-2xl shadow-xs space-y-2 transition-all ${
                    rec.status === 'ai_proposed'
                      ? 'border-amber-300 bg-gradient-to-b from-amber-50/20 to-white'
                      : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200">
                        {getMealTypeLabel(rec.mealType)}
                      </span>
                      <span className="text-xs font-bold text-slate-900">{rec.mealName}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-slate-400 flex items-center gap-0.5">
                        <Clock className="w-3 h-3" />
                        {rec.mealDate} {rec.createdAt}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError(null);
                          setMealToDelete(rec.id);
                        }}
                        className="text-slate-400 hover:text-red-500 transition-colors p-1 cursor-pointer"
                        title="記録を削除"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* 栄養値表示（未確認時は未算定・確認待ちを表示） */}
                  {isConfirmed ? (
                    <div className="text-xs text-slate-700 bg-slate-50 px-2.5 py-1.5 rounded-xl flex flex-wrap gap-x-3 gap-y-1">
                      <span>
                        <strong>カロリー:</strong> {rec.calories} kcal
                      </span>
                      <span>
                        <strong>P:</strong> {rec.protein}g
                      </span>
                      <span>
                        <strong>F:</strong> {rec.fat}g
                      </span>
                      <span>
                        <strong>C:</strong> {rec.carbs}g
                      </span>
                    </div>
                  ) : (
                    <div className="text-[11px] text-amber-800 bg-amber-50/60 px-2.5 py-1.5 rounded-xl border border-amber-200/50 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>カロリー・PFC: スタッフ確認・栄養算定待ち</span>
                    </div>
                  )}

                  {/* メモ・説明 */}
                  {rec.description && (
                    <div className="text-[11px] text-slate-600 leading-relaxed px-1 bg-slate-50/70 p-2 rounded-xl">
                      {rec.description}
                    </div>
                  )}

                  {/* ステータスバッジ（確認待ち vs 確認済み） */}
                  <div className="pt-1.5 flex items-center justify-between border-t border-slate-100 text-[10px]">
                    {rec.status === 'ai_proposed' ? (
                      <span className="inline-flex items-center gap-1 text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full font-medium">
                        <Clock className="w-3 h-3 text-amber-500" />
                        スタッフ確認待ち
                      </span>
                    ) : rec.status === 'staff_corrected' ? (
                      <span className="inline-flex items-center gap-1 text-purple-700 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-full font-medium">
                        <CheckCircle2 className="w-3 h-3 text-purple-500" />
                        スタッフ確認・算定済み ({rec.staffCorrection?.staffName || '担当者'})
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full font-medium">
                        <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                        スタッフ確認済み ({rec.staffCorrection?.staffName || '担当者'})
                      </span>
                    )}

                    <span className="text-[10px] text-slate-400">
                      {isConfirmed ? '集計に反映済み' : '集計対象外'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 削除確認モーダル */}
      {mealToDelete && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl p-5 shadow-xl space-y-4">
            <div className="flex items-center gap-2 text-rose-600">
              <Trash2 className="w-5 h-5" />
              <h3 className="font-bold text-sm text-slate-900">食事記録の削除</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              この食事記録を削除しますか？<br />
              削除した記録は元に戻せません。
            </p>
            {deleteError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{deleteError}</span>
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setMealToDelete(null)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-all cursor-pointer"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDeleteRecord}
                className="px-4 py-1.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 active:scale-95 text-white transition-all shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>削除中...</span>
                  </>
                ) : (
                  <span>削除する</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
