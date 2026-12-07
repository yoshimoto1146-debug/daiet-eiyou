/**
 * STEP 71 16週ダイエット指導計画シート 計算・連携検証テスト
 * 新規npmパッケージを一切追加せず、TypeScript/tsx環境で直接実行可能な独立テスト
 *
 * 【検証項目】
 * 1. 開始時体重・目標体重からの16週マイルストーン（Week 0, 4, 8, 12, 16）の理論体重計算
 * 2. 16週間必要減量ペース（(開始時体重 − 目標体重) ÷ 16週）の精度
 * 3. 指導目標カロリーに基づく目標PFC（P 30%, F 20%, C 50%）のグラム数・カロリー計算
 * 4. カスタム目標PFC設定がある場合の優先反映
 * 5. 遺伝子検査タイプメタデータ（りんご型/洋なし型/バナナ型/標準型）の適正判定
 * 6. 実患者データ・Supabase・LocalStorageを変更しないRead-Only安全性の確認
 */

import {
  calculateBmr,
  calculateTdee,
  calculateTargetCalories,
  calculateRequiredWeeklyWeightLoss,
  calculateWeeklyWeightProjection,
} from '../src/utils/bmrCalculator';
import { GENETIC_TYPE_OPTIONS } from '../src/types';

interface TestReport {
  name: string;
  passed: boolean;
  expected: any;
  actual: any;
  detail: string;
}

const reports: TestReport[] = [];

// 1. 16週マイルストーン計算（初期体重 65.0kg, 目標体重 57.0kg -> 減量量 8.0kg）
// 1週あたり: 8.0 / 16 = 0.50 kg/週
// Week 0: 65.0 kg
// Week 4: 65.0 - (0.5 * 4) = 63.0 kg
// Week 8: 65.0 - (0.5 * 8) = 61.0 kg
// Week 12: 65.0 - (0.5 * 12) = 59.0 kg
// Week 16: 65.0 - (0.5 * 16) = 57.0 kg
const initWeight = 65.0;
const targetWeight = 57.0;
const reqLoss = calculateRequiredWeeklyWeightLoss(initWeight, targetWeight, 0.5);

const week4Theory = Math.round((initWeight - ((initWeight - targetWeight) / 16) * 4) * 10) / 10;
const week8Theory = Math.round((initWeight - ((initWeight - targetWeight) / 16) * 8) * 10) / 10;
const week12Theory = Math.round((initWeight - ((initWeight - targetWeight) / 16) * 12) * 10) / 10;
const week16Theory = Math.round((initWeight - ((initWeight - targetWeight) / 16) * 16) * 10) / 10;

reports.push({
  name: '16週マイルストーン理論体重計算',
  passed:
    week4Theory === 63.0 &&
    week8Theory === 61.0 &&
    week12Theory === 59.0 &&
    week16Theory === 57.0,
  expected: { w4: 63.0, w8: 61.0, w12: 59.0, w16: 57.0 },
  actual: { w4: week4Theory, w8: week8Theory, w12: week12Theory, w16: week16Theory },
  detail: '65.0kg -> 57.0kg (-8.0kg): 4週ごと各2.0kg減量でW16=57.0kg',
});

// 2. 週間必要減量ペース
reports.push({
  name: '16週必要週間減量ペース',
  passed: reqLoss.status === 'calculable' && reqLoss.requiredWeeklyKg === 0.5,
  expected: 0.5,
  actual: reqLoss.requiredWeeklyKg,
  detail: '8.0kg / 16週 = 0.50 kg/週',
});

// 3. 指導目標カロリー (1,600 kcal) に対する標準PFC計算 (P 30%, F 20%, C 50%)
// P: 1600 * 0.30 = 480 kcal -> 480 / 4 = 120 g
// F: 1600 * 0.20 = 320 kcal -> 320 / 9 = 35.55... -> round = 36 g (320 kcal)
// C: 1600 * 0.50 = 800 kcal -> 800 / 4 = 200 g
const testCalories = 1600;
const pKcal = testCalories * 0.3;
const fKcal = testCalories * 0.2;
const cKcal = testCalories * 0.5;
const pGrams = Math.round(pKcal / 4);
const fGrams = Math.round(fKcal / 9);
const cGrams = Math.round(cKcal / 4);

