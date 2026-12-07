/**
 * STEP ② 目標摂取カロリー・PFC計算ルールの統一 検証テスト
 *
 * 9項目の必須検証項目:
 * 1. ハリス・ベネディクト方式の計算結果が変更前と一致する。
 * 2. 活動係数と安全条件が維持されている。
 * 3. PFCが30％・20％・50％で計算される。
 * 4. 自動計算モードで目標カロリーを変更するとPFCも更新される。
 * 5. 個別設定したPFCが勝手に上書きされない。
 * 6. InBodyの基礎代謝量がない場合も正常に動作する。
 * 7. スタッフ確定済みの目標摂取カロリーが自動計算で上書きされない。
 * 8. 既存患者データを変更していない。
 * 9. 食事記録画面と患者詳細画面の表示が一致する。
 */

import {
  calculateBmr,
  calculateTdee,
  calculateTargetCalories,
  calculateTargetPfc,
  compareInBodyWithEstimatedBmr,
} from '../src/utils/bmrCalculator';
import { calculateDailyNutritionComparison } from '../src/utils/dailyNutritionComparisonCalculator';
import { dataService } from '../src/services/dataService';
import type { Patient, InBodyRecord, MealRecord } from '../src/types';

interface TestResult {
  no: number;
  title: string;
  passed: boolean;
  expected: any;
  actual: any;
  notes: string;
}

const results: TestResult[] = [];

// =========================================================================
// テスト 1: ハリス・ベネディクト方式の計算結果が変更前と一致する
// =========================================================================
const femaleBmr = calculateBmr({
  height: 158,
  weight: 64.5,
  gender: 'female',
  age: 36,
});
const maleBmr = calculateBmr({
  height: 172,
  weight: 75,
  gender: 'male',
  age: 40,
});
const test1Passed = femaleBmr === 1378 && maleBmr === 1691;
results.push({
  no: 1,
  title: 'ハリス・ベネディクト方式の計算結果が変更前と完全一致する',
  passed: test1Passed,
  expected: { female: 1378, male: 1691 },
  actual: { female: femaleBmr, male: maleBmr },
  notes: '女性(158cm, 64.5kg, 36歳)=1378kcal, 男性(172cm, 75kg, 40歳)=1691kcal',
});

// =========================================================================
// テスト 2: 活動係数と安全条件が維持されている
// =========================================================================
// BMR 1378, 活動量 light (1.375) -> TDEE 1895
const tdeeLight = calculateTdee(1378, 'light');
// 目標カロリー: max(TDEE×0.80 = 1516, BMR×1.20 = 1653.6 -> 1654)
const targetCal = calculateTargetCalories(1378, tdeeLight);
// 極端に低いTDEE（BMR以下）の場合でもBMRを下回らない安全条件の検証
const lowTargetCal = calculateTargetCalories(1378, 1400); // 1400 * 0.8 = 1120, BMR * 1.2 = 1654 -> 1654
const test2Passed = tdeeLight === 1895 && targetCal === 1654 && (lowTargetCal ?? 0) >= 1378;
results.push({
  no: 2,
  title: '活動係数と安全条件（BMR×1.20下限、BMR未満禁止）が維持されている',
  passed: test2Passed,
  expected: { tdee: 1895, targetCal: 1654, safeMinAtLeastBmr: true },
  actual: { tdee: tdeeLight, targetCal, safeMinAtLeastBmr: (lowTargetCal ?? 0) >= 1378 },
  notes: 'TDEE=1895, 目標=1654 (BMR 1378 × 1.20 の安全下限が正常適用)',
});

// =========================================================================
// テスト 3: PFCが30％・20％・50％で計算される
// =========================================================================
// 1600 kcal の場合:
// P: 1600 × 0.30 ÷ 4 = 120.0g (480 kcal = 30%)
// F: 1600 × 0.20 ÷ 9 = 35.6g (320.4 kcal = 20%)
// C: 1600 × 0.50 ÷ 4 = 200.0g (800 kcal = 50%)
const pfc1600 = calculateTargetPfc(1600);
const test3Passed =
  pfc1600 !== null &&
  pfc1600.protein === 120 &&
  pfc1600.fat === 35.6 &&
  pfc1600.carbs === 200 &&
  pfc1600.pRatio === 30 &&
  pfc1600.fRatio === 20 &&
  pfc1600.cRatio === 50;
