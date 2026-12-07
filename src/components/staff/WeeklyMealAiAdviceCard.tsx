import React, { useState } from 'react';
import { GENETIC_TYPE_OPTIONS } from '../../types';
import type { Patient } from '../../types';
import type { WeeklyMealAnalysisResult } from '../../utils/weeklyNutritionCalculator';
import { dataService } from '../../services/dataService';
import {
  Sparkles,
  Copy,
  Check,
  RotateCcw,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Trash2,
  FileText,
  Lightbulb,
  Info,
} from 'lucide-react';

interface WeeklyMealAiAdviceCardProps {
  patient: Patient;
  analysis: WeeklyMealAnalysisResult;
}

export const WeeklyMealAiAdviceCard: React.FC<WeeklyMealAiAdviceCardProps> = ({
  patient,
  analysis,
}) => {
  const [adviceText, setAdviceText] = useState<string>('');
  const [keyPoints, setKeyPoints] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [customNote, setCustomNote] = useState<string>('');

  const { period, summary, calorieAnalysis, pfcAnalysis, inBodyComparison, days } = analysis;

  const hasConfirmedMeals = summary.confirmedMealsCount > 0 || summary.validConfirmedDaysCount > 0;
  const hasPendingMeals = summary.pendingMealsCount > 0;

  // スタッフによる明示的クリックでのみGemini APIを実行（無料枠・安全設計）
  const handleGenerate = async () => {
    if (!hasConfirmedMeals) {
      setErrorMessage('確定済みの食事記録がないため、アドバイスを生成できません。');
      return;
    }

    if (isLoading) return; // 二重送信防止

    setIsLoading(true);
    setErrorMessage(null);

    try {
      // 日別サマリーの整形（確定データのみ）
      const daysSummary = days.map((d) => ({
        dateStr: d.dateStr,
        dayOfWeek: d.dayOfWeek,
        formattedDate: d.formattedDate,
        dayStatusText: d.dayStatusText,
        mealCount: d.mealCount,
        formattedCalories: d.formattedCalories,
      }));

      // 患者年代・性別などの安全な属性（氏名は含めない）
      let age: number | undefined;
      if (patient.birthDate) {
        const [by, bm, bd] = patient.birthDate.split('-').map(Number);
        const birth = new Date(by, bm - 1, bd);
        const now = new Date();
        age = now.getFullYear() - birth.getFullYear();
        const m = now.getMonth() - birth.getMonth();
        if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) {
          age--;
        }
      } else if (patient.profile?.registeredAge != null) {
        age = patient.profile.registeredAge;
      }

      const geneticMeta = patient.profile?.geneticTest;
      const geneticTestPayload =
        geneticMeta && geneticMeta.status === 'tested'
          ? {
              status: geneticMeta.status,
              type: geneticMeta.type,
              typeLabel: GENETIC_TYPE_OPTIONS.find((opt) => opt.value === geneticMeta.type)?.label,
              testedGene: geneticMeta.testedGene,
              notes: geneticMeta.notes,
            }
          : undefined;

      const result = await dataService.generateWeeklyMealAdvice({
        period,
        summary,
        calorieAnalysis,
        pfcAnalysis,
        inBodyComparison: inBodyComparison.hasInBodyData ? inBodyComparison : undefined,
        daysSummary,
        patientInfo: {
          age,
          gender: patient.gender,
          targetCalories: calorieAnalysis.targetCalories,
          geneticTest: geneticTestPayload,
        },
        customStaffNote: customNote.trim() || undefined,
      });

      if (!result.advice) {
        throw new Error('アドバイス文章の取得に失敗しました。');
      }

      setAdviceText(result.advice);
      setKeyPoints(result.keyPoints || []);
    } catch (err: any) {
      console.error('Failed to generate weekly meal advice:', err);
      setErrorMessage(
        err.message || 'AIアドバイスの生成中にエラーが発生しました。時間を置いて再度お試しください。'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!adviceText) return;
    try {
      await navigator.clipboard.writeText(adviceText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (err) {
      console.error('Failed to copy advice text:', err);
      // フォールバック: textareaからコピー
      const ta = document.getElementById('ai-advice-textarea') as HTMLTextAreaElement | null;
      if (ta) {
        ta.select();
        document.execCommand('copy');
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    }
  };

  const handleClear = () => {
    setAdviceText('');
    setKeyPoints([]);
    setErrorMessage(null);
    setCopied(false);
  };

  return (
    <div className="bg-gradient-to-br from-indigo-50/70 via-white to-purple-50/50 p-4 sm:p-5 rounded-2xl border-2 border-indigo-200 shadow-xs space-y-4">
      {/* カードヘッダー */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold shadow-xs">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                AI食事アドバイス作成支援
              </h3>
              <span className="text-[10px] font-semibold bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full border border-indigo-200">
                Gemini連携
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              この1週間の確定データをもとに、患者様へのお伝え用アドバイス文章を作成します
            </p>
          </div>
        </div>

        {adviceText && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-600 px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            クリア
          </button>
        )}
      </div>

      {/* 事前注意・確認ステータス表示 */}
      {hasPendingMeals && (
        <div className="bg-amber-50 p-3 rounded-xl border border-amber-200 flex items-start gap-2.5 text-xs text-amber-800">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-amber-900">
              確認待ちの食事が {summary.pendingMealsCount} 件あります
            </p>
            <p className="text-[11px] text-amber-700 leading-relaxed">
              ※AIアドバイスは、スタッフにより確定済みの食事（{summary.confirmedMealsCount}件）のみを集計して文章化します。
              未確定の食事を反映したい場合は、先に「1日食事指導」または「食事履歴」にて確定を行ってください。
            </p>
          </div>
        </div>
      )}

      {!hasConfirmedMeals && (
        <div className="bg-rose-50 p-3 rounded-xl border border-rose-200 flex items-start gap-2.5 text-xs text-rose-800">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-rose-900">
              確定済みの食事記録がありません
            </p>
            <p className="text-[11px] text-rose-700 leading-relaxed">
              対象期間（{period.formattedPeriod}）内にスタッフ確定済みの食事が0件のため、アドバイス文章を生成できません。
              食事を1件以上確定すると生成可能になります。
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
            disabled={isLoading}
            className="text-[11px] font-bold text-rose-700 underline hover:text-rose-900 shrink-0"
          >
            再試行
          </button>
        </div>
      )}

      {/* 初期状態（まだ生成されていない場合） */}
      {!adviceText && !isLoading && (
        <div className="bg-white p-4 rounded-xl border border-indigo-100/80 space-y-3">
          <div className="flex items-start gap-2.5">
            <Lightbulb className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-xs font-bold text-slate-800">
                確定データから患者様向けアドバイスを瞬時に下書き作成
              </p>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                確定平均カロリー（{calorieAnalysis.formattedAverageCalories}）や目標カロリーとの差、記録継続日数の客観的事実に基づき、
                目標カロリーに対する食事量の調整を中心とした丁寧な文章（ねぎらい、良かった点、食事量の工夫、応援メッセージ）を作成します。
              </p>
            </div>
          </div>

          {/* 指導方針メモ（任意入力） */}
          <div className="pt-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              スタッフの重点指導メモ（任意）
            </label>
            <input
              type="text"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="例: 夜食を減らす提案を入れたい、食事量の調整を褒めたい など"
              className="w-full text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-indigo-400 focus:bg-white"
            />
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
            <span className="text-[10px] text-slate-400">
              ※ボタン押下時のみGemini APIを実行します（無料枠自動遵守）
            </span>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={!hasConfirmedMeals || isLoading}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold shadow-xs transition-all ${
                hasConfirmedMeals && !isLoading
                  ? 'bg-indigo-600 text-white hover:bg-indigo-700 active:scale-98 cursor-pointer'
                  : 'bg-slate-200 text-slate-400 cursor-not-allowed'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              この1週間のデータからAIアドバイスを生成する
            </button>
          </div>
        </div>
      )}

      {/* 生成中ローディング表示 */}
      {isLoading && (
        <div className="bg-white p-6 rounded-xl border border-indigo-100 flex flex-col items-center justify-center space-y-3 py-8">
          <div className="w-10 h-10 rounded-full bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 animate-spin">
            <Loader2 className="w-5 h-5" />
          </div>
          <div className="text-center space-y-1">
            <p className="text-xs font-bold text-slate-800">
              AIアドバイス文章を生成中...
            </p>
            <p className="text-[11px] text-slate-400">
              1週間の確定カロリーデータと記録状況を整理しています。数秒お待ちください。
            </p>
          </div>
        </div>
      )}

      {/* 生成完了後の表示（文章表示・編集・コピー） */}
      {adviceText && !isLoading && (
        <div className="space-y-3">
          {/* 要点サマリーバナー（AIが抽出した要点） */}
          {keyPoints.length > 0 && (
            <div className="bg-white p-3 rounded-xl border border-indigo-100 space-y-1.5">
              <span className="text-[11px] font-bold text-indigo-900 flex items-center gap-1.5">
                <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                今週の指導ポイント要約
              </span>
              <ul className="space-y-1 pl-1">
                {keyPoints.map((kp, idx) => (
                  <li
                    key={idx}
                    className="text-xs text-slate-700 flex items-start gap-1.5"
                  >
                    <span className="text-indigo-500 font-bold shrink-0 mt-0.5">•</span>
                    <span className="leading-relaxed">{kp}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* アドバイス文章編集エリア */}
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-indigo-600" />
                患者様向けアドバイス文章（編集可能）
              </span>
              <span className="text-[10px] text-slate-400">
                {adviceText.length} 文字
              </span>
            </div>

            <p className="text-[11px] text-slate-500">
              ※送信または手渡し前に、患者様のお名前の挿入や言い回しの調整などを直接編集できます。
            </p>

            <textarea
              id="ai-advice-textarea"
              value={adviceText}
              onChange={(e) => setAdviceText(e.target.value)}
              rows={11}
              className="w-full text-xs p-3 bg-slate-50/70 border border-slate-200 rounded-lg text-slate-800 leading-relaxed focus:outline-hidden focus:ring-2 focus:ring-indigo-400 focus:bg-white resize-y font-sans"
              placeholder="生成されたアドバイス文章..."
            />

            {/* アクションボタングループ */}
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
                    : 'bg-indigo-600 text-white hover:bg-indigo-700 active:scale-98'
                }`}
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4" />
                    クリップボードにコピーしました！
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    文章をコピーする
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 免責事項・スタッフ用注意書き */}
      <div className="bg-slate-50/80 p-2.5 rounded-xl border border-slate-200/70 text-[10px] text-slate-500 space-y-1">
        <p className="flex items-center gap-1 font-semibold text-slate-700">
          <Info className="w-3 h-3 text-slate-400" />
          AIアドバイス作成支援のご利用上の注意
        </p>
        <p className="leading-relaxed text-slate-500">
          ・本機能はスタッフの文章作成を支援するための下書き生成ツールです。患者様へ送信・指導する前に、必ずスタッフが内容の妥当性を確認してください。
          <br />
          ・医学的診断や治療を目的としたものではありません。生成された文章はデータベースには保存されません。
        </p>
      </div>
    </div>
  );
};
