import React, { useMemo } from 'react';
import { Patient, WeeklyGoal, InBodyRecord, GENETIC_TYPE_OPTIONS } from '../../types';
import { Target, Flag, Calendar, CheckCircle2, ShieldCheck, Heart, Dna, Activity } from 'lucide-react';
import { calculateTargetPfc } from '../../utils/bmrCalculator';
import { calculateLogicalTargetCalories } from '../../utils/calorieTargetCalculator';
import { InBodyProgressChart } from './InBodyProgressChart';

interface PatientGoalProps {
  patient: Patient;
  weeklyGoals: WeeklyGoal[];
  inBodyRecords?: InBodyRecord[];
}

export const PatientGoal: React.FC<PatientGoalProps> = ({ patient, weeklyGoals, inBodyRecords }) => {
  const { goal, profile } = patient;

  // 有効現在体重の決定（PatientHomeおよびStaffPatientDetailと同一優先順位）
  const initialWeight = profile?.initialWeight;
  const currentWeightExplicit = profile?.currentWeight;

  const latestInBodyRecord = useMemo(() => {
    if (!inBodyRecords || inBodyRecords.length === 0) return null;
    const sorted = [...inBodyRecords]
      .filter((r) => r.weight != null && !isNaN(r.weight) && r.weight > 0)
      .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt));
    return sorted[0] || null;
  }, [inBodyRecords]);

  const effectiveWeight = useMemo(() => {
    if (currentWeightExplicit !== undefined) {
      return currentWeightExplicit;
    }
    return latestInBodyRecord?.weight ?? initialWeight ?? null;
  }, [currentWeightExplicit, latestInBodyRecord, initialWeight]);

  // 目標摂取カロリー（目標体重 × 34 ロジカルダイエット方式）
  const calculatedTargetCalories = useMemo(() => {
    return calculateLogicalTargetCalories(profile?.targetWeight ?? goal?.targetWeight);
  }, [profile?.targetWeight, goal?.targetWeight]);

  // スタッフ確定の個別目標カロリー
  const calorieConf = goal?.calorieConfirmation;
  const isIndividualConfirmed = useMemo(() => {
    return (
      calorieConf?.isConfirmed === true &&
      typeof calorieConf.confirmedCalories === 'number' &&
      calorieConf.confirmedCalories > 0 &&
      goal?.targetDailyCalories !== undefined &&
      Math.round(calorieConf.confirmedCalories) === Math.round(goal.targetDailyCalories)
    );
  }, [calorieConf, goal?.targetDailyCalories]);

  const effectiveTargetCalories = useMemo(() => {
    if (isIndividualConfirmed && calorieConf?.confirmedCalories) {
      return calorieConf.confirmedCalories;
    }
    return calculatedTargetCalories;
  }, [isIndividualConfirmed, calorieConf?.confirmedCalories, calculatedTargetCalories]);

  // 目標PFCの解決（calculateTargetPfc による統一計算）
  const targetPfcResult = useMemo(() => {
    return calculateTargetPfc(effectiveTargetCalories, goal?.targetPfc);
  }, [effectiveTargetCalories, goal?.targetPfc]);

  const resolvedTargetPfc = useMemo(() => {
    if (targetPfcResult) {
      return {
        protein: targetPfcResult.formattedProtein,
        fat: targetPfcResult.formattedFat,
        carbs: targetPfcResult.formattedCarbs,
        isCustom: targetPfcResult.isCustom,
      };
    }
    return {
      protein: '未設定',
      fat: '未設定',
      carbs: '未設定',
      isCustom: false,
    };
  }, [targetPfcResult]);

  return (
    <div className="space-y-4 pb-20">
      <div>
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
          <Target className="w-4 h-4 text-rose-600" />
          4ヶ月プログラム目標設定
        </h2>
        <p className="text-xs text-slate-500">
          サクラ整骨院スタッフと共有している正式な目標プランです。
        </p>
      </div>

      {/* モチベーション・動機 */}
      <div className="bg-rose-50 border border-rose-200/80 p-4 rounded-2xl">
        <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800 mb-1.5">
          <Heart className="w-3.5 h-3.5 text-rose-500" />
          ダイエットの動機・なりたい姿
        </div>
        <p className="text-xs text-rose-950 font-medium leading-relaxed">
          「{goal?.mainMotivation || profile?.notes || '健康的な減量と生活習慣の改善'}」
        </p>
        <div className="mt-2 text-[10px] text-rose-700/80 flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5 text-rose-600" />
          担当スタッフ: {patient.assignedStaffName || '院長 桜井'}
          {goal?.confirmedAt && <span>（確定日: {goal.confirmedAt}）</span>}
        </div>
      </div>

      {/* 4ヶ月数値目標カード */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
          <Flag className="w-4 h-4 text-rose-600" />
          プログラム全体の数値ゴール
        </h3>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
            <div className="text-[10px] text-slate-500">体重目標</div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-slate-400 text-[11px]">
                {profile?.initialWeight != null ? `${profile.initialWeight}kg` : '未登録'}
              </span>
              <span className="text-slate-400">→</span>
              <span className="text-base font-black text-rose-600">
                {profile?.targetWeight != null ? `${profile.targetWeight}kg` : '未設定'}
              </span>
            </div>
            <div className="text-[10px] text-emerald-700 font-semibold mt-1">
              {profile?.initialWeight != null && profile?.targetWeight != null
                ? `${profile.targetWeight - profile.initialWeight <= 0 ? '' : '+'}${(profile.targetWeight - profile.initialWeight).toFixed(1)}kg 減量目標 (4ヶ月)`
                : '初回来院時に設定'}
            </div>
          </div>

          <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
            <div className="text-[10px] text-slate-500">体脂肪率目標</div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-slate-400 text-[11px]">
                {goal?.initialBodyFat != null && goal.initialBodyFat > 0
                  ? `${goal.initialBodyFat}%`
                  : profile?.bodyFatPercentage != null
                  ? `${profile.bodyFatPercentage}%`
                  : '未測定'}
              </span>
              <span className="text-slate-400">→</span>
              <span className="text-base font-black text-rose-600">
                {profile?.targetBodyFat != null ? `${profile.targetBodyFat}%` : '未設定'}
              </span>
            </div>
            <div className="text-[10px] text-emerald-700 font-semibold mt-1">
              {(() => {
                const baseFat = (goal?.initialBodyFat != null && goal.initialBodyFat > 0) ? goal.initialBodyFat : profile?.bodyFatPercentage;
                if (baseFat != null && profile?.targetBodyFat != null) {
                  const diff = profile.targetBodyFat - baseFat;
                  return `${diff <= 0 ? '' : '+'}${diff.toFixed(1)}% 絞り込み目標`;
                }
                return '初回InBody測定時に設定';
              })()}
            </div>
          </div>
        </div>

        {/* 1日の設定基準 */}
        <div className="pt-2 border-t border-slate-100 space-y-2.5 text-xs">
          {/* 現在の目標カロリー（メイン表示） */}
          <div className="space-y-1">
            <div className="flex justify-between items-center text-slate-700">
              <span className="font-medium flex items-center gap-1.5">
                <span>1日目標摂取カロリー:</span>
                {isIndividualConfirmed ? (
                  <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                    スタッフ確認済
                  </span>
                ) : (
                  <span className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-slate-100 text-slate-600">
                    推奨計算値
                  </span>
                )}
              </span>
              <span className="font-bold text-slate-900 text-sm">
                {effectiveTargetCalories != null ? (
                  `${effectiveTargetCalories.toLocaleString()} kcal`
                ) : (
                  <span className="text-slate-400 font-normal">未計算</span>
                )}
              </span>
            </div>
            <p className="text-[10px] text-slate-400">
              {isIndividualConfirmed
                ? `※担当スタッフが健康配慮・問診情報に基づき個別確定した指導目標です${calorieConf?.reasonDetail ? `（${calorieConf.reasonDetail}）` : ''}`
                : effectiveTargetCalories != null
                ? '※目標体重 × 34（ロジカルダイエット方式）から算出した推奨摂取目安です'
                : '※目標体重の登録後に計算されます'}
            </p>
          </div>

          <div className="bg-slate-50 p-2.5 rounded-xl space-y-1 text-[11px]">
            <div className="text-slate-500 font-semibold mb-1 flex items-center justify-between">
              <span>目標PFCバランス</span>
              <span className="text-[10px] text-slate-400 font-normal">
                {resolvedTargetPfc.isCustom ? 'スタッフ個別設定' : 'P:30% / F:20% / C:50% 自動追従'}
              </span>
            </div>
            <div className="flex justify-between text-slate-700">
              <span>・タンパク質 (P): {resolvedTargetPfc.protein}</span>
              <span>・脂質 (F): {resolvedTargetPfc.fat}</span>
              <span>・炭水化物 (C): {resolvedTargetPfc.carbs}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 肥満遺伝子検査結果（スタッフ登録がある場合のみ表示） */}
      {profile?.geneticTest?.status === 'tested' && (
        <div className="bg-white p-4 rounded-2xl border border-indigo-200 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <Dna className="w-4 h-4 text-indigo-600" />
              肥満遺伝子検査（体質タイプ診断結果）
            </h3>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-900 border border-indigo-200">
              整骨院カルテ連携
            </span>
          </div>

          <div className="bg-indigo-50/50 p-3 rounded-xl border border-indigo-100 space-y-2 text-xs">
            <div className="flex items-baseline justify-between flex-wrap gap-1">
              <div className="font-bold text-indigo-950 text-sm">
                {GENETIC_TYPE_OPTIONS.find((opt) => opt.value === profile.geneticTest?.type)?.label ||
                  profile.geneticTest?.type}
              </div>
              {profile.geneticTest?.testDate && (
                <span className="text-[10px] text-indigo-700">
                  確認日: {profile.geneticTest.testDate}
                </span>
              )}
            </div>

            <p className="text-[11px] text-slate-700 leading-relaxed bg-white/80 p-2.5 rounded-lg border border-indigo-100">
              {GENETIC_TYPE_OPTIONS.find((opt) => opt.value === profile.geneticTest?.type)?.description ||
                '一般的な代謝バランスに合わせた食事選択を心がけましょう。'}
            </p>

            {profile.geneticTest?.notes && (
              <div className="bg-white/90 p-2.5 rounded-lg border border-indigo-100 text-[11px] text-slate-700 space-y-0.5">
                <span className="font-bold text-indigo-900 block">担当スタッフからの生活・食事アドバイス:</span>
                <p className="whitespace-pre-wrap leading-relaxed">{profile.geneticTest.notes}</p>
              </div>
            )}

            <p className="text-[9.5px] text-slate-400 leading-tight pt-0.5">
              ※遺伝子タイプは体質傾向の参考情報です。特定食品を禁止したり目標カロリーを強制変更するものではありません。
            </p>
          </div>
        </div>
      )}

      {/* InBody 体組成・体重推移グラフ（測定記録がある場合のみ表示） */}
      {inBodyRecords && inBodyRecords.length > 0 && (
        <div className="space-y-2">
          <InBodyProgressChart
            records={inBodyRecords}
            targetWeight={profile?.targetWeight ?? goal?.targetWeight ?? undefined}
            targetBodyFat={profile?.targetBodyFat ?? goal?.targetBodyFat ?? undefined}
            initialWeight={profile?.initialWeight ?? goal?.initialWeight ?? undefined}
            initialBodyFat={goal?.initialBodyFat ?? undefined}
            showRecordList={false}
          />
        </div>
      )}

      {/* 週間マイルストーン */}
      <div className="space-y-2">
        <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
          <Calendar className="w-4 h-4 text-rose-600" />
          週間目標・アクションプラン
        </h3>

        {weeklyGoals.map((wg) => (
          <div
            key={wg.id}
            className={`p-3.5 rounded-2xl border text-xs space-y-2 ${
              wg.weekNumber === patient.currentWeek
                ? 'bg-white border-rose-300 ring-2 ring-rose-100 shadow-xs'
                : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                    wg.weekNumber === patient.currentWeek
                      ? 'bg-rose-600 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  第{wg.weekNumber}週
                </span>
                <span className="text-[11px] text-slate-500">
                  {wg.startDate} 〜 {wg.endDate}
                </span>
              </div>
              <span className="text-[11px] font-bold text-slate-800">
                目安体重: {wg.targetWeightForWeek}kg
              </span>
            </div>

            <div className="space-y-1 pl-1">
              {wg.actionGoals.map((action, idx) => (
                <div key={idx} className="flex items-center gap-1.5 text-slate-700">
                  <CheckCircle2
                    className={`w-3.5 h-3.5 shrink-0 ${
                      wg.achieved ? 'text-emerald-500' : 'text-slate-300'
                    }`}
                  />
                  <span>{action}</span>
                </div>
              ))}
            </div>

            {wg.staffComment && (
              <div className="bg-slate-50 p-2 rounded-lg text-[11px] text-slate-600">
                <strong className="text-slate-700">アドバイス: </strong>
                {wg.staffComment}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