results.push({
  no: 3,
  title: 'PFCが基本比率 P:30%・F:20%・C:50% で計算される',
  passed: test3Passed,
  expected: { p: 120, f: 35.6, c: 200, pPct: 30, fPct: 20, cPct: 50 },
  actual: pfc1600 ? {
    p: pfc1600.protein,
    f: pfc1600.fat,
    c: pfc1600.carbs,
    pPct: pfc1600.pRatio,
    fPct: pfc1600.fRatio,
    cPct: pfc1600.cRatio,
  } : null,
  notes: '1600kcal -> P:120.0g (30%), F:35.6g (20%), C:200.0g (50%)',
});

// =========================================================================
// テスト 4: 自動計算モードで目標カロリーを変更するとPFCも更新される
// =========================================================================
const pfc1500 = calculateTargetPfc(1500, { isCustom: false });
const pfc1800 = calculateTargetPfc(1800, { isCustom: false });
const test4Passed =
  pfc1500 !== null &&
  pfc1800 !== null &&
  pfc1500.protein === 112.5 &&
  pfc1500.fat === 33.3 &&
  pfc1500.carbs === 187.5 &&
  pfc1800.protein === 135 &&
  pfc1800.fat === 40 &&
  pfc1800.carbs === 225 &&
  pfc1500.mode === 'auto' &&
  pfc1800.mode === 'auto';
results.push({
  no: 4,
  title: '自動計算モードで目標カロリーの変更にPFCが追従・更新される',
  passed: test4Passed,
  expected: {
    cal1500: { p: 112.5, f: 33.3, c: 187.5, mode: 'auto' },
    cal1800: { p: 135.0, f: 40.0, c: 225.0, mode: 'auto' },
  },
  actual: {
    cal1500: pfc1500 ? { p: pfc1500.protein, f: pfc1500.fat, c: pfc1500.carbs, mode: pfc1500.mode } : null,
    cal1800: pfc1800 ? { p: pfc1800.protein, f: pfc1800.fat, c: pfc1800.carbs, mode: pfc1800.mode } : null,
  },
  notes: '目標カロリー1500kcal -> 1800kcal 変更時にPFC全項目が自動再計算される',
});

// =========================================================================
// テスト 5: 個別設定したPFCが勝手に上書きされない
// =========================================================================
const customPfcSetting = {
  protein: 95.0,
  fat: 42.0,
  carbs: 160.0,
  isCustom: true,
};
const pfcWithCustom = calculateTargetPfc(1700, customPfcSetting);
const test5Passed =
  pfcWithCustom !== null &&
  pfcWithCustom.protein === 95.0 &&
  pfcWithCustom.fat === 42.0 &&
  pfcWithCustom.carbs === 160.0 &&
  pfcWithCustom.isCustom === true &&
  pfcWithCustom.mode === 'custom';
results.push({
  no: 5,
  title: '個別設定したPFCが目標カロリー変更で勝手に上書きされない',
  passed: test5Passed,
  expected: { protein: 95.0, fat: 42.0, carbs: 160.0, isCustom: true, mode: 'custom' },
  actual: pfcWithCustom ? {
    protein: pfcWithCustom.protein,
    fat: pfcWithCustom.fat,
    carbs: pfcWithCustom.carbs,
    isCustom: pfcWithCustom.isCustom,
    mode: pfcWithCustom.mode,
  } : null,
  notes: 'isCustom=true の個別設定値がそのまま維持される',
});

