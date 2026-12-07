import React, { useEffect, useMemo, useState } from 'react';
import {
  GENETIC_TYPE_OPTIONS,
  type DailyMealAiAdviceResult,
  type InBodyRecord,
  type MealRecord,
  type Patient,
} from '../../types';
import { analyzeDailyMealForAdvice } from '../../utils/dailyMealAdviceAnalyzer';
import { calculateAgeFromBirthDate } from '../../utils/bmrCalculator';
import { dataService } from '../../services/dataService';
import {
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Loader2,
  Utensils,
  Copy,
  Check,
  RotateCcw,
  Trash2,
  FileText,
  Info,
  ArrowRight,
  ThumbsUp,
  Wrench,
  Scale,
  Edit3,
} from 'lucide-react';

interface DailyMealAiAdviceCardProps {
  patient: Patient;
  meals: MealRecord[];
  calculatedTargetCalories: number | null | undefined;
  selectedDateStr: string;
  effectiveCurrentWeight?: number | null;
  inBodyRecords?: InBodyRecord[];
  onOpenCalorieReviewModal?: () => void;
}

export const DailyMealAiAdviceCard: React.FC<DailyMealAiAdviceCardProps> = ({
  patient,
  meals,
  calculatedTargetCalories,
  selectedDateStr,
  effectiveCurrentWeight,
  inBodyRecords,
  onOpenCalorieReviewModal,
}) => {
  const [adviceResult, setAdviceResult] = useState<DailyMealAiAdviceResult | null>(null);
  const [editableMessage, setEditableMessage] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [customNote, setCustomNote] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  const analysis = useMemo(() => {
    return analyzeDailyMealForAdvice(patient, calculatedTargetCalories, meals, selectedDateStr, {
      effectiveCurrentWeight,
      inBodyRecords,
    });
  }, [patient, calculatedTargetCalories, meals, selectedDateStr, effectiveCurrentWeight, inBodyRecords]);

  // 患者または対象日が変わった際は前のアドバイス表示を安全にリセット
  useEffect(() => {
    setAdviceResult(null);
    setEditableMessage('');
    setErrorMessage(null);
    setCopied(false);
  }, [patient.id, selectedDateStr]);

  const handleGenerate = async () => {
    if (!analysis.canGenerate) {
      setErrorMessage('確定済みの食事記録がないため、毎日のAIアドバイスを生成できません。');
      return;
    }
    if (isLoading) return;

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const age =
        (patient.birthDate ? calculateAgeFromBirthDate(patient.birthDate) : null) ??
        patient.profile?.registeredAge ??
        undefined;
      const geneticMeta = patient.profile?.geneticTest;
      const geneticTestPayload =
        geneticMeta && geneticMeta.status === 'tested'
          ? {
              status: geneticMeta.status,
              type: geneticMeta.type,
              typeLabel: GENETIC_TYPE_OPTIONS.find((opt) => opt.value === geneticMeta.type)?.label,
              notes: geneticMeta.notes,
            }
          : undefined;

      const healthConsiderations = Array.isArray(patient.profile?.medicalHistory)
        ? patient.profile.medicalHistory.filter(Boolean)
        : undefined;

      const result = await dataService.generateDailyMealAdvice({
        targetDateStr: analysis.targetDateStr,
        target: analysis.target,
        actual: analysis.actual,
        weightBaselines: analysis.weightBaselines,
        slotCalories: analysis.slotCalories,
        progress: analysis.progress,
        weightProgressContext: analysis.weightProgressContext,
        comparison: analysis.comparison,
        mealSlots: analysis.mealSlots,
        confirmedMeals: analysis.confirmedMeals,
        patientInfo: {
          age,
          gender: patient.gender,
          healthConsiderations,
          geneticTest: geneticTestPayload,
        },
        customStaffNote: customNote.trim() || undefined,
      });

      setAdviceResult(result);
      setEditableMessage(result.patientMessageText || '');
    } catch (err: any) {
      console.error('Failed to generate daily meal advice:', err);
      setErrorMessage(
        err?.message || '毎日のAI食事アドバイス生成中にエラーが発生しました。時間を置いて再度お試しください。'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleClear = () => {
    setAdviceResult(null);
    setEditableMessage('');
    setErrorMessage(null);
    setCopied(false);
  };

  const handleCopy = async () => {
    if (!editableMessage) return;
    try {
      await navigator.clipboard.writeText(editableMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (err) {
      console.error('Failed to copy daily advice:', err);
      const ta = document.getElementById('daily-ai-advice-textarea') as HTMLTextAreaElement | null;
      if (ta) {
        ta.select();
        document.execCommand('copy');
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    }
  };

  const hasPending = analysis.actual.pendingMealsCount > 0;
  const calStatus = analysis.comparison.calories.status;
  const statusLabel =
    calStatus === 'on_target'
      ? '適正'
      : calStatus === 'under'
      ? '不足'
      : calStatus === 'over'
      ? '超過'
      : '未判定';
  const statusClass =
    calStatus === 'on_target'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : calStatus === 'under'
      ? 'bg-blue-50 text-blue-800 border-blue-200'
      : calStatus === 'over'
      ? 'bg-rose-50 text-rose-800 border-rose-200'
      : 'bg-slate-100 text-slate-600 border-slate-200';

  const isPartial = analysis.progress.isInProgress;

  return (
    <div className="bg-gradient-to-br from-indigo-50/70 via-white to-emerald-50/40 p-4 sm:p-5 rounded-2xl border-2 border-indigo-200 shadow-xs space-y-4">
      {/* ヘッダー */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold shadow-xs">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="text-sm font-bold text-slate-900">
                毎日のAI食事アドバイス（統一評価方針）
              </h4>
              <span className="text-[10px] font-semibold bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full border border-indigo-200">
                Gemini連携
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              ロジカルダイエットの目標カロリーを基準に、{selectedDateStr} の確定済み食事から食事量調整を中心とした評価・LINE用アドバイスを作成します
            </p>
          </div>
        </div>

        {adviceResult && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-600 px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            クリア
          </button>
        )}
      </div>

      {/* 分析基準サマリー + 体重基準カロリー（現在体重×34 / 目標体重×34 / 調整幅） */}
      <div className="bg-white p-3 rounded-xl border border-indigo-100 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-bold text-slate-700">適用目標:</span>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                analysis.target.source === 'individual_confirmed'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : analysis.target.source === 'standard_calculated'
                  ? 'bg-slate-100 text-slate-700 border-slate-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {analysis.target.sourceLabel} ({analysis.target.formattedCalories})
            </span>
            {isPartial && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-amber-50 text-amber-800 border-amber-200">
                途中経過
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] text-slate-500">
              確定済み: <strong className="text-slate-900">{analysis.actual.confirmedMealsCount}件</strong>
              {hasPending && (
                <span className="text-amber-700 font-semibold ml-1.5">
                  （未確定 {analysis.actual.pendingMealsCount}件は除外）
                </span>
              )}
            </span>
            {onOpenCalorieReviewModal && (
              <button
                type="button"
                onClick={onOpenCalorieReviewModal}
                className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 px-2 py-0.5 rounded-lg border border-rose-200 transition-colors cursor-pointer"
                title="体重ペースや体調に合わせて個別目標カロリーを見直す"
              >
                <Edit3 className="w-3 h-3" />
                目標カロリーを見直す
              </button>
            )}
          </div>
        </div>

        {/* 基本となる3つの基準カロリー計算 */}
        <div className="bg-slate-50/90 p-2.5 rounded-lg border border-slate-200/80 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-600">
            <Scale className="w-3 h-3 text-indigo-600" />
            <span>基本となる体重別基準カロリー（×34計算）</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
            <div className="bg-white p-2 rounded-lg border border-slate-200/70">
              <span className="text-[10px] text-slate-500 block">
                現在体重の基準 (現在体重{analysis.weightBaselines.currentWeightKg != null ? ` ${analysis.weightBaselines.currentWeightKg}kg` : ''} × 34)
              </span>
              <strong className="text-slate-900">{analysis.weightBaselines.formattedCurrentBaseline}</strong>
            </div>
            <div className="bg-white p-2 rounded-lg border border-slate-200/70">
              <span className="text-[10px] text-slate-500 block">
                目標体重の基準 (目標体重{analysis.weightBaselines.targetWeightKg != null ? ` ${analysis.weightBaselines.targetWeightKg}kg` : ''} × 34)
              </span>
              <strong className="text-slate-900">{analysis.weightBaselines.formattedTargetBaseline}</strong>
            </div>
            <div className="bg-white p-2 rounded-lg border border-slate-200/70">
              <span className="text-[10px] text-slate-500 block">
                目標に向けたカロリー調整幅 (現在基準 − 目標基準)
              </span>
              <strong className="text-indigo-700">{analysis.weightBaselines.formattedAdjustmentWidth}</strong>
            </div>
          </div>
          <p className="text-[10px] text-slate-500 leading-relaxed">
            ※「目標に向けたカロリー調整幅」は設定上の基準差分であり、実際の摂取カロリーや体重減少量そのものではありません。
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5 text-[11px]">
          <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
            <span className="text-[10px] text-slate-400 block">目標カロリー</span>
            <strong className="text-slate-900">{analysis.target.formattedCalories}</strong>
          </div>
          <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
            <span className="text-[10px] text-slate-400 block">
              {isPartial ? '現時点の摂取カロリー（途中）' : '確認済み摂取カロリー'}
            </span>
            <strong className="text-slate-900">{analysis.actual.formattedCalories}</strong>
          </div>
          <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
            <span className="text-[10px] text-slate-400 block">目標との差 (現在−目標)</span>
            <strong className="text-slate-900">{analysis.comparison.calories.formattedDiff}</strong>
          </div>
          <div className="bg-slate-50 p-2 rounded-lg border border-slate-100 flex flex-col justify-between">
            <span className="text-[10px] text-slate-400 block">
              評価{isPartial ? '（途中経過）' : ''}
            </span>
            <div className="flex items-center gap-1 flex-wrap mt-0.5">
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusClass}`}>
                {statusLabel}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 未確定食事がある場合の注意 */}
      {hasPending && (
        <div className="bg-amber-50 p-3 rounded-xl border border-amber-200 flex items-start gap-2.5 text-xs text-amber-800">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-amber-900">
              未確定（AI提案・確認待ち）の食事が {analysis.actual.pendingMealsCount} 件あります
            </p>
            <p className="text-[11px] text-amber-700 leading-relaxed">
              未確定の記録は確定した摂取量には含めず（0kcal扱いもしません）、確定済みの {analysis.actual.confirmedMealsCount} 件のみを集計・分析します。未確定分も反映する場合は先に下の食事一覧から確定してください。
            </p>
          </div>
        </div>
      )}

      {/* 確定済み食事0件時のブロック表示 */}
      {!analysis.canGenerate && (
        <div className="bg-rose-50 p-3 rounded-xl border border-rose-200 flex items-start gap-2.5 text-xs text-rose-800">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-rose-900">
              確定済みの食事記録がありません
            </p>
            <p className="text-[11px] text-rose-700 leading-relaxed">
              {selectedDateStr} に確定済みの食事が1件以上登録されると、目標摂取カロリーを基準にした毎日のAIアドバイスを生成できます。
            </p>
          </div>
        </div>
      )}

      {/* エラー表示 */}
      {errorMessage && (
        <div className="bg-rose-50 p-3 rounded-xl border border-rose-200 flex items-start justify-between gap-2 text-xs text-rose-800">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-rose-900">生成エラー</p>
              <p className="text-[11px] text-rose-700 mt-0.5">{errorMessage}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleGenerate}
            disabled={isLoading || !analysis.canGenerate}
            className="text-[11px] font-bold text-rose-700 underline hover:text-rose-900 shrink-0 cursor-pointer"
          >
            再試行
          </button>
        </div>
      )}

      {/* 初期状態・生成コントロール */}
      {!adviceResult && !isLoading && (
        <div className="bg-white p-3.5 rounded-xl border border-indigo-100/80 space-y-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              スタッフの重点指導メモ・体調や空腹感の共有（任意）
            </label>
            <input
              type="text"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="例: 最近少し空腹感が強い様子、夕食の揚げ物を減らす工夫を伝えたい など"
              className="w-full text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-indigo-400 focus:bg-white"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <span className="text-[10px] text-slate-400">
              ※ボタン押下時のみGemini APIを実行し、①〜⑨の形式で食事評価とLINE用メッセージを作成します
            </span>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={!analysis.canGenerate || isLoading}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold shadow-xs transition-all ${
                analysis.canGenerate && !isLoading
                  ? 'bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer'
                  : 'bg-slate-200 text-slate-400 cursor-not-allowed'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              この日の確定データからAIアドバイスを生成する
            </button>
          </div>
        </div>
      )}

      {/* 生成中ローディング */}
      {isLoading && (
        <div className="bg-white p-6 rounded-xl border border-indigo-100 flex flex-col items-center justify-center space-y-3 py-8">
          <div className="w-10 h-10 rounded-full bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 animate-spin">
            <Loader2 className="w-5 h-5" />
          </div>
          <div className="text-center space-y-1">
            <p className="text-xs font-bold text-slate-800">
              統一評価方針でAIアドバイスを生成中...
            </p>
            <p className="text-[11px] text-slate-400">
              総摂取カロリー・食事量・脂質・炭水化物・継続性の順で分析しています。
            </p>
          </div>
        </div>
      )}

      {/* 生成結果（①〜⑨の順番で整理表示 + 編集・コピー欄） */}
      {adviceResult && !isLoading && (() => {
        const bText = adviceResult.calorieBreakdownSummary?.breakfastLabel ?? analysis.slotCalories.formattedBreakfast;
        const lText = adviceResult.calorieBreakdownSummary?.lunchLabel ?? analysis.slotCalories.formattedLunch;
        const dText = adviceResult.calorieBreakdownSummary?.dinnerLabel ?? analysis.slotCalories.formattedDinner;
        const sText =
          adviceResult.calorieBreakdownSummary?.snackLabel !== undefined
            ? adviceResult.calorieBreakdownSummary.snackLabel
            : analysis.slotCalories.snack !== null || analysis.slotCalories.pendingSlots.includes('snack')
            ? analysis.slotCalories.formattedSnack
            : null;
        const totalText =
          adviceResult.calorieBreakdownSummary?.totalLabel ??
          (isPartial
            ? `${analysis.actual.formattedCalories}（途中経過）`
            : analysis.actual.formattedCalories);
        const diffText =
          adviceResult.calorieBreakdownSummary?.targetDiffLabel ??
          `${analysis.comparison.calories.formattedDiff}（評価: ${statusLabel}）`;

        return (
          <div className="space-y-3">
            {/* ①〜⑥ カロリー集計サマリー（①〜⑥の順番） */}
            <div className="bg-white p-3.5 rounded-xl border border-indigo-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Utensils className="w-3.5 h-3.5 text-indigo-600" />
                  食事別カロリー分析・目標比較（①〜⑥）
                </span>
                {isPartial && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                    途中経過（未入力は0kcal扱いしません）
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-50 px-3 py-2 rounded-lg border border-slate-100 flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">① 推定朝食カロリー</span>
                  <strong className={analysis.slotCalories.breakfast !== null ? 'text-slate-900' : 'text-slate-400 text-[11px]'}>
                    {bText}
                  </strong>
                </div>
                <div className="bg-slate-50 px-3 py-2 rounded-lg border border-slate-100 flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">② 推定昼食カロリー</span>
                  <strong className={analysis.slotCalories.lunch !== null ? 'text-slate-900' : 'text-slate-400 text-[11px]'}>
                    {lText}
                  </strong>
                </div>
                <div className="bg-slate-50 px-3 py-2 rounded-lg border border-slate-100 flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">③ 推定夕食カロリー</span>
                  <strong className={analysis.slotCalories.dinner !== null ? 'text-slate-900' : 'text-slate-400 text-[11px]'}>
                    {dText}
                  </strong>
                </div>
                <div className="bg-slate-50 px-3 py-2 rounded-lg border border-slate-100 flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">④ 推定間食カロリー</span>
                  <strong className={sText && analysis.slotCalories.snack !== null ? 'text-slate-900' : 'text-slate-400 text-[11px]'}>
                    {sText ?? '記録なし（ある場合のみ表示）'}
                  </strong>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-0.5">
                <div className="bg-indigo-50/60 px-3 py-2.5 rounded-lg border border-indigo-100 flex items-center justify-between gap-2">
                  <span className="font-bold text-indigo-950">⑤ 1日の推定総摂取カロリー</span>
                  <strong className="text-indigo-900">{totalText}</strong>
                </div>
                <div className="bg-indigo-50/60 px-3 py-2.5 rounded-lg border border-indigo-100 flex items-center justify-between gap-2">
                  <span className="font-bold text-indigo-950">⑥ 目標カロリーとの差</span>
                  <strong className="text-indigo-900">{diffText}</strong>
                </div>
              </div>
            </div>

            {/* ⑦ 食事内容の良い点 */}
            <div className="bg-emerald-50/70 p-3.5 rounded-xl border border-emerald-200 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                <ThumbsUp className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>⑦ 食事内容の良い点</span>
              </div>
              <ul className="space-y-1.5 text-xs text-emerald-950">
                {adviceResult.goodPoints.map((point, idx) => (
                  <li key={idx} className="flex items-start gap-2 leading-relaxed">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* ⑧ 改善すべき点（次の食事での調整・体重体調に応じた目標見直し目安含む） */}
            <div className="bg-amber-50/70 p-3.5 rounded-xl border border-amber-200 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                <Wrench className="w-4 h-4 text-amber-600 shrink-0" />
                <span>⑧ 改善すべき点・今後の無理ない調整案</span>
              </div>
              <ul className="space-y-1.5 text-xs text-amber-950">
                {adviceResult.improvements.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2 leading-relaxed">
                    <span className="text-amber-600 font-bold shrink-0">•</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              {/* 次の食事の具体的な工夫 */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs pt-1">
                <div className="bg-white p-2.5 rounded-lg border border-amber-200/70 space-y-1">
                  <span className="text-[11px] font-bold text-amber-900 block">
                    取り入れやすい食事・食材案
                  </span>
                  <ul className="space-y-1 text-slate-700">
                    {adviceResult.nextMealAdvice.whatToEat.map((food, idx) => (
                      <li key={idx} className="flex items-start gap-1.5 leading-relaxed">
                        <ArrowRight className="w-3 h-3 text-amber-600 shrink-0 mt-1" />
                        <span>{food}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="bg-white p-2.5 rounded-lg border border-amber-200/70 space-y-1">
                  <span className="text-[11px] font-bold text-amber-900 block">
                    量・脂質の無理ない調整目安
                  </span>
                  <ul className="space-y-1 text-slate-700">
                    {adviceResult.nextMealAdvice.howMuchToAdjust.map((adj, idx) => (
                      <li key={idx} className="flex items-start gap-1.5 leading-relaxed">
                        <ArrowRight className="w-3 h-3 text-amber-600 shrink-0 mt-1" />
                        <span>{adj}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {adviceResult.nextMealAdvice.keyFocus && (
                <div className="bg-white p-2.5 rounded-lg border border-amber-200/70 text-xs">
                  <span className="text-[11px] font-bold text-amber-900 block mb-0.5">
                    継続のために意識したいポイント
                  </span>
                  <p className="text-slate-700 leading-relaxed">{adviceResult.nextMealAdvice.keyFocus}</p>
                </div>
              )}

              {/* 体重・体調に応じた目標見直し目安（スタッフ確認用） */}
              {adviceResult.targetReviewComment && (
                <div className="bg-white p-2.5 rounded-lg border border-rose-200/80 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-rose-900">
                      体重・体調に応じた目標見直し目安（スタッフ確認用）
                    </span>
                    {onOpenCalorieReviewModal && (
                      <button
                        type="button"
                        onClick={onOpenCalorieReviewModal}
                        className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 px-2 py-0.5 rounded-md border border-rose-200 transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        目標カロリーを見直す
                      </button>
                    )}
                  </div>
                  <p className="text-slate-700 leading-relaxed">{adviceResult.targetReviewComment}</p>
                </div>
              )}
            </div>

            {/* ⑨ 本人に送るLINE用アドバイス（編集・コピー可） */}
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-indigo-600" />
                  ⑨ 本人に送るLINE用アドバイス（スタッフ確認・編集・コピー可能）
                </span>
                <span className="text-[10px] text-slate-400">
                  {editableMessage.length} 文字
                </span>
              </div>
              <textarea
                id="daily-ai-advice-textarea"
                value={editableMessage}
                onChange={(e) => setEditableMessage(e.target.value)}
                rows={9}
                className="w-full text-xs p-3 bg-slate-50/70 border border-slate-200 rounded-lg text-slate-800 leading-relaxed focus:outline-hidden focus:ring-2 focus:ring-indigo-400 focus:bg-white resize-y font-sans"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={isLoading}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-indigo-600 px-3 py-1.5 rounded-lg border border-slate-200 hover:border-indigo-300 bg-white hover:bg-indigo-50/50 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    再生成
                  </button>
                  <button
                    type="button"
                    onClick={handleClear}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-600 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    クリア
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleCopy}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer ${
                    copied
                      ? 'bg-emerald-600 text-white'
                      : 'bg-indigo-600 text-white hover:bg-indigo-700'
                  }`}
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4" />
                      コピーしました！
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      LINE用にコピーする
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 注意書き */}
      <div className="bg-slate-50/80 p-2.5 rounded-xl border border-slate-200/70 text-[10px] text-slate-500 space-y-1">
        <p className="flex items-center gap-1 font-semibold text-slate-700">
          <Info className="w-3 h-3 text-slate-400" />
          毎日のAI食事アドバイスご利用上の注意
        </p>
        <p className="leading-relaxed">
          ・評価優先順位：1.1日の総摂取カロリー → 2.食事全体の量 → 3.脂質 → 4.炭水化物 → 5.栄養バランス → 6.継続性（タンパク質増加やPFC中心の指導は行いません）。未入力時間帯は0kcal扱いせず途中経過として評価します。本人に送信する前にスタッフが内容をご確認ください。
        </p>
      </div>
    </div>
  );
};

