import React, { useState } from 'react';
import { MealRecord, Patient, Consultation } from '../../types';
import { MealEditModal } from './MealEditModal';
import {
  Bell,
  CheckCircle2,
  Edit3,
  AlertCircle,
  Calendar,
  Clock,
  User,
  ChevronRight,
  Sparkles,
  FileText,
  ShieldCheck,
  Check,
  MessageSquare,
} from 'lucide-react';

interface StaffPendingReviewsProps {
  pendingMeals: MealRecord[];
  unreadConsultations?: Consultation[];
  patients?: Patient[];
  onConfirmMeal: (mealId: string) => Promise<void>;
  onCorrectMeal: (
    mealId: string,
    correctedData: Partial<MealRecord>,
    reason: string
  ) => Promise<void>;
  onSelectPatient?: (patientId: string) => void;
  onNavigateConsultation?: (patientId: string) => void;
}

export const StaffPendingReviews: React.FC<StaffPendingReviewsProps> = ({
  pendingMeals,
  unreadConsultations = [],
  patients = [],
  onConfirmMeal,
  onCorrectMeal,
  onSelectPatient,
  onNavigateConsultation,
}) => {
  // 編集・算定対象の食事モーダル
  const [selectedMealForEdit, setSelectedMealForEdit] = useState<MealRecord | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // 並び順：① 食事日が新しいもの降順 ② 同じ日なら登録日時が新しいもの降順
  const sortedPendingMeals = [...pendingMeals].sort((a, b) => {
    const dateDiff = b.mealDate.localeCompare(a.mealDate);
    if (dateDiff !== 0) return dateDiff;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  const getMealTypeLabel = (type: string) => {
    switch (type) {
      case 'breakfast': return '朝食';
      case 'lunch': return '昼食';
      case 'dinner': return '夕食';
      case 'snack': return '間食';
      default: return type;
    }
  };

  const getMealTypeBadgeClass = (type: string) => {
    switch (type) {
      case 'breakfast': return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'lunch': return 'bg-blue-50 text-blue-800 border-blue-200';
      case 'dinner': return 'bg-purple-50 text-purple-800 border-purple-200';
      case 'snack': return 'bg-emerald-50 text-emerald-800 border-emerald-200';
      default: return 'bg-slate-50 text-slate-800 border-slate-200';
    }
  };

  const getPatientName = (patientId: string) => {
    const p = patients.find((pat) => pat.id === patientId);
    if (!p) return patientId;
    return p.name || patientId;
  };

  // そのまま確定するハンドラー（AI推定値がある場合など）
  const handleQuickConfirm = async (mealId: string) => {
    setConfirmingId(mealId);
    setFeedbackMessage(null);
    try {
      await onConfirmMeal(mealId);
      setFeedbackMessage({
        type: 'success',
        text: '食事記録を確認・確定しました。集計に反映されます。',
      });
    } catch (err: any) {
      setFeedbackMessage({
        type: 'error',
        text: err.message || '確定処理に失敗しました。',
      });
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <div className="space-y-4 pb-20">
      {/* 画面見出し */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
            <Bell className="w-4 h-4 text-amber-500" />
            食事確認待ち一覧
          </h2>
          <p className="text-xs text-slate-500">
            患者が登録した食事記録の内容を確認・算定し、正式な記録として確定します。
          </p>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
            pendingMeals.length > 0
              ? 'bg-amber-50 text-amber-800 border-amber-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          {pendingMeals.length > 0 ? `確認待ち ${pendingMeals.length}件` : '確認待ちはありません'}
        </span>
      </div>

      {/* フィードバック通知 */}
      {feedbackMessage && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between ${
            feedbackMessage.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedbackMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            className="text-slate-400 hover:text-slate-600 text-xs cursor-pointer ml-2"
          >
            閉じる
          </button>
        </div>
      )}

      {/* 未読・未対応の相談メッセージ一覧 */}
      {unreadConsultations.length > 0 && (
        <div className="bg-rose-50/60 border border-rose-200 rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
              <MessageSquare className="w-4 h-4 text-rose-600" />
              未読の患者相談メッセージ ({unreadConsultations.length}件)
            </h3>
            <span className="text-[10px] text-rose-700 bg-rose-100 px-2 py-0.5 rounded-full font-bold">
              要返信
            </span>
          </div>
          <p className="text-[11px] text-rose-700 leading-tight">
            患者から新しい質問や相談が届いています。クリックしてカルテを開き、返信または指導を行ってください。
          </p>

          <div className="space-y-2 pt-1">
            {unreadConsultations.map((c) => {
              const patientName = getPatientName(c.patientId);
              return (
                <div
                  key={c.id}
                  onClick={() => {
                    if (onNavigateConsultation) {
                      onNavigateConsultation(c.patientId);
                    } else if (onSelectPatient) {
                      onSelectPatient(c.patientId);
                    }
                  }}
                  className="bg-white p-3 rounded-xl border border-rose-200 shadow-2xs hover:border-rose-400 hover:shadow-xs transition-all cursor-pointer flex items-center justify-between gap-3 group"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-bold text-slate-900 group-hover:text-rose-600 transition-colors">
                        {patientName}
                      </span>
                      <span className="text-[10px] text-slate-400">{c.createdAt}</span>
                      <span className="text-[9px] bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded font-medium">
                        {c.category === 'meal'
                          ? '食事'
                          : c.category === 'condition'
                          ? '体調'
                          : c.category === 'schedule'
                          ? '予約'
                          : 'その他'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 truncate leading-relaxed">
                      {c.message}
                    </p>
                  </div>
                  <div className="flex items-center text-rose-600 text-xs font-bold shrink-0 gap-0.5 group-hover:translate-x-0.5 transition-transform">
                    <span>カルテで返信</span>
                    <ChevronRight className="w-4 h-4" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 一覧表示 */}
      {sortedPendingMeals.length === 0 ? (
        <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-2">
          <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div className="text-sm font-bold text-slate-800">
            確認待ちはありません
          </div>
          <div className="text-xs text-slate-500 max-w-sm mx-auto">
            すべての食事記録がスタッフにより確認・確定済みです。患者が新しい食事を登録すると、ここに確認待ちとして表示されます。
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs px-1">
            <span className="font-bold text-slate-700">
              食事確認待ち ({sortedPendingMeals.length}件)
            </span>
            <span className="text-slate-400 text-[11px]">食事日・登録日時の新しい順</span>
          </div>

          {sortedPendingMeals.map((meal) => {
            const isUncalculated =
              meal.calories === 0 &&
              meal.protein === 0 &&
              meal.fat === 0 &&
              meal.carbs === 0;
            const patientName = getPatientName(meal.patientId);

            return (
              <div
                key={meal.id}
                className="bg-white p-4 rounded-2xl border-2 border-amber-300 shadow-xs space-y-3 hover:border-amber-400 transition-all"
              >
                {/* ヘッダー: 患者名・日時・状態バッジ */}
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1">
                        <User className="w-3.5 h-3.5 text-rose-600" />
                        {patientName} 様
                      </span>
                      {onSelectPatient && (
                        <button
                          type="button"
                          onClick={() => onSelectPatient(meal.patientId)}
                          className="text-[10px] text-rose-600 hover:text-rose-700 hover:underline flex items-center cursor-pointer"
                        >
                          患者詳細 <ChevronRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <span className="flex items-center gap-0.5">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        {meal.mealDate}
                      </span>
                      <span className="flex items-center gap-0.5">
                        <Clock className="w-3 h-3 text-slate-400" />
                        {meal.createdAt}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                      <Bell className="w-3 h-3 text-amber-600" />
                      スタッフ確認待ち
                    </span>
                    {isUncalculated ? (
                      <span className="text-[9px] text-slate-500 font-medium">
                        患者登録（未算定）
                      </span>
                    ) : (
                      <span className="text-[9px] text-indigo-600 font-medium flex items-center gap-0.5">
                        <Sparkles className="w-2.5 h-2.5" />
                        AI推定値あり
                      </span>
                    )}
                  </div>
                </div>

                {/* 食事区分 & 食事内容 */}
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${getMealTypeBadgeClass(
                        meal.mealType
                      )}`}
                    >
                      {getMealTypeLabel(meal.mealType)}
                    </span>
                    <span className="text-xs sm:text-sm font-bold text-slate-900">
                      {meal.mealName}
                    </span>
                  </div>

                  {meal.description && (
                    <div className="text-[11px] text-slate-600 bg-slate-50 p-2 rounded-xl border border-slate-100 flex items-start gap-1.5 mt-1">
                      <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <span>{meal.description}</span>
                    </div>
                  )}
                </div>

                {/* 栄養値の表示状態（未算定 vs AI推定） */}
                {isUncalculated ? (
                  <div className="bg-amber-50/70 p-2.5 rounded-xl border border-amber-200 text-xs text-amber-900 space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-[11px]">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>栄養値：未算定（確認・算定が必要です）</span>
                    </div>
                    <p className="text-[10px] text-amber-800 leading-relaxed">
                      ※スタッフが確認・算定するまで、0 kcal等の実績値として扱われず集計にも算入されません。
                    </p>
                  </div>
                ) : (
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-xs space-y-1.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-slate-500 font-semibold flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-indigo-500" />
                        AI推定値（未確定・スタッフ確認待ち）:
                      </span>
                      <span className="text-amber-700 font-medium">※確定前のため集計対象外</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1 text-center font-bold text-slate-800">
                      <div className="bg-white p-1.5 rounded-lg border border-slate-100">
                        <span className="text-[9px] text-slate-400 block font-normal">カロリー</span>
                        <span className="text-xs">{meal.calories}</span>
                        <span className="text-[9px] font-normal text-slate-400 ml-0.5">kcal</span>
                      </div>
                      <div className="bg-blue-50/40 p-1.5 rounded-lg border border-blue-100">
                        <span className="text-[9px] text-blue-600 block font-normal">P</span>
                        <span className="text-xs text-blue-950">{meal.protein}</span>
                        <span className="text-[9px] font-normal text-slate-400 ml-0.5">g</span>
                      </div>
                      <div className="bg-amber-50/40 p-1.5 rounded-lg border border-amber-100">
                        <span className="text-[9px] text-amber-600 block font-normal">F</span>
                        <span className="text-xs text-amber-950">{meal.fat}</span>
                        <span className="text-[9px] font-normal text-slate-400 ml-0.5">g</span>
                      </div>
                      <div className="bg-emerald-50/40 p-1.5 rounded-lg border border-emerald-100">
                        <span className="text-[9px] text-emerald-600 block font-normal">C</span>
                        <span className="text-xs text-emerald-950">{meal.carbs}</span>
                        <span className="text-[9px] font-normal text-slate-400 ml-0.5">g</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* アクションボタンバー */}
                <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setSelectedMealForEdit(meal)}
                    className="flex-1 py-2 px-3 bg-rose-600 hover:bg-rose-700 active:scale-[0.99] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{isUncalculated ? '確認・算定する' : '確認・修正して確定'}</span>
                  </button>

                  {!isUncalculated && meal.calories > 0 && (
                    <button
                      type="button"
                      disabled={confirmingId === meal.id}
                      onClick={() => handleQuickConfirm(meal.id)}
                      className="py-2 px-3 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{confirmingId === meal.id ? '確定中...' : 'この内容で確定'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 既存 MealEditModal の呼び出し */}
      {selectedMealForEdit && (
        <MealEditModal
          meal={selectedMealForEdit}
          isOpen={Boolean(selectedMealForEdit)}
          onClose={() => setSelectedMealForEdit(null)}
          onSaveCorrection={async (mealId, correctedData, reason) => {
            await onCorrectMeal(mealId, correctedData, reason);
            setSelectedMealForEdit(null);
            setFeedbackMessage({
              type: 'success',
              text: '食事記録を修正・確定しました。集計に反映されます。',
            });
          }}
          onConfirmAsIs={async (mealId) => {
            await onConfirmMeal(mealId);
            setSelectedMealForEdit(null);
            setFeedbackMessage({
              type: 'success',
              text: '食事記録を確定しました。集計に反映されます。',
            });
          }}
        />
      )}

      {/* 運用ポリシー案内 */}
      <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl text-[11px] text-slate-600 flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
        <div>
          <strong className="text-slate-800">スタッフ確認制の安全運用:</strong>
          <br />
          患者が記録した食事や写真によるAI推定値は、スタッフが確認・算定して確定するまで「今日の目標と実績」「カロリー収支」「PFCバランス」「16週進捗」などの確定集計には一切算入されません。
        </div>
      </div>
    </div>
  );
};