// =========================================================================
// テスト 6: InBodyの基礎代謝量がない場合も正常に動作する
// =========================================================================
// ① 空配列
const compEmpty = compareInBodyWithEstimatedBmr([], 1378);
// ② 不正値（null, 0, 負数）
const invalidInBody: InBodyRecord[] = [
  {
    id: 'inb-test-inv',
    patientId: 'patient-test',
    measuredAt: '2026-10-01 10:00',
    recordType: 'measured',
    weight: 60,
    bmr: 0, // 無効値
    editHistory: [],
  },
];
const compInvalid = compareInBodyWithEstimatedBmr(invalidInBody, 1378);
// ③ 正常値（差が有意: 1490 vs 1378 -> +112kcal）
const validInBody: InBodyRecord[] = [
  {
    id: 'inb-test-val',
    patientId: 'patient-test',
    measuredAt: '2026-10-15 10:00',
    recordType: 'measured',
    weight: 62,
    bmr: 1490,
    editHistory: [],
  },
];
const compValid = compareInBodyWithEstimatedBmr(validInBody, 1378);

const test6Passed =
  compEmpty.hasInBodyBmr === false &&
  compEmpty.inBodyBmr === null &&
  compEmpty.diffBmr === null &&
  compInvalid.hasInBodyBmr === false &&
  compValid.hasInBodyBmr === true &&
  compValid.inBodyBmr === 1490 &&
  compValid.diffBmr === 112 &&
  compValid.hasSignificantDifference === true;
results.push({
  no: 6,
  title: 'InBodyの基礎代謝量がない・不正値の場合も安全に動作し、実測値のみ比較される',
  passed: test6Passed,
  expected: {
    emptyHasBmr: false,
    invalidHasBmr: false,
    validDiffBmr: 112,
    validSignificant: true,
  },
  actual: {
    emptyHasBmr: compEmpty.hasInBodyBmr,
    invalidHasBmr: compInvalid.hasInBodyBmr,
    validDiffBmr: compValid.diffBmr,
    validSignificant: compValid.hasSignificantDifference,
  },
  notes: 'InBody記録なし・不正値でも例外発生せず安全動作。実測値との差（+112kcal）を有意差として判定',
});

// =========================================================================
// テスト 7: スタッフ確定済みの目標摂取カロリーが自動計算で上書きされない
// =========================================================================
const mockPatientWithConfirmedTarget: Patient = {
  id: 'patient-test-confirmed',
  name: '確定テスト患者',
  nameKana: 'カクテイテスト',
  gender: 'female',
  birthDate: '1990-01-01',
  programStartDate: '2026-09-01',
  programEndDate: '2026-12-31',
  currentWeek: 4,
  assignedStaffId: 'staff-01',
  assignedStaffName: '担当スタッフ',
  status: 'active',
  profile: {
    height: 158,
    initialWeight: 64.5,
    activityLevel: 'light',
  },
  goal: {
    id: 'goal-confirmed',
    patientId: 'patient-test-confirmed',
    targetDailyCalories: 1750, // スタッフが確定した個別カロリー
    targetPfc: {
      protein: 100,
      fat: 45,
      carbs: 180,
      isCustom: true,
    },
    mainMotivation: 'テスト',
    confirmedByStaffId: 'staff-01',
    confirmedAt: '2026-09-01',
    calorieConfirmation: {
      isConfirmed: true,
      confirmedCalories: 1750,
      reasonCategory: 'lactation_postpartum',
      reasonDetail: '授乳期付加量(+350kcal)設定',
      confirmedByStaffId: 'staff-01',
      confirmedByStaffName: '院長 桜井',
      confirmedAt: '2026-09-01T10:00:00Z',
    },
  },
};

// 健常成人向け動的計算値（1654kcal）が渡されても、確定値1750kcalが優先されることを確認
const dailyCompResult = calculateDailyNutritionComparison(
  mockPatientWithConfirmedTarget,
  1654, // 動的計算値
  [],
  '2026-10-25'
);

const test7Passed =
  dailyCompResult.calorie.targetValue === 1750 &&
  dailyCompResult.calorie.formattedTarget === '1,750 kcal';
results.push({
  no: 7,
  title: 'スタッフ確定済みの目標摂取カロリーが動的自動計算値で上書きされない',
  passed: test7Passed,
  expected: { targetValue: 1750, formatted: '1,750 kcal' },
  actual: {
    targetValue: dailyCompResult.calorie.targetValue,
    formatted: dailyCompResult.calorie.formattedTarget,
  },
  notes: '動的計算値1654kcalが存在しても、スタッフ確定値1750kcalが最優先で採用される',
});

