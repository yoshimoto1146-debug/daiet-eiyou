import assert from 'assert';
import { isUUID, dataService } from '../src/services/dataService';

console.log('====================================================');
console.log('サクラ整骨院 STEP 5: 既存患者データ保護の安全ガード検証');
console.log('====================================================');

let passedTests = 0;
let totalTests = 0;

async function runTestAsync(name: string, fn: () => Promise<void>) {
  totalTests++;
  try {
    await fn();
    console.log(`✅ [PASS] Test ${totalTests}: ${name}`);
    passedTests++;
  } catch (err: any) {
    console.error(`❌ [FAIL] Test ${totalTests}: ${name}`);
    console.error('    エラー:', err.message);
  }
}

async function main() {
  // Test 1: isUUID format validation
  await runTestAsync('isUUID: 既存患者IDとUUID形式を正確に識別できること', async () => {
    // 既存の非UUID ID
    assert.strictEqual(isUUID('patient-001'), false, 'patient-001 must NOT be UUID');
    assert.strictEqual(isUUID('patient-test-001'), false, 'patient-test-001 must NOT be UUID');
    assert.strictEqual(isUUID('meal-001'), false, 'meal-001 must NOT be UUID');
    assert.strictEqual(isUUID('inbody-001'), false, 'inbody-001 must NOT be UUID');
    assert.strictEqual(isUUID(''), false, 'empty string must NOT be UUID');
    assert.strictEqual(isUUID(null), false, 'null must NOT be UUID');
    assert.strictEqual(isUUID(undefined), false, 'undefined must NOT be UUID');
    assert.strictEqual(isUUID('12345'), false, 'numeric string must NOT be UUID');

    // 正しいUUID形式
    assert.strictEqual(isUUID('123e4567-e89b-12d3-a456-426614174000'), true, 'standard UUID must be true');
    assert.strictEqual(isUUID('3b94a8ee-f9d2-43bb-a808-f1c50b1d3d66'), true, 'standard UUID lowercase must be true');
    assert.strictEqual(isUUID('3B94A8EE-F9D2-43BB-A808-F1C50B1D3D66'), true, 'standard UUID uppercase must be true');
    assert.strictEqual(isUUID('  3b94a8ee-f9d2-43bb-a808-f1c50b1d3d66  '), true, 'trimmed UUID must be true');
  });

  // Test 2: Protected patient 佐藤 美咲 data is intact
  await runTestAsync('佐藤 美咲 (patient-001) のカルテ・目標・InBodyが正常に取得できること', async () => {
    const patient = await dataService.getPatientById('patient-001');
    assert.ok(patient, 'patient-001 must exist');
    assert.strictEqual(patient?.name, '佐藤 美咲', 'Patient name must be 佐藤 美咲');
    assert.strictEqual(patient?.goal?.targetDailyCalories, 1550, 'Target daily calories must be 1550 kcal');
    assert.strictEqual(patient?.goal?.targetWeight, 54.0, 'Target weight must be 54.0 kg');

    const meals = await dataService.getMealRecords('patient-001');
    assert.ok(Array.isArray(meals), 'meals must be an array');
    assert.ok(meals.length > 0, 'patient-001 must have meal records');

    const inBody = await dataService.getInBodyRecords('patient-001');
    assert.ok(Array.isArray(inBody), 'inBody must be an array');
    assert.ok(inBody.length > 0, 'patient-001 must have inbody records');
  });

  // Test 3: checkPatientExistsInSupabase returns false for non-UUID
  await runTestAsync('checkPatientExistsInSupabase: 非UUID IDに対してfalseを即時返却すること', async () => {
    const result1 = await dataService.checkPatientExistsInSupabase('patient-001');
    assert.strictEqual(result1, false, 'patient-001 must return false');
    const result2 = await dataService.checkPatientExistsInSupabase('patient-test-001');
    assert.strictEqual(result2, false, 'patient-test-001 must return false');
    const result3 = await dataService.checkPatientExistsInSupabase('invalid-id');
    assert.strictEqual(result3, false, 'invalid-id must return false');
  });

  // Test 4: Meal record operations on non-UUID patient safely use local storage
  await runTestAsync('非UUID患者 (patient-001) への食事記録追加・削除が安全にローカル処理されること', async () => {
    const testMeal = await dataService.addMealRecord({
      patientId: 'patient-001',
      mealDate: '2026-10-24',
      mealType: 'snack',
      mealName: '【テスト保護検証】プロテインバー',
      calories: 180,
      protein: 15,
      fat: 5,
      carbs: 18,
      status: 'confirmed',
    });

    assert.ok(testMeal.id, 'Created meal must have an ID');
    assert.ok(testMeal.id.startsWith('meal-'), 'Created local meal ID must start with meal-');

    // 確認
    const meals = await dataService.getMealRecords('patient-001');
    const found = meals.find((m) => m.id === testMeal.id);
    assert.ok(found, 'Added meal must exist in patient-001 meals');

    // クリーンアップ
    await dataService.deleteMealRecord(testMeal.id);
    const afterDelete = await dataService.getMealRecords('patient-001');
    assert.ok(!afterDelete.some((m) => m.id === testMeal.id), 'Meal must be deleted');
  });

  // Test 5: InBody record operations on non-UUID patient safely use local storage
  await runTestAsync('非UUID患者 (patient-001) へのInBody記録追加・削除が安全にローカル処理されること', async () => {
    const testInBody = await dataService.addInBodyRecord({
      patientId: 'patient-001',
      measuredAt: '2026-10-24 15:00',
      recordType: 'measured',
      weight: 62.5,
      bodyFatPercentage: 29.5,
      skeletalMuscleMass: 21.5,
      bmr: 1220,
    });

    assert.ok(testInBody.id, 'Created inbody must have an ID');
    assert.ok(testInBody.id.startsWith('inbody-'), 'Created local inbody ID must start with inbody-');

    // 確認
    const records = await dataService.getInBodyRecords('patient-001');
    const found = records.find((r) => r.id === testInBody.id);
    assert.ok(found, 'Added inbody record must exist in patient-001');

    // クリーンアップ
    await dataService.deleteInBodyRecord(testInBody.id);
    const afterDelete = await dataService.getInBodyRecords('patient-001');
    assert.ok(!afterDelete.some((r) => r.id === testInBody.id), 'InBody record must be deleted');
  });

  // Test 6: Consultation operations on non-UUID patient safely use local storage
  await runTestAsync('非UUID患者 (patient-001) への相談チャット送受信が安全にローカル処理されること', async () => {
    const consultation = await dataService.sendConsultation({
      patientId: 'patient-001',
      sender: 'staff',
      senderName: 'サクラ整骨院スタッフ',
      message: '【テスト保護検証】保護ガード確認メッセージ',
      category: 'meal',
    });

    assert.ok(consultation.id, 'Consultation must have an ID');
    const list = await dataService.getConsultations('patient-001');
    const found = list.find((c) => c.id === consultation.id);
    assert.ok(found, 'Consultation must exist in local list');
  });

  // Test 7: Patient body metrics & calorie targets protect non-UUID from Supabase writes
  await runTestAsync('非UUID患者 (patient-001) の個別目標確定・解除が安全にローカル保護されること', async () => {
    const confirmResult = await dataService.confirmIndividualCalorieTarget({
      patientId: 'patient-001',
      targetCalories: 1550,
      reasonCategory: 'individual_plan',
      reasonDetail: 'ステップ5安全ガード動作検証',
      staffName: 'テスト担当者',
    });

    assert.strictEqual(confirmResult.success, true, 'Confirming calorie target must succeed locally');
    const patientAfter = await dataService.getPatientById('patient-001');
    assert.strictEqual(patientAfter?.goal?.targetDailyCalories, 1550, 'Target daily calories must remain 1550');
  });

  console.log('====================================================');
  console.log(`テスト結果: 全 ${totalTests} 件中 ${passedTests} 件合格`);
  console.log('====================================================');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal error running tests:', err);
  process.exit(1);
});
