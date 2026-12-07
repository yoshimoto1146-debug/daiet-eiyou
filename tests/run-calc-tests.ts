/**
 * 計算ロジック独立検証テスト
 * 実患者データ・実ストレージに一切触れず、BMR・TDEE・目標カロリー・PFC・16週減量ペースの純粋関数を検証
 */

import { calculateBmr, formatBmr } from '../src/utils/bmrCalculator';
import { calculateTdee } from '../src/utils/tdeeCalculator';
import { calculateTargetCalories } from '../src/utils/calorieTargetCalculator';
import { calculatePfcFromGrams } from '../src/utils/pfcCalculator';
import { calculateRequiredWeeklyWeightLoss } from '../src/utils/weightLossDurationCalculator';

interface CalcTestReport {
  name: string;
  passed: boolean;
  expected: any;
  actual: any;
  detail: string;
}

const reports: CalcTestReport[] = [];

// 1. 女性BMR (佐藤美咲様モデル: 158cm, 64.5kg, 36歳)
// 447.593 + (9.247 * 64.5) + (3.098 * 158) - (4.330 * 36) = 1377.6285 -> 1378
const femaleBmr = calculateBmr({
  height: 158,
  weight: 64.5,
  gender: 'female',
  age: 36,
});
reports.push({
  name: '女性BMR計算 (Harris-Benedict改訂版)',
  passed: femaleBmr === 1378,
  expected: 1378,
  actual: femaleBmr,
  detail: '158cm, 64.5kg, 36歳 女性 -> 1378 kcal/日',
});

// 2. 男性BMR (172cm, 75kg, 40歳)
// 88.362 + (13.397 * 75) + (4.799 * 172) - (5.677 * 40) = 88.362 + 1004.775 + 825.428 - 227.08 = 1691.485 -> 1691
const maleBmr = calculateBmr({
  height: 172,
  weight: 75,
  gender: 'male',
  age: 40,
});
reports.push({
  name: '男性BMR計算 (Harris-Benedict改訂版)',
  passed: maleBmr === 1691,
  expected: 1691,
  actual: maleBmr,
  detail: '172cm, 75kg, 40歳 男性 -> 1691 kcal/日',
});

// 3. 欠損値BMR (身長なし) -> null (未計算)
const missingBmr = calculateBmr({
  height: null,
  weight: 60,
  gender: 'female',
  age: 30,
});
reports.push({
  name: '欠損値BMR (身長欠損時はnull返却)',
  passed: missingBmr === null,
  expected: null,
  actual: missingBmr,
  detail: '欠損時に勝手な補完を行わず安全にnullを返却',
});

// 4. TDEE計算 (BMR 1378, 活動量 light: 1.375)
// 1378 * 1.375 = 1894.75 -> 1895
const tdee = calculateTdee(1378, 'light');
reports.push({
  name: 'TDEE計算 (BMR × 活動係数)',
  passed: tdee === 1895,
  expected: 1895,
  actual: tdee,
  detail: 'BMR 1378 × light(1.375) -> 1895 kcal/日',
});

// 5. 目標摂取カロリー (BMR 1378, TDEE 1895)
// max(1895 * 0.8 = 1516, 1378 * 1.2 = 1653.6) -> 1654
const targetCal = calculateTargetCalories(1378, 1895);
reports.push({
  name: '目標摂取カロリー計算 (安全下限 BMR×1.2 適用)',
  passed: targetCal === 1654,
  expected: 1654,
  actual: targetCal,
  detail: 'max(TDEE×0.80, BMR×1.20) -> 1654 kcal/日',
});

// 6. PFCバランス (P:90g=360kcal, F:40g=360kcal, C:150g=600kcal, 合計1320kcal)
const pfc = calculatePfcFromGrams(90, 40, 150);
const pfcPassed =
  pfc.status === 'calculable' &&
  pfc.totalPfcEnergy === 1320 &&
  pfc.protein?.percentage === 27 &&
  pfc.fat?.percentage === 27 &&
  pfc.carbs?.percentage === 45;
reports.push({
  name: 'PFCバランス計算 (P:4kcal/g, F:9kcal/g, C:4kcal/g)',
  passed: pfcPassed,
  expected: { totalEnergy: 1320, pPct: 27, fPct: 27, cPct: 45 },
  actual: {
    totalEnergy: pfc.totalPfcEnergy,
    pPct: pfc.protein?.percentage,
    fPct: pfc.fat?.percentage,
    cPct: pfc.carbs?.percentage,
  },
  detail: 'P:90g, F:40g, C:150g -> 1320 kcal (P:27%, F:27%, C:45%)',
});

// 7. 16週間必要減量ペース計算 (64.5kg -> 54.0kg, 16週)
// 10.5kg減量 / 16週 = 0.65625 -> 約0.66 kg/週
const requiredLoss = calculateRequiredWeeklyWeightLoss(64.5, 54.0);
const pacePassed =
  requiredLoss.status === 'calculable' &&
  requiredLoss.weightToLoseKg === 10.5 &&
  Math.abs((requiredLoss.requiredWeeklyKg || 0) - 0.66) < 0.02;
reports.push({
  name: '16週間必要減量ペース逆算 ((開始時体重 - 目標体重) / 16週)',
  passed: pacePassed,
  expected: 0.66,
  actual: requiredLoss.requiredWeeklyKg,
  detail: '10.5kg / 16週 -> 0.66 kg/週 (安全標準減量ペース)',
});

console.log('====================================================');
console.log('サクラ整骨院 計算ロジック独立検証テスト結果');
console.log('====================================================');
let allPassed = true;
for (const r of reports) {
  const mark = r.passed ? '✅ [PASS]' : '❌ [FAIL]';
  console.log(`${mark} ${r.name}`);
  console.log(`     詳細: ${r.detail}`);
  if (!r.passed) {
    allPassed = false;
    console.log(`     Expected: ${JSON.stringify(r.expected)}, Got: ${JSON.stringify(r.actual)}`);
  }
}
console.log('====================================================');
console.log(`計算ロジック検証: ${reports.filter((r) => r.passed).length} / ${reports.length} 件 合格`);

if (!allPassed) {
  process.exit(1);
}