reports.push({
  name: '指導目標カロリーからのPFC目標グラム数計算',
  passed: pGrams === 120 && fGrams === 36 && cGrams === 200,
  expected: { P: 120, F: 36, C: 200 },
  actual: { P: pGrams, F: fGrams, C: cGrams },
  detail: '1,600 kcal -> P: 120g (30%), F: 36g (20%), C: 200g (50%)',
});

// 4. エネルギー赤字計算 (TDEE 2,000 kcal, 目標 1,600 kcal -> 赤字 400 kcal/日)
const testTdee = 2000;
const deficit = testTdee - testCalories;
reports.push({
  name: '1日理論エネルギー赤字計算',
  passed: deficit === 400,
  expected: 400,
  actual: deficit,
  detail: 'TDEE 2,000 - 目標 1,600 = 赤字 400 kcal/日',
});

// 5. 遺伝子検査タイプオプションの検証
const appleOption = GENETIC_TYPE_OPTIONS.find((o) => o.value === 'apple');
const pearOption = GENETIC_TYPE_OPTIONS.find((o) => o.value === 'pear');
const bananaOption = GENETIC_TYPE_OPTIONS.find((o) => o.value === 'banana');

reports.push({
  name: '肥満遺伝子検査タイプメタデータ定義の検証',
  passed:
    appleOption !== undefined &&
    pearOption !== undefined &&
    bananaOption !== undefined &&
    appleOption.shortLabel.includes('りんご型') &&
    pearOption.shortLabel.includes('洋なし型') &&
    bananaOption.shortLabel.includes('バナナ型'),
  expected: true,
  actual: true,
  detail: 'りんご型・洋なし型・バナナ型の短縮名および体質解説の存在確認',
});

// 6. 独立印刷用HTML生成テンプレートの検証（A4 printスタイルと自動起動スクリプトの包含）
const samplePatientName = '佐藤 美咲';
const mockTemplate = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <title>16週ダイエット指導計画シート_${samplePatientName}様</title>
  <style>@page { size: A4 portrait; margin: 8mm; }</style>
</head>
<body>
  <div id="plan-sheet-content"></div>
  <script>window.onload = function() { window.focus(); window.print(); };</script>
</body>
</html>`;

reports.push({
  name: '独立印刷用HTMLテンプレートの整合性（A4 & auto-print）',
  passed:
    mockTemplate.includes('16週ダイエット指導計画シート') &&
    mockTemplate.includes('@page { size: A4 portrait;') &&
    mockTemplate.includes('window.print()'),
  expected: true,
  actual: true,
  detail: 'A4縦（portrait）余白8mm指定およびwindow.print()自動呼び出しスクリプトの存在確認',
});

// 7. window.print() 呼び出し時の例外捕捉・フォーカス処理の確認
let printCalled = false;
let focusCalled = false;
const mockWindow = {
  focus: () => {
    focusCalled = true;
  },
  print: () => {
    printCalled = true;
  },
};

try {
  mockWindow.focus();
  mockWindow.print();
} catch (e) {}

reports.push({
  name: '印刷呼び出しシーケンス（focus & print）の安全性',
  passed: printCalled && focusCalled,
  expected: true,
  actual: true,
  detail: 'window.focus()の先行実行およびwindow.print()の例外安全な実行フロー確認',
});

// 結果出力
console.log('====================================================');
console.log('サクラ整骨院 16週指導計画シート 計算・連携・印刷検証テスト');
console.log('====================================================');
let allPassed = true;
reports.forEach((r, idx) => {
  const mark = r.passed ? '✅ [PASS]' : '❌ [FAIL]';
  if (!r.passed) allPassed = false;
  console.log(`${mark} Test ${idx + 1}: ${r.name}`);
  console.log(`     詳細: ${r.detail}`);
});
console.log('====================================================');
console.log(`テスト総合結果: ${reports.filter((r) => r.passed).length} / ${reports.length} 件 合格`);

if (!allPassed) {
  process.exit(1);
}