// =========================================================================
// テスト 8: 既存患者データを変更していない
// =========================================================================
async function runAsyncTests() {
  const patients = await dataService.getPatients();
  const patient001 = patients.find((p) => p.id === 'patient-001');

  const test8Passed =
    patient001 !== undefined &&
    patient001.name === '佐藤 美咲' &&
    patient001.goal?.targetDailyCalories === 1550 &&
    patient001.goal?.targetPfc?.protein === 75 &&
    patient001.goal?.targetPfc?.fat === 40 &&
    patient001.goal?.targetPfc?.carbs === 220;

  results.push({
    no: 8,
    title: '既存患者データ（patient-001 佐藤 美咲）の目標値・プロフィールが変更されていない',
    passed: test8Passed,
    expected: {
      id: 'patient-001',
      name: '佐藤 美咲',
      targetCalories: 1550,
      targetPfc: { protein: 75, fat: 40, carbs: 220 },
    },
    actual: patient001 ? {
      id: patient001.id,
      name: patient001.name,
      targetCalories: patient001.goal?.targetDailyCalories,
      targetPfc: patient001.goal?.targetPfc,
    } : null,
    notes: 'patient-001 のデータは読み取りのみで、変更・更新・削除されていないことを確認',
  });

  // =========================================================================
  // テスト 9: 食事記録画面と患者詳細画面の表示が一致する
  // =========================================================================
  // 1550kcal の自動計算PFC: P=116.3g, F=34.4g, C=193.8g
  const unifiedPfcAuto = calculateTargetPfc(1550);
  const patientAutoMock: Patient = {
    ...mockPatientWithConfirmedTarget,
    goal: {
      ...mockPatientWithConfirmedTarget.goal!,
      targetDailyCalories: 1550,
      targetPfc: {
        protein: 0,
        fat: 0,
        carbs: 0,
        isCustom: false, // 自動計算モード
      },
      calorieConfirmation: null,
    },
  };

  const compForScreen = calculateDailyNutritionComparison(patientAutoMock, 1550, [], '2026-10-25');

  const test9Passed =
    unifiedPfcAuto !== null &&
    compForScreen.protein.targetValue === unifiedPfcAuto.protein &&
    compForScreen.fat.targetValue === unifiedPfcAuto.fat &&
    compForScreen.carbs.targetValue === unifiedPfcAuto.carbs &&
    compForScreen.pfcMode === 'auto';

  results.push({
    no: 9,
    title: '食事記録画面と患者詳細画面のPFC計算・表示結果が完全一致する',
    passed: test9Passed,
    expected: {
      p: unifiedPfcAuto?.protein,
      f: unifiedPfcAuto?.fat,
      c: unifiedPfcAuto?.carbs,
      mode: 'auto',
    },
    actual: {
      p: compForScreen.protein.targetValue,
      f: compForScreen.fat.targetValue,
      c: compForScreen.carbs.targetValue,
      mode: compForScreen.pfcMode,
    },
    notes: '統一された calculateTargetPfc を使用するため、全画面で目標数値の乖離が発生しない',
  });

  // 結果出力
  console.log('=========================================================================');
  console.log('サクラ整骨院 STEP ② 目標摂取カロリー・PFC計算統一 検証テスト結果');
  console.log('=========================================================================');
  let allPassed = true;
  for (const r of results) {
    const mark = r.passed ? '✅ [PASS]' : '❌ [FAIL]';
    console.log(`${mark} テスト${r.no}: ${r.title}`);
    console.log(`     備考: ${r.notes}`);
    if (!r.passed) {
      allPassed = false;
      console.log(`     期待値: ${JSON.stringify(r.expected)}`);
      console.log(`     実際値: ${JSON.stringify(r.actual)}`);
    }
  }
  console.log('=========================================================================');
  const passedCount = results.filter((r) => r.passed).length;
  console.log(`結果サマリー: ${passedCount} / ${results.length} 件 合格`);
  console.log('=========================================================================');

  if (!allPassed) {
    process.exit(1);
  }
}

runAsyncTests().catch((err) => {
  console.error('テスト実行時エラー:', err);
  process.exit(1);
});
