import {
  Patient,
  PatientProfile,
  MealRecord,
  InBodyRecord,
  BodyMeasurement,
  Goal,
  WeeklyGoal,
  Consultation,
  AIAnalysis,
  MealAnalysisResult,
  WeeklyMealAiAdviceResult,
  DailyMealAiAdviceResult,
  InBodySheetAnalysisResult,
  AuditLog,
  CalorieConfirmationMeta,
  CALORIE_CONFIRMATION_REASONS,
  GeneticTestMeta,
  GuidanceRecordItem,
  NextGuidancePolicyMeta,
} from '../types';
import { supabase, isSupabaseConfigured, getSupabaseClient, getSupabaseEnv } from '../lib/supabase';
import { authService } from './authService';
import { backupService, DietAppBackupData } from './backupService';

/**
 * サクラ整骨院 4ヶ月ダイエット指導 データサービス層 (Supabase & 永続化対応)
 *
 * 【設計方針】
 * 1. UIからSupabaseを直接触らず、本サービス層経由で全非同期処理を実行。
 * 2. Supabase接続時はPostgreSQLテーブル（patients, inbody_records, meal_records, audit_logs 等）と同期。
 * 3. 接続未完了時やオフライン時でもLocalStorage経由で安全に自動永続化し、リロードしてもデータが消えない設計。
 */

/**
 * patient_profiles.notes に埋め込まれる現在値メタデータ定義
 * （DBスキーマ・カラム変更を行わず、既存のTEXTカラムを活用して明示的NULL・数値・スタッフ確定目標・遺伝子検査情報を安全に永続化）
 */
export interface PatientProfileMetricsMeta {
  currentWeight?: number | null;
  bodyFatPercentage?: number | null;
  targetWeight?: number | null;
  targetBodyFat?: number | null;
  registeredAge?: number | null; // 年齢（生年月日未登録時用）
  calorieConfirmation?: CalorieConfirmationMeta | null; // スタッフ確定の個別目標カロリーメタ情報
  geneticTest?: GeneticTestMeta | null; // スタッフ登録の肥満遺伝子検査結果
  guidanceRecords?: GuidanceRecordItem[]; // スタッフの指導記録履歴
  nextGuidancePolicy?: NextGuidancePolicyMeta | null; // 次回の指導方針
}

/**
 * 文字列が有効なUUID形式 (8-4-4-4-12 のハイフン付き16進数形式) であるかを判定
 * 既存のローカル患者ID（例: patient-001, patient-test-001）をPostgreSQLのUUID型クエリから保護し、
 * 不要な通信エラーやキャッシュ上書きを防ぐための安全ガード関数
 */
export function isUUID(id: string | null | undefined): boolean {
  if (!id || typeof id !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id.trim());
}

const METRICS_TAG_PREFIX = '<!--__PATIENT_METRICS__:';
const METRICS_TAG_SUFFIX = '-->';
const METRICS_REGEX = /<!--__PATIENT_METRICS__:([\s\S]*?)-->/;

export function extractMetricsFromNotes(rawNotes: string | null | undefined): {
  cleanNotes: string;
  meta: PatientProfileMetricsMeta;
} {
  if (!rawNotes) {
    return { cleanNotes: '', meta: {} };
  }
  const match = rawNotes.match(METRICS_REGEX);
  if (!match) {
    return { cleanNotes: rawNotes, meta: {} };
  }
  let meta: PatientProfileMetricsMeta = {};
  try {
    meta = JSON.parse(match[1]);
  } catch (e) {
    console.warn('[extractMetricsFromNotes] Failed to parse metrics JSON:', e);
  }
  const cleanNotes = rawNotes.replace(METRICS_REGEX, '').trim();
  return { cleanNotes, meta };
}

export function embedMetricsInNotes(
  existingNotes: string | null | undefined,
  metaUpdates: {
    currentWeight?: number | null;
    bodyFatPercentage?: number | null;
    targetWeight?: number | null;
    targetBodyFat?: number | null;
    registeredAge?: number | null;
    calorieConfirmation?: CalorieConfirmationMeta | null;
    geneticTest?: GeneticTestMeta | null;
    guidanceRecords?: GuidanceRecordItem[];
    nextGuidancePolicy?: NextGuidancePolicyMeta | null;
  },
  fallbackMeta?: PatientProfileMetricsMeta
): string {
  const { cleanNotes, meta: existingMeta } = extractMetricsFromNotes(existingNotes);
  const newMeta: PatientProfileMetricsMeta = {
    ...(fallbackMeta || {}),
    ...existingMeta,
  };
  if (metaUpdates.currentWeight !== undefined) {
    newMeta.currentWeight = metaUpdates.currentWeight;
  }
  if (metaUpdates.bodyFatPercentage !== undefined) {
    newMeta.bodyFatPercentage = metaUpdates.bodyFatPercentage;
  }
  if (metaUpdates.targetWeight !== undefined) {
    newMeta.targetWeight = metaUpdates.targetWeight;
  }
  if (metaUpdates.targetBodyFat !== undefined) {
    newMeta.targetBodyFat = metaUpdates.targetBodyFat;
  }
  if (metaUpdates.registeredAge !== undefined) {
    newMeta.registeredAge = metaUpdates.registeredAge;
  }
  if (metaUpdates.calorieConfirmation !== undefined) {
    newMeta.calorieConfirmation = metaUpdates.calorieConfirmation;
  }
  if (metaUpdates.geneticTest !== undefined) {
    newMeta.geneticTest = metaUpdates.geneticTest;
  }
  if (metaUpdates.guidanceRecords !== undefined) {
    newMeta.guidanceRecords = metaUpdates.guidanceRecords;
  }
  if (metaUpdates.nextGuidancePolicy !== undefined) {
    newMeta.nextGuidancePolicy = metaUpdates.nextGuidancePolicy;
  }

  // 不要なundefinedキーを排除（ホワイトリスト化して安全に保持）
  const cleanMeta: PatientProfileMetricsMeta = {};
  if (newMeta.currentWeight !== undefined) cleanMeta.currentWeight = newMeta.currentWeight;
  if (newMeta.bodyFatPercentage !== undefined) cleanMeta.bodyFatPercentage = newMeta.bodyFatPercentage;
  if (newMeta.targetWeight !== undefined) cleanMeta.targetWeight = newMeta.targetWeight;
  if (newMeta.targetBodyFat !== undefined) cleanMeta.targetBodyFat = newMeta.targetBodyFat;
  if (newMeta.registeredAge !== undefined) cleanMeta.registeredAge = newMeta.registeredAge;
  if (newMeta.calorieConfirmation !== undefined) cleanMeta.calorieConfirmation = newMeta.calorieConfirmation;
  if (newMeta.geneticTest !== undefined) cleanMeta.geneticTest = newMeta.geneticTest;
  if (newMeta.guidanceRecords !== undefined) cleanMeta.guidanceRecords = newMeta.guidanceRecords;
  if (newMeta.nextGuidancePolicy !== undefined) cleanMeta.nextGuidancePolicy = newMeta.nextGuidancePolicy;

  const hasAnyKey = Object.keys(cleanMeta).length > 0;
  if (!hasAnyKey) {
    return cleanNotes || '';
  }

  const jsonStr = JSON.stringify(cleanMeta);
  const tag = `${METRICS_TAG_PREFIX}${jsonStr}${METRICS_TAG_SUFFIX}`;
  if (!cleanNotes) {
    return tag;
  }
  return `${cleanNotes}\n${tag}`;
}

// LocalStorage キー定義
const STORAGE_KEYS = {
  PATIENTS: 'sakura_diet_patients_v1',
  INBODY: 'sakura_diet_inbody_v1',
  MEALS: 'sakura_diet_meals_v1',
  CONSULTATIONS: 'sakura_diet_consultations_v1',
  AUDIT_LOGS: 'sakura_diet_audit_logs_v1',
};

// 初期サンプル患者（佐藤 美咲 様）
const defaultPatient: Patient = {
  id: 'patient-001',
  name: '佐藤 美咲',
  nameKana: 'サトウ ミサキ',
  gender: 'female',
  birthDate: '1990-05-14',
  programStartDate: '2026-09-01',
  programEndDate: '2026-12-31',
  currentWeek: 4,
  assignedStaffId: 'staff-sakura-01',
  assignedStaffName: '院長 桜井（柔道整復師・栄養指導担当）',
  status: 'active',
  profile: {
    height: 158,
    initialWeight: 64.5,
    targetWeight: 54.0,
    targetBodyFat: 23.0,
    occupation: 'デスクワーク（事務職）',
    activityLevel: 'light',
    allergies: ['甲殻類'],
    medicalHistory: ['軽度の腰痛（整骨院通院中）'],
    notes: '産後体重が戻らず来院。腰椎前弯あり、骨盤矯正と並行して4ヶ月食事指導プログラム中。',
  },
  goal: {
    id: 'goal-001',
    patientId: 'patient-001',
    initialWeight: 64.5,
    initialBodyFat: 32.5,
    targetWeight: 54.0,
    targetBodyFat: 23.0,
    targetDailyCalories: 1550,
    targetPfc: {
      protein: 75,
      fat: 40,
      carbs: 220,
    },
    mainMotivation: '4ヶ月で10kg落として、以前のお気に入りの服を着こなしたい！腰への負担も減らしたい。',
    confirmedByStaffId: 'staff-sakura-01',
    confirmedAt: '2026-09-01',
  },
};

// 動作検証・テスト用患者（【テスト】動作確認用 様）
const testPatient: Patient = {
  id: 'patient-test-001',
  name: '【テスト】動作確認用',
  nameKana: 'テスト ドウサカクニンヨウ',
  gender: 'female',
  birthDate: '1995-04-01',
  programStartDate: '2026-10-01',
  programEndDate: '2027-01-21',
  currentWeek: 3,
  assignedStaffId: 'staff-sakura-01',
  assignedStaffName: '院長 桜井（柔道整復師・栄養指導担当）',
  status: 'active',
  profile: {
    height: 160,
    initialWeight: 62.0,
    targetWeight: 55.0,
    targetBodyFat: 24.0,
    occupation: 'テスト用（動作検証）',
    activityLevel: 'light',
    allergies: [],
    medicalHistory: [],
    notes: 'スタッフ業務連携動作確認用テスト患者。',
  },
  goal: {
    id: 'goal-test-001',
    patientId: 'patient-test-001',
    initialWeight: 62.0,
    initialBodyFat: 30.0,
    targetWeight: 55.0,
    targetBodyFat: 24.0,
    targetDailyCalories: 1500,
    targetPfc: {
      protein: 70,
      fat: 35,
      carbs: 180,
    },
    mainMotivation: 'テスト動作検証と目標達成シミュレーション',
    confirmedByStaffId: 'staff-sakura-01',
    confirmedAt: '2026-10-01',
  },
};

const defaultPatients: Patient[] = [defaultPatient, testPatient];

const defaultInBodyRecords: InBodyRecord[] = [
  {
    id: 'inbody-001',
    patientId: 'patient-001',
    measuredAt: '2026-09-01 10:30',
    recordType: 'measured',
    measurementCondition: '初回カウンセリング時（施術前・空腹時）',
    weight: 64.5,
    skeletalMuscleMass: 21.0,
    bodyFatMass: 21.0,
    bodyFatPercentage: 32.5,
    bmr: 1210,
    totalBodyWater: 31.8,
    visceralFatLevel: 8,
    inBodyScore: 68,
    staffComment: 'プログラム開始時。内臓脂肪と体脂肪率を無理なく落とすため、基礎代謝を落とさないPFCバランスから始めます。',
    editHistory: [],
  },
  {
    id: 'inbody-002',
    patientId: 'patient-001',
    measuredAt: '2026-09-12 11:00',
    recordType: 'measured',
    measurementCondition: '第2週目通院時（施術前）',
    weight: 63.4,
    skeletalMuscleMass: 21.1,
    bodyFatMass: 20.1,
    bodyFatPercentage: 31.7,
    bmr: 1214,
    totalBodyWater: 31.9,
    visceralFatLevel: 8,
    inBodyScore: 70,
    staffComment: '2週目。筋肉量を維持しながら脂肪のみで-0.9kg減少。水分量も良好にキープできています。',
    editHistory: [],
  },
  {
    id: 'inbody-003',
    patientId: 'patient-001',
    measuredAt: '2026-09-22 14:00',
    recordType: 'measured',
    measurementCondition: '第3週目通院時（施術前）',
    weight: 62.3,
    skeletalMuscleMass: 21.2,
    bodyFatMass: 19.3,
    bodyFatPercentage: 30.9,
    bmr: 1218,
    totalBodyWater: 32.1,
    visceralFatLevel: 7,
    inBodyScore: 72,
    staffComment: '3週目計測。骨格筋量が+0.2kg増えつつ脂肪のみで-1.7kg減少！大変素晴らしい滑り出しです。',
    editHistory: [],
  },
  {
    id: 'inbody-004',
    patientId: 'patient-001',
    measuredAt: '2026-09-29 15:30',
    recordType: 'measured',
    measurementCondition: '第4週目通院時（施術前・水分補給後）',
    weight: 61.8,
    skeletalMuscleMass: 21.3,
    bodyFatMass: 18.6,
    bodyFatPercentage: 30.1,
    bmr: 1222,
    totalBodyWater: 32.2,
    visceralFatLevel: 7,
    inBodyScore: 74,
    staffComment: '4週目計測。内臓脂肪レベルも7に低下。骨格筋・代謝量ともに向上しながら体脂肪率30%切り目前です！',
    editHistory: [],
  },
];

const defaultMealRecords: MealRecord[] = [
  {
    id: 'meal-001',
    patientId: 'patient-001',
    mealDate: '2026-09-30',
    mealType: 'breakfast',
    mealName: '玄米ご飯、納豆、豆腐とわかめの味噌汁、焼き鮭',
    calories: 480,
    protein: 26.5,
    fat: 12.2,
    carbs: 65.0,
    description: '良質なタンパク質と発酵食品の理想的な和朝食',
    createdAt: '08:15',
    status: 'staff_confirmed',
  },
  {
    id: 'meal-002',
    patientId: 'patient-001',
    mealDate: '2026-09-30',
    mealType: 'lunch',
    mealName: '蒸し鶏のサラダボウルと雑穀おにぎり',
    calories: 420,
    protein: 29.0,
    fat: 9.5,
    carbs: 54.0,
    description: '低脂質高タンパクで午後の集中力にも適した昼食',
    createdAt: '12:45',
    status: 'staff_confirmed',
  },
  {
    id: 'meal-003',
    patientId: 'patient-001',
    mealDate: '2026-09-30',
    mealType: 'dinner',
    mealName: '豚ヒレ肉のソテーと温野菜サラダ',
    calories: 460,
    protein: 31.0,
    fat: 14.0,
    carbs: 45.0,
    description: 'AI解析による推定値。ビタミンB群が豊富で疲労回復にも適しています。',
    createdAt: '19:30',
    status: 'ai_proposed',
  },
];

const defaultConsultations: Consultation[] = [
  {
    id: 'c-01',
    patientId: 'patient-001',
    sender: 'patient',
    senderName: '佐藤 美咲',
    message: '昨日外食で中華を食べることになってしまい、脂質が高くなってしまいました。翌日の今日はどう調整すれば良いでしょうか？',
    category: 'meal',
    createdAt: '2026-09-29 10:15',
    isRead: true,
  },
  {
    id: 'c-02',
    patientId: 'patient-001',
    sender: 'staff',
    senderName: '院長 桜井',
    message: '佐藤さん、ご相談ありがとうございます！外食での脂質オーバーは誰にでもあります。今日明日は「極端に抜く」のではなく、主菜を蒸し鶏や白身魚・豆腐など低脂質高タンパクにし、お野菜たっぷりのスープで水分とカリウムを補給してください。焦らずリカバリーできますよ！',
    category: 'meal',
    createdAt: '2026-09-29 11:20',
    isRead: true,
  },
];

const mockWeeklyGoals: WeeklyGoal[] = [
  {
    id: 'wg-04',
    patientId: 'patient-001',
    weekNumber: 4,
    startDate: '2026-09-23',
    endDate: '2026-09-29',
    actionGoals: [
      '毎食タンパク質（手のひら1枚分）を必ず確保する',
      '1日あたり水分1.5L以上をこまめに飲む',
      '整骨院で指導した骨盤リセット体操を就寝前に1回行う',
    ],
    targetWeightForWeek: 62.0,
    staffComment: '第4週目です。停滞しやすい時期ですが、筋肉量を落とさず水分を意識しましょう！',
    achieved: true,
  },
  {
    id: 'wg-05',
    patientId: 'patient-001',
    weekNumber: 5,
    startDate: '2026-09-30',
    endDate: '2026-10-06',
    actionGoals: [
      '夕食の炭水化物は茶碗軽め1杯（約120g）にする',
      '間食はナッツまたはゆで卵を優先する',
      '歩行時の骨盤前傾を意識して歩く',
    ],
    targetWeightForWeek: 61.2,
    staffComment: '第5週に入りました。計画通りペースが掴めています。焦らず習慣化を継続しましょう。',
  },
];

const mockBodyMeasurements: BodyMeasurement[] = [
  { id: 'm-01', patientId: 'patient-001', measuredAt: '2026-09-01T07:30:00Z', weight: 64.5, bodyFatPercentage: 32.5 },
  { id: 'm-02', patientId: 'patient-001', measuredAt: '2026-09-08T07:30:00Z', weight: 63.8, bodyFatPercentage: 32.0 },
  { id: 'm-03', patientId: 'patient-001', measuredAt: '2026-09-15T07:30:00Z', weight: 63.0, bodyFatPercentage: 31.4 },
  { id: 'm-04', patientId: 'patient-001', measuredAt: '2026-09-22T07:30:00Z', weight: 62.3, bodyFatPercentage: 30.9 },
  { id: 'm-05', patientId: 'patient-001', measuredAt: '2026-09-29T07:30:00Z', weight: 61.8, bodyFatPercentage: 30.2 },
];

// ローカル永続化ヘルパー関数
const memoryStore: Record<string, string> = {};

function readLocal<T>(key: string, defaultValue: T): T {
  if (typeof window === 'undefined') {
    const mem = memoryStore[key];
    return mem ? (JSON.parse(mem) as T) : defaultValue;
  }
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return defaultValue;
    return JSON.parse(raw) as T;
  } catch (e) {
    console.warn(`[dataService] Failed to read ${key} from storage:`, e);
    return defaultValue;
  }
}

function writeLocal<T>(key: string, value: T): void {
  if (typeof window === 'undefined') {
    memoryStore[key] = JSON.stringify(value);
    return;
  }
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn(`[dataService] Failed to write ${key} to storage:`, e);
  }
}

export const isProductionEnvironment = (): boolean => {
  return typeof import.meta !== 'undefined' && Boolean(import.meta.env?.PROD);
};

export const dataService = {
  /**
   * 本番環境判定
   */
  isProduction(): boolean {
    return isProductionEnvironment();
  },

  /**
   * ログアウト時の患者個人情報ローカルキャッシュ安全消去
   * （Supabase接続設定キー等の端末設定は保持し、患者個人のカルテ・食事・InBody・チャット履歴・監査ログのみをクリア）
   */
  clearPatientLocalCache(): void {
    const keysToRemove = [
      STORAGE_KEYS.PATIENTS,
      STORAGE_KEYS.MEALS,
      STORAGE_KEYS.INBODY,
      STORAGE_KEYS.CONSULTATIONS,
      STORAGE_KEYS.AUDIT_LOGS,
      'sakura_diet_weekly_goals_v1',
      'sakura_diet_body_measurements_v1',
      'sakura_diet_ai_analyses_v1',
    ];
    if (typeof window !== 'undefined') {
      try {
        for (const k of keysToRemove) {
          window.localStorage.removeItem(k);
        }
      } catch (e) {
        console.warn('[dataService] Failed to clear patient local cache from localStorage:', e);
      }
    }
    for (const k of keysToRemove) {
      delete memoryStore[k];
    }
  },

  /**
   * Supabase接続状況の確認
   */
  isSupabaseConnected(): boolean {
    const client = getSupabaseClient() || supabase;
    return isSupabaseConfigured() && client !== null;
  },

  /**
   * 指定された患者IDがUUID形式かつSupabaseのpatientsテーブルに実在するか確認
   * （UUID形式であっても未同期・孤立レコードへの不正書き込みを防止する安全ガード）
   */
  async checkPatientExistsInSupabase(patientId: string): Promise<boolean> {
    if (!this.isSupabaseConnected() || !isUUID(patientId)) {
      return false;
    }
    const client = getSupabaseClient() || supabase;
    if (!client) return false;
    try {
      const { data, error } = await client
        .from('patients')
        .select('id')
        .eq('id', patientId)
        .maybeSingle();
      return !error && Boolean(data?.id);
    } catch {
      return false;
    }
  },

  /**
   * Supabase接続テスト（設定エラー・クエリエラー・通信エラーの明確な区別）
   */
  async testSupabaseConnection(): Promise<{
    configured: boolean;
    connected: boolean;
    message: string;
    details?: string;
  }> {
    if (!isSupabaseConfigured()) {
      const isProd = isProductionEnvironment();
      return {
        configured: false,
        connected: false,
        message: isProd
          ? '【設定エラー】本番環境ですが、環境変数（VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY）が未設定または無効です。DB保存は無効化されています。管理者に設定を依頼してください。'
          : '環境変数（VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY）が未設定です。ローカル開発・検証モードで安全に動作しています。',
      };
    }

    const client = getSupabaseClient() || supabase;
    if (!client) {
      return {
        configured: false,
        connected: false,
        message: '【設定エラー】Supabaseクライアントの初期化に失敗しました。URLまたはキーの形式をご確認ください。',
      };
    }

    try {
      // patients テーブルへの軽量な接続確認
      const { error } = await client.from('patients').select('id').limit(1);
      if (error) {
        return {
          configured: true,
          connected: false,
          message: '【クエリ/権限エラー】Supabaseサーバーと通信しましたが、応答エラーが発生しました。',
          details: error.message,
        };
      }
      return {
        configured: true,
        connected: true,
        message: 'Supabase PostgreSQLデータベースとの通信に成功しました！',
      };
    } catch (err: any) {
      return {
        configured: true,
        connected: false,
        message: '【通信接続エラー】Supabaseへの接続試行中にネットワークエラーが発生しました。インターネット接続環境をご確認ください。',
        details: err?.message || String(err),
      };
    }
  },

  /**
   * 監査ログの記録
   */
  async logAudit(
    targetTable: string,
    targetRecordId: string,
    action: 'INSERT' | 'UPDATE' | 'DELETE',
    changedByName: string,
    previousData?: any,
    newData?: any,
    changeReason?: string,
    changedByUserId?: string
  ): Promise<void> {
    const auditEntry: AuditLog = {
      id: `audit-${Date.now()}`,
      targetTable,
      targetRecordId,
      action,
      changedByUserId,
      changedByName,
      previousData,
      newData,
      changeReason,
      createdAt: new Date().toISOString(),
    };

    // ローカル保存
    const audits = readLocal<AuditLog[]>(STORAGE_KEYS.AUDIT_LOGS, []);
    writeLocal(STORAGE_KEYS.AUDIT_LOGS, [auditEntry, ...audits]);

    // Supabase保存
    if (this.isSupabaseConnected() && supabase) {
      try {
        const validUserId = changedByUserId && isUUID(changedByUserId) ? changedByUserId : null;
        await supabase.from('audit_logs').insert({
          target_table: targetTable,
          target_record_id: targetRecordId,
          action,
          changed_by_user_id: validUserId,
          changed_by_name: changedByName,
          previous_data: previousData,
          new_data: newData,
          change_reason: changeReason,
        });
      } catch (err) {
        console.warn('[dataService] Failed to push audit log to Supabase:', err);
      }
    }
  },

  /**
   * 患者一覧取得（スタッフ用）
   */
  async getPatients(): Promise<Patient[]> {
    const client = getSupabaseClient() || supabase;
    if (this.isSupabaseConnected() && client) {
      try {
        const { data, error } = await client
          .from('patients')
          .select('*, patient_profiles(*), goals(*)')
          .order('created_at', { ascending: false });

        if (!error && data && data.length > 0) {
          const localList = readLocal<Patient[]>(STORAGE_KEYS.PATIENTS, defaultPatients);
          const parseNullableNumber = (val: any): number | null => {
            if (val === null || val === undefined || val === '') return null;
            const num = parseFloat(String(val));
            return isNaN(num) ? null : num;
          };

          const supabasePatients: Patient[] = data.map((d: any) => {
            const prof = Array.isArray(d.patient_profiles)
              ? d.patient_profiles[0]
              : d.patient_profiles;
            const g = Array.isArray(d.goals)
              ? d.goals[0]
              : d.goals;
            const isPlaceholderBirth = d.birth_date === '1900-01-01';
            const localPatient = localList.find((lp) => lp.id === d.id);

            const rawNotes = prof?.notes || '';
            const { cleanNotes, meta: notesMeta } = extractMetricsFromNotes(rawNotes);
            const resolvedCurrentWeight =
              notesMeta.currentWeight !== undefined
                ? notesMeta.currentWeight
                : localPatient?.profile?.currentWeight !== undefined
                ? localPatient.profile.currentWeight
                : undefined;
            const resolvedBodyFat =
              notesMeta.bodyFatPercentage !== undefined
                ? notesMeta.bodyFatPercentage
                : localPatient?.profile?.bodyFatPercentage !== undefined
                ? localPatient.profile.bodyFatPercentage
                : undefined;

            const resolvedTargetWeight =
              notesMeta.targetWeight !== undefined
                ? notesMeta.targetWeight
                : prof?.target_weight !== undefined
                ? parseNullableNumber(prof.target_weight)
                : g?.target_weight !== undefined
                ? parseNullableNumber(g.target_weight)
                : localPatient?.profile?.targetWeight !== undefined
                ? localPatient.profile.targetWeight
                : null;

            const resolvedTargetBodyFat =
              notesMeta.targetBodyFat !== undefined
                ? notesMeta.targetBodyFat
                : prof?.target_body_fat !== undefined
                ? parseNullableNumber(prof.target_body_fat)
                : g?.target_body_fat !== undefined
                ? parseNullableNumber(g.target_body_fat)
                : localPatient?.profile?.targetBodyFat !== undefined
                ? localPatient.profile.targetBodyFat
                : null;

            return {
              id: d.id,
              name: d.name,
              nameKana: d.name_kana || d.name,
              gender: d.gender || 'other',
              birthDate: !isPlaceholderBirth && d.birth_date ? d.birth_date : undefined,
              programStartDate: d.program_start_date || new Date().toISOString().split('T')[0],
              programEndDate: d.program_end_date || new Date().toISOString().split('T')[0],
              currentWeek: d.current_week || 1,
              assignedStaffId: d.assigned_staff_id,
              assignedStaffName: '院長 桜井（柔道整復師・栄養指導担当）',
              status: d.status || 'active',
              storageSource: 'supabase' as const, // STEP 54: SupabaseクラウドDB由来
              syncStatus: 'synced' as const, // STEP 54: 同期済み
              profile: prof
                ? {
                    height: parseNullableNumber(prof.height),
                    initialWeight: parseNullableNumber(prof.initial_weight),
                    currentWeight: resolvedCurrentWeight,
                    bodyFatPercentage: resolvedBodyFat,
                    targetWeight: resolvedTargetWeight,
                    targetBodyFat: resolvedTargetBodyFat,
                    registeredAge:
                      notesMeta.registeredAge !== undefined
                        ? notesMeta.registeredAge
                        : localPatient?.profile?.registeredAge !== undefined
                        ? localPatient.profile.registeredAge
                        : null,
                    occupation: prof.occupation || '',
                    activityLevel: prof.activity_level || 'light',
                    allergies: prof.allergies || [],
                    medicalHistory: prof.medical_history || [],
                    notes: cleanNotes,
                    geneticTest:
                      notesMeta.geneticTest !== undefined
                        ? notesMeta.geneticTest
                        : localPatient?.profile?.geneticTest !== undefined
                        ? localPatient.profile.geneticTest
                        : null,
                    guidanceRecords:
                      Array.isArray(notesMeta.guidanceRecords)
                        ? notesMeta.guidanceRecords
                        : Array.isArray(localPatient?.profile?.guidanceRecords)
                        ? localPatient.profile.guidanceRecords
                        : [],
                    nextGuidancePolicy:
                      notesMeta.nextGuidancePolicy !== undefined
                        ? notesMeta.nextGuidancePolicy
                        : localPatient?.profile?.nextGuidancePolicy !== undefined
                        ? localPatient.profile.nextGuidancePolicy
                        : null,
                  }
                : localPatient?.profile || {
                    registeredAge: null,
                    notes: '',
                    geneticTest: null,
                    guidanceRecords: [],
                    nextGuidancePolicy: null,
                  },
              goal: g
                ? {
                    id: g.id,
                    patientId: d.id,
                    initialWeight: parseNullableNumber(g.initial_weight),
                    initialBodyFat:
                      parseNullableNumber(g.initial_body_fat) != null &&
                      (parseNullableNumber(g.initial_body_fat) as number) > 0
                        ? (parseNullableNumber(g.initial_body_fat) as number)
                        : null,
                    targetWeight: resolvedTargetWeight,
                    targetBodyFat: resolvedTargetBodyFat,
                    targetDailyCalories: parseNullableNumber(g.target_daily_calories) ?? undefined,
                    targetPfc: g.target_pfc || undefined,
                    mainMotivation: g.main_motivation || '',
                    confirmedByStaffId: g.confirmed_by_staff_id || 'staff-sakura-01',
                    confirmedAt: g.confirmed_at || d.program_start_date || new Date().toISOString().split('T')[0],
                    calorieConfirmation:
                      notesMeta.calorieConfirmation !== undefined
                        ? notesMeta.calorieConfirmation
                        : localPatient?.goal?.calorieConfirmation !== undefined
                        ? localPatient.goal.calorieConfirmation
                        : null,
                  }
                : localPatient?.goal || undefined,
            };
          });

          // STEP 54: Supabase側に未移行のローカル患者を安全に統合
          // - ID完全一致のレコードのみ重複防止（Supabase側を優先）
          // - 氏名が同一であってもIDが異なる患者は勝手に同一人物と判定せず別カルテとして保持
          // - 未移行患者には storageSource='local', syncStatus='local_only' を付与
          const supabaseIdSet = new Set(supabasePatients.map((sp) => sp.id));
          const unmigratedLocalPatients: Patient[] = localList
            .filter((lp) => !supabaseIdSet.has(lp.id))
            .map((lp) => ({
              ...lp,
              storageSource: 'local' as const,
              syncStatus: 'local_only' as const,
            }));

          return [...supabasePatients, ...unmigratedLocalPatients];
        }
      } catch (e) {
        console.warn('[dataService] Supabase fetch patients error, fallback to local:', e);
      }
    }

    const fallbackList = readLocal<Patient[]>(STORAGE_KEYS.PATIENTS, defaultPatients);
    return fallbackList.map((p) => ({
      ...p,
      storageSource: 'local' as const,
      syncStatus: 'local_only' as const,
    }));
  },

  /**
   * 新規患者登録（Supabase PostgreSQLへのINSERT & 永続化）
   */
  async createPatient(input: {
    name: string;
    nameKana?: string;
    gender?: 'male' | 'female' | 'other';
    birthDate?: string;
    registeredAge?: number | null;
    programStartDate?: string;
    height?: number;
    initialWeight?: number;
    targetWeight?: number;
    targetDailyCalories?: number | null;
    notes?: string;
    medicalHistory?: string[];
  }): Promise<Patient> {
    if (!input.name || !input.name.trim()) {
      throw new Error('患者氏名を入力してください。');
    }

    const getLocalTodayDateStr = (): string => {
      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const d = String(now.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    };

    const addDaysToYmd = (ymd: string, days: number): string => {
      const [y, m, d] = ymd.split('-').map(Number);
      const dt = new Date(y, m - 1, d + days);
      const ry = dt.getFullYear();
      const rm = String(dt.getMonth() + 1).padStart(2, '0');
      const rd = String(dt.getDate()).padStart(2, '0');
      return `${ry}-${rm}-${rd}`;
    };

    const rawStart = (input.programStartDate || '').trim();
    const isValidStart = /^\d{4}-\d{2}-\d{2}$/.test(rawStart);
    const startDateStr = isValidStart ? rawStart : getLocalTodayDateStr();
    const endDateStr = addDaysToYmd(startDateStr, 84); // 新規患者標準3ヶ月コース: 12週 (84日後)
    const trimmedName = input.name.trim();
    const trimmedKana = (input.nameKana || '').trim() || trimmedName;
    const gender = input.gender || 'other';
    const trimmedBirthDate = (input.birthDate || '').trim();
    const notes = (input.notes || '').trim();
    const patientCode = `P-${Date.now().toString().slice(-6)}`;
    const medicalHistory = Array.isArray(input.medicalHistory)
      ? input.medicalHistory.filter((s) => typeof s === 'string' && s.trim() !== '')
      : [];

    const numHeight = typeof input.height === 'number' && !isNaN(input.height) && input.height > 0 ? input.height : undefined;
    const numInitialWeight = typeof input.initialWeight === 'number' && !isNaN(input.initialWeight) && input.initialWeight > 0 ? input.initialWeight : undefined;
    const numTargetWeight = typeof input.targetWeight === 'number' && !isNaN(input.targetWeight) && input.targetWeight > 0 ? input.targetWeight : undefined;
    const validRegisteredAge =
      typeof input.registeredAge === 'number' &&
      !isNaN(input.registeredAge) &&
      Number.isInteger(input.registeredAge) &&
      input.registeredAge >= 1 &&
      input.registeredAge <= 130
        ? input.registeredAge
        : undefined;

    const standardLogicalCalories =
      numTargetWeight !== undefined ? Math.round(numTargetWeight * 34) : undefined;
    const validCustomTargetCalories =
      typeof input.targetDailyCalories === 'number' &&
      !isNaN(input.targetDailyCalories) &&
      isFinite(input.targetDailyCalories) &&
      input.targetDailyCalories > 0
        ? Math.round(input.targetDailyCalories)
        : undefined;
    const resolvedTargetDailyCalories =
      validCustomTargetCalories ?? standardLogicalCalories ?? 1600;
    const isCustomCalorieConfirmedOnCreate =
      validCustomTargetCalories !== undefined &&
      (standardLogicalCalories === undefined || validCustomTargetCalories !== standardLogicalCalories);

    let resolvedCalorieConfirmation: CalorieConfirmationMeta | null = null;
    let newPatientId = `patient-${Date.now()}`;

    if (isProductionEnvironment() && !this.isSupabaseConnected()) {
      throw new Error(
        '本番環境ではSupabaseデータベースへの接続設定が必須です。ローカル保存は許可されていません。'
      );
    }

    // Supabaseが接続されている場合はPostgreSQLへINSERT
    if (this.isSupabaseConnected()) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        // スタッフ認証セッションおよび編集権限の事前検証
        const staffSession = await authService.requireStaffEditorSession();

        // 1. patients テーブルへのINSERT
        const patientPayload: any = {
          name: trimmedName,
          name_kana: trimmedKana,
          gender,
          program_start_date: startDateStr,
          program_end_date: endDateStr,
          patient_code: patientCode,
          current_week: 1,
          status: 'active',
        };

        if (trimmedBirthDate) {
          patientPayload.birth_date = trimmedBirthDate;
        } else {
          patientPayload.birth_date = null;
        }

        let { data: patientRows, error: pError } = await client
          .from('patients')
          .insert(patientPayload)
          .select();

        // DBスキーマ制約で birth_date NOT NULL となっている場合のフォールバック（既存DB構造を優先）
        if (pError && pError.message && pError.message.includes('birth_date') && pError.message.includes('not-null')) {
          console.warn('[dataService] DB birth_date requires NOT NULL, retrying with placeholder 1900-01-01');
          patientPayload.birth_date = '1900-01-01';
          const retry = await client.from('patients').insert(patientPayload).select();
          patientRows = retry.data;
          pError = retry.error;
        }

        if (pError) {
          console.error('[dataService] Supabase patient insert failed:', pError);
          throw new Error(`Supabaseへの患者保存に失敗しました: ${pError.message}`);
        }

        const patientRow = patientRows?.[0];
        if (!patientRow || !patientRow.id) {
          throw new Error('患者情報をSupabaseに作成できませんでした。認証状態または権限を確認してください。');
        }

        newPatientId = patientRow.id;

        // DB再照会による作成確認（二重検証）
        const { data: recheckedPatient, error: recheckErr } = await client
          .from('patients')
          .select('id, name')
          .eq('id', newPatientId)
          .maybeSingle();

        if (recheckErr || !recheckedPatient || recheckedPatient.name !== trimmedName) {
          throw new Error('新規患者の作成確認（DB再照会）に失敗しました。');
        }

        if (isCustomCalorieConfirmedOnCreate && validCustomTargetCalories !== undefined) {
          resolvedCalorieConfirmation = {
            isConfirmed: true,
            confirmedCalories: validCustomTargetCalories,
            reasonCategory: 'individual_plan',
            reasonDetail: '新規患者登録時のスタッフ設定目標カロリー',
            confirmedByStaffId: staffSession.userId || 'staff-sakura-01',
            confirmedByStaffName: staffSession.name || '院長 桜井',
            confirmedAt: new Date().toISOString(),
          };
        }

        const initialProfileNotes = embedMetricsInNotes(notes || null, {
          targetWeight: numTargetWeight,
          registeredAge: validRegisteredAge,
          calorieConfirmation: resolvedCalorieConfirmation ?? undefined,
        });

        // 2. patient_profiles テーブルへのINSERT
        // 身長・開始時体重・目標体重・年齢・個別目標カロリー・メモ・健康配慮事項のいずれかが入力された場合に安全にINSERT（未入力項目はNULL、架空値なし）
        if (
          numHeight !== undefined ||
          numInitialWeight !== undefined ||
          numTargetWeight !== undefined ||
          validRegisteredAge !== undefined ||
          resolvedCalorieConfirmation !== null ||
          notes ||
          medicalHistory.length > 0
        ) {
          const { data: profRows, error: profErr } = await client
            .from('patient_profiles')
            .insert({
              patient_id: newPatientId,
              height: numHeight ?? null,
              initial_weight: numInitialWeight ?? null,
              target_weight: numTargetWeight ?? null,
              target_body_fat: null,
              activity_level: 'light',
              notes: initialProfileNotes || null,
              medical_history: medicalHistory,
            })
            .select();

          if (profErr) {
            console.error('[dataService] Failed to insert patient profile:', profErr);
            throw new Error(`患者プロファイル（身体情報）の保存に失敗しました: ${profErr.message}`);
          }

          if (!profRows || profRows.length === 0) {
            throw new Error('患者プロファイルの作成を確認できませんでした。認証状態または権限を確認してください。');
          }
        }

        // 3. goals テーブルへのINSERT
        // 開始時体重・目標体重・目標カロリーのいずれかが入力されている場合のみ登録（未入力項目はNULL）
        if (numInitialWeight !== undefined || numTargetWeight !== undefined || validCustomTargetCalories !== undefined) {
          let { data: goalRows, error: goalErr } = await client
            .from('goals')
            .insert({
              patient_id: newPatientId,
              initial_weight: numInitialWeight ?? null,
              initial_body_fat: 0,
              target_weight: numTargetWeight ?? null,
              target_body_fat: null,
              target_daily_calories: resolvedTargetDailyCalories,
              target_protein: 75.0,
              target_fat: 35.0,
              target_carbs: 180.0,
              main_motivation: notes || '健康的な減量と習慣化',
            })
            .select();

          // NOT NULL 制約フォールバック
          if (goalErr && goalErr.message && goalErr.message.includes('not-null')) {
            console.warn('[dataService] goals table NOT NULL constraint on createPatient, skipping non-mandatory initial goals insert:', goalErr.message);
            goalErr = null;
          }

          if (goalErr) {
            console.error('[dataService] Failed to insert initial goal:', goalErr);
            throw new Error(`目標設定の初期保存に失敗しました: ${goalErr.message}`);
          }
        }

        // 4. 監査ログ
        this.logAudit('patients', newPatientId, 'INSERT', staffSession.name, undefined, { name: trimmedName });
      }
    }

    if (isCustomCalorieConfirmedOnCreate && !resolvedCalorieConfirmation && validCustomTargetCalories !== undefined) {
      resolvedCalorieConfirmation = {
        isConfirmed: true,
        confirmedCalories: validCustomTargetCalories,
        reasonCategory: 'individual_plan',
        reasonDetail: '新規患者登録時のスタッフ設定目標カロリー',
        confirmedByStaffId: 'staff-sakura-01',
        confirmedByStaffName: '院長 桜井',
        confirmedAt: new Date().toISOString(),
      };
    }

    const createdPatient: Patient = {
      id: newPatientId,
      name: trimmedName,
      nameKana: trimmedKana,
      gender,
      birthDate: trimmedBirthDate || undefined,
      programStartDate: startDateStr,
      programEndDate: endDateStr,
      currentWeek: 1,
      assignedStaffId: 'staff-sakura-01',
      assignedStaffName: '院長 桜井（柔道整復師・栄養指導担当）',
      status: 'active',
      storageSource: isUUID(newPatientId) ? ('supabase' as const) : ('local' as const),
      syncStatus: isUUID(newPatientId) ? ('synced' as const) : ('local_only' as const),
      profile: {
        height: numHeight ?? null,
        initialWeight: numInitialWeight ?? null,
        targetWeight: numTargetWeight ?? null,
        targetBodyFat: null,
        currentWeight: null,
        bodyFatPercentage: null,
        registeredAge: validRegisteredAge ?? null,
        occupation: '',
        activityLevel: 'light',
        allergies: [],
        medicalHistory: medicalHistory,
        notes: notes || undefined,
        guidanceRecords: [],
        nextGuidancePolicy: null,
      },
      goal: (numInitialWeight !== undefined || numTargetWeight !== undefined || validCustomTargetCalories !== undefined) ? {
        id: `goal-${Date.now()}`,
        patientId: newPatientId,
        initialWeight: numInitialWeight ?? null,
        initialBodyFat: null,
        targetWeight: numTargetWeight ?? null,
        targetBodyFat: null,
        targetDailyCalories: resolvedTargetDailyCalories,
        targetPfc: {
          protein: 75,
          fat: 35,
          carbs: 180,
        },
        mainMotivation: notes || '健康的な減量と習慣化',
        confirmedByStaffId: 'staff-sakura-01',
        confirmedAt: startDateStr,
        calorieConfirmation: resolvedCalorieConfirmation,
      } : undefined,
    };

    // ローカルストレージにも同期（オフライン・フェイルセーフ対応）
    const existingList = readLocal<Patient[]>(STORAGE_KEYS.PATIENTS, defaultPatients);
    const updatedList = [createdPatient, ...existingList.filter((p) => p.id !== createdPatient.id)];
    writeLocal(STORAGE_KEYS.PATIENTS, updatedList);

    return createdPatient;
  },

  /**
   * 患者カルテ更新（Supabase PostgreSQLへのUPDATE & 永続化）
   */
  async updatePatient(input: {
    id: string;
    name: string;
    nameKana?: string | null;
    gender?: 'male' | 'female' | 'other';
    birthDate?: string | null;
    registeredAge?: number | null;
    height?: number | null;
    initialWeight?: number | null;
    targetWeight?: number | null;
    targetBodyFat?: number | null;
    notes?: string | null;
    medicalHistory?: string[];
  }): Promise<Patient> {
    if (!input.id) {
      throw new Error('患者IDが指定されていません。');
    }
    if (!input.name || !input.name.trim()) {
      throw new Error('患者氏名を入力してください。');
    }

    // 現在の患者情報を取得（既存値の保護および存在確認）
    const currentPatient = await this.getPatientById(input.id);
    if (!currentPatient) {
      throw new Error(`更新対象の患者（ID: ${input.id}）が見つかりません。`);
    }

    const trimmedName = input.name.trim();

    // 安全性: 3状態（undefined:維持, null:未設定化, number:数値）を厳格に正規化
    const resolveNumOrNull = (val: number | null | undefined, min: number, max: number): number | null | undefined => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      if (typeof val === 'number' && !isNaN(val) && val >= min && val <= max) return val;
      return undefined;
    };

    const numHeight = resolveNumOrNull(input.height, 0.1, 300);
    const numInitialWeight = resolveNumOrNull(input.initialWeight, 0.1, 500);
    const numTargetWeight = resolveNumOrNull(input.targetWeight, 0.1, 500);
    const numTargetBodyFat = resolveNumOrNull(input.targetBodyFat, 0, 100);
    const numRegisteredAge =
      input.registeredAge === undefined
        ? undefined
        : input.registeredAge === null
        ? null
        : typeof input.registeredAge === 'number' &&
          !isNaN(input.registeredAge) &&
          Number.isInteger(input.registeredAge) &&
          input.registeredAge >= 1 &&
          input.registeredAge <= 130
        ? input.registeredAge
        : undefined;

    if (isProductionEnvironment() && !this.isSupabaseConnected()) {
      throw new Error(
        '本番環境ではSupabaseデータベースへの接続設定が必須です。ローカル保存は許可されていません。'
      );
    }

    // Supabaseが接続されており、かつUUID形式かつSupabase上に実在する患者の場合のみPostgreSQLへUPDATE
    if (this.isSupabaseConnected() && isUUID(input.id) && (await this.checkPatientExistsInSupabase(input.id))) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        // スタッフ認証セッションおよび編集権限の事前検証（admin/staff必須、view_only拒否）
        const staffSession = await authService.requireStaffEditorSession();

        // 1. patients テーブルのUPDATE（変更された項目のみ更新し、未変更の既存値は維持）
        const patientUpdatePayload: any = {
          name: trimmedName,
          updated_at: new Date().toISOString(),
        };

        if (input.nameKana !== undefined) {
          const trimmedKana = input.nameKana !== null ? input.nameKana.trim() : '';
          patientUpdatePayload.name_kana = trimmedKana || currentPatient.nameKana || trimmedName;
        }

        if (input.gender !== undefined) {
          patientUpdatePayload.gender = input.gender;
        }

        if (input.birthDate !== undefined) {
          const trimmedBirth = input.birthDate !== null ? input.birthDate.trim() : '';
          patientUpdatePayload.birth_date = trimmedBirth !== '' ? trimmedBirth : null;
        }

        let { data: updatedPatients, error: pError } = await client
          .from('patients')
          .update(patientUpdatePayload)
          .eq('id', input.id)
          .select();

        // DBスキーマ制約で birth_date NOT NULL となっている場合のフォールバック（既存DB構造を優先）
        if (
          pError &&
          pError.message &&
          pError.message.includes('birth_date') &&
          pError.message.includes('not-null')
        ) {
          console.warn('[dataService] DB birth_date requires NOT NULL on update, using placeholder');
          patientUpdatePayload.birth_date = '1900-01-01';
          const retry = await client
            .from('patients')
            .update(patientUpdatePayload)
            .eq('id', input.id)
            .select();
          pError = retry.error;
          updatedPatients = retry.data;
        }

        if (pError) {
          console.error('[dataService] Supabase patient update failed:', pError);
          throw new Error(`患者基本情報の更新に失敗しました: ${pError.message}`);
        }

        if (!updatedPatients || updatedPatients.length === 0) {
          throw new Error('患者基本情報を更新できませんでした。認証状態または権限を確認してください。');
        }

        // DB再照会による実反映確認（二重検証）
        const { data: recheckedPatient, error: recheckErr } = await client
          .from('patients')
          .select('id, name, name_kana, gender, birth_date')
          .eq('id', input.id)
          .maybeSingle();

        if (recheckErr || !recheckedPatient) {
          throw new Error('患者基本情報の更新確認（DB再照会）に失敗しました。');
        }
        if (recheckedPatient.name !== trimmedName) {
          throw new Error('患者氏名の更新値がDBに正しく反映されませんでした。');
        }

        // 2. patient_profiles テーブルのUPDATE / INSERT
        const { data: existingProf, error: fetchProfErr } = await client
          .from('patient_profiles')
          .select('*')
          .eq('patient_id', input.id)
          .maybeSingle();

        if (fetchProfErr) {
          console.error('[dataService] Failed to check existing profile:', fetchProfErr);
          throw new Error(`患者プロファイルの参照に失敗しました: ${fetchProfErr.message}`);
        }

        if (existingProf) {
          const rawExistingNotes = existingProf.notes || '';
          const { cleanNotes: existingCleanNotes, meta: existingProfMeta } = extractMetricsFromNotes(rawExistingNotes);

          const profUpdate: any = {
            updated_at: new Date().toISOString(),
          };

          if (
            input.notes !== undefined ||
            numTargetWeight !== undefined ||
            numTargetBodyFat !== undefined ||
            numRegisteredAge !== undefined
          ) {
            const userNoteText = input.notes !== undefined
              ? (input.notes === null ? '' : input.notes.trim())
              : existingCleanNotes;
            const nextNotes = embedMetricsInNotes(
              userNoteText,
              {
                targetWeight: numTargetWeight,
                targetBodyFat: numTargetBodyFat,
                registeredAge: numRegisteredAge,
              },
              existingProfMeta
            );
            profUpdate.notes = nextNotes;
          }

          if (numHeight !== undefined) profUpdate.height = numHeight;
          if (numInitialWeight !== undefined) profUpdate.initial_weight = numInitialWeight;
          if (numTargetWeight !== undefined) profUpdate.target_weight = numTargetWeight;
          if (numTargetBodyFat !== undefined) profUpdate.target_body_fat = numTargetBodyFat;

          if (input.medicalHistory !== undefined) {
            profUpdate.medical_history = Array.isArray(input.medicalHistory)
              ? input.medicalHistory.filter((s) => typeof s === 'string' && s.trim() !== '')
              : [];
          }

          const updateKeys = Object.keys(profUpdate).filter((k) => k !== 'updated_at');
          if (updateKeys.length > 0) {
            const { data: updatedProfRows, error: profErr } = await client
              .from('patient_profiles')
              .update(profUpdate)
              .eq('patient_id', input.id)
              .select();

            if (profErr) {
              console.error('[dataService] Failed to update patient profile:', profErr);
              throw new Error(`患者プロファイル（身体情報）の更新に失敗しました: ${profErr.message}`);
            }

            if (!updatedProfRows || updatedProfRows.length === 0) {
              throw new Error('患者プロファイルを更新できませんでした。認証状態または権限を確認してください。');
            }

            // 反映検証
            const updatedProf = updatedProfRows[0];
            if (numTargetWeight === null && updatedProf.target_weight !== null) {
              throw new Error('目標体重の未設定（NULL）更新に失敗しました。');
            }
            if (typeof numTargetWeight === 'number' && parseFloat(updatedProf.target_weight) !== numTargetWeight) {
              throw new Error('目標体重の更新値がDBに正しく反映されませんでした。');
            }
            if (numTargetBodyFat === null && updatedProf.target_body_fat !== null) {
              throw new Error('目標体脂肪率の未設定（NULL）更新に失敗しました。');
            }
            if (typeof numTargetBodyFat === 'number' && parseFloat(updatedProf.target_body_fat) !== numTargetBodyFat) {
              throw new Error('目標体脂肪率の更新値がDBに正しく反映されませんでした。');
            }
            if (input.medicalHistory !== undefined && updatedProf.medical_history) {
              const expectedCount = Array.isArray(input.medicalHistory) ? input.medicalHistory.filter((s) => typeof s === 'string' && s.trim() !== '').length : 0;
              const actualCount = Array.isArray(updatedProf.medical_history) ? updatedProf.medical_history.length : 0;
              if (expectedCount !== actualCount) {
                console.warn('[dataService] medical_history count mismatch after update:', { expectedCount, actualCount });
              }
            }
          }
        } else if (
          numHeight !== undefined ||
          numInitialWeight !== undefined ||
          numTargetWeight !== undefined ||
          numTargetBodyFat !== undefined ||
          numRegisteredAge !== undefined ||
          (input.notes !== undefined && input.notes !== null && input.notes.trim() !== '') ||
          input.medicalHistory !== undefined
        ) {
          const userNoteText = input.notes !== undefined && input.notes !== null ? input.notes.trim() : null;
          const initialNotesWithMeta = embedMetricsInNotes(userNoteText, {
            targetWeight: numTargetWeight,
            targetBodyFat: numTargetBodyFat,
            registeredAge: numRegisteredAge,
          });
          const initialMedicalHistory = Array.isArray(input.medicalHistory)
            ? input.medicalHistory.filter((s) => typeof s === 'string' && s.trim() !== '')
            : [];
          const { data: insertedProfRows, error: profInsertErr } = await client
            .from('patient_profiles')
            .insert({
              patient_id: input.id,
              height: numHeight ?? null,
              initial_weight: numInitialWeight ?? null,
              target_weight: numTargetWeight ?? null,
              target_body_fat: numTargetBodyFat ?? null,
              activity_level: 'light',
              notes: initialNotesWithMeta,
              medical_history: initialMedicalHistory,
            })
            .select();

          if (profInsertErr) {
            console.error('[dataService] Failed to insert patient profile on update:', profInsertErr);
            throw new Error(`患者プロファイル（身体情報）の保存に失敗しました: ${profInsertErr.message}`);
          }

          if (!insertedProfRows || insertedProfRows.length === 0) {
            throw new Error('患者プロファイルを作成できませんでした。認証状態または権限を確認してください。');
          }
        }

        // 3. goals テーブルのUPDATE / INSERT
        if (
          numInitialWeight !== undefined ||
          numTargetWeight !== undefined ||
          numTargetBodyFat !== undefined ||
          (input.notes !== undefined && input.notes !== null && input.notes.trim() !== '')
        ) {
          const { data: existingGoal, error: fetchGoalErr } = await client
            .from('goals')
            .select('*')
            .eq('patient_id', input.id)
            .maybeSingle();

          if (fetchGoalErr) {
            console.warn('[dataService] Failed to check existing goal:', fetchGoalErr);
          }

          if (existingGoal) {
            const goalUpdate: any = {
              updated_at: new Date().toISOString(),
            };
            if (numInitialWeight !== undefined) goalUpdate.initial_weight = numInitialWeight;
            if (numTargetWeight !== undefined) goalUpdate.target_weight = numTargetWeight;
            if (numTargetBodyFat !== undefined) goalUpdate.target_body_fat = numTargetBodyFat;
            if (input.notes !== undefined && input.notes !== null && input.notes.trim() !== '') {
              goalUpdate.main_motivation = input.notes.trim();
            }

            const goalUpdateKeys = Object.keys(goalUpdate).filter((k) => k !== 'updated_at');
            if (goalUpdateKeys.length > 0) {
              let { data: updatedGoalRows, error: goalErr } = await client
                .from('goals')
                .update(goalUpdate)
                .eq('patient_id', input.id)
                .select();

              // goalsテーブルのNOT NULL制約フォールバック
              if (goalErr && goalErr.message && goalErr.message.includes('not-null')) {
                console.warn('[dataService] goals table NOT NULL constraint on updatePatient, applying safe fallback:', goalErr.message);
                const safeGoalUpdate = { ...goalUpdate };
                if (safeGoalUpdate.target_weight === null) delete safeGoalUpdate.target_weight;
                if (safeGoalUpdate.target_body_fat === null) delete safeGoalUpdate.target_body_fat;
                if (safeGoalUpdate.initial_weight === null) delete safeGoalUpdate.initial_weight;

                if (Object.keys(safeGoalUpdate).length > 1) {
                  const retry = await client
                    .from('goals')
                    .update(safeGoalUpdate)
                    .eq('patient_id', input.id)
                    .select();
                  goalErr = retry.error;
                  updatedGoalRows = retry.data;
                } else {
                  goalErr = null;
                  updatedGoalRows = [existingGoal];
                }
              }

              if (goalErr) {
                console.error('[dataService] Failed to update goal:', goalErr);
                throw new Error(`目標設定の更新に失敗しました: ${goalErr.message}`);
              }

              if (!updatedGoalRows || updatedGoalRows.length === 0) {
                throw new Error('目標設定を更新できませんでした。認証状態または権限を確認してください。');
              }
            }
          } else if (
            typeof numInitialWeight === 'number' && numInitialWeight > 0 &&
            typeof numTargetWeight === 'number' && numTargetWeight > 0 &&
            typeof numTargetBodyFat === 'number' && numTargetBodyFat > 0
          ) {
            // 目標レコードが未作成で、開始時体重・目標体重・目標体脂肪率がすべて完全に入力された場合のみ新規作成
            const { data: insertedGoalRows, error: goalInsertErr } = await client
              .from('goals')
              .insert({
                patient_id: input.id,
                initial_weight: numInitialWeight,
                initial_body_fat: 0,
                target_weight: numTargetWeight,
                target_body_fat: numTargetBodyFat,
                target_daily_calories: 1600,
                target_protein: 75.0,
                target_fat: 35.0,
                target_carbs: 180.0,
                main_motivation: (input.notes && input.notes.trim()) || '健康的な減量と習慣化',
              })
              .select();

            if (goalInsertErr) {
              console.error('[dataService] Failed to insert goal on update:', goalInsertErr);
              throw new Error(`目標設定の保存に失敗しました: ${goalInsertErr.message}`);
            }

            if (!insertedGoalRows || insertedGoalRows.length === 0) {
              throw new Error('目標設定を作成できませんでした。認証状態または権限を確認してください。');
            }
          }
        }

        // 4. 監査ログ
        this.logAudit('patients', input.id, 'UPDATE', staffSession.name, undefined, { name: trimmedName });
      }
    }

    // 更新後の患者オブジェクトを構築
    const resolveNewValue = (newVal: number | null | undefined, currentVal?: number | null) => {
      if (newVal === null) return null;
      if (newVal !== undefined) return newVal;
      return currentVal ?? null;
    };

    const cleanExistingNotes = extractMetricsFromNotes(currentPatient.profile?.notes).cleanNotes;

    const finalNameKana = input.nameKana !== undefined
      ? (input.nameKana !== null && input.nameKana.trim() !== '' ? input.nameKana.trim() : trimmedName)
      : (currentPatient.nameKana || trimmedName);

    const finalGender = input.gender !== undefined
      ? input.gender
      : (currentPatient.gender || 'other');

    const finalBirthDate = input.birthDate !== undefined
      ? (input.birthDate !== null && input.birthDate.trim() !== '' ? input.birthDate.trim() : undefined)
      : currentPatient.birthDate;

    const finalCleanNotes = input.notes !== undefined
      ? (input.notes !== null && input.notes.trim() !== '' ? input.notes.trim() : undefined)
      : cleanExistingNotes;

    const updatedPatient: Patient = {
      id: input.id,
      name: trimmedName,
      nameKana: finalNameKana,
      gender: finalGender,
      birthDate: finalBirthDate,
      programStartDate: currentPatient.programStartDate || new Date().toISOString().split('T')[0],
      programEndDate: currentPatient.programEndDate || new Date().toISOString().split('T')[0],
      currentWeek: currentPatient.currentWeek || 1,
      assignedStaffId: currentPatient.assignedStaffId || 'staff-sakura-01',
      assignedStaffName: currentPatient.assignedStaffName || '院長 桜井（柔道整復師・栄養指導担当）',
      status: currentPatient.status || 'active',
      profile: {
        ...currentPatient.profile,
        height: resolveNewValue(numHeight, currentPatient.profile?.height),
        initialWeight: resolveNewValue(numInitialWeight, currentPatient.profile?.initialWeight),
        currentWeight: currentPatient.profile?.currentWeight ?? null,
        bodyFatPercentage: currentPatient.profile?.bodyFatPercentage ?? null,
        targetWeight: resolveNewValue(numTargetWeight, currentPatient.profile?.targetWeight),
        targetBodyFat: resolveNewValue(numTargetBodyFat, currentPatient.profile?.targetBodyFat),
        registeredAge: resolveNewValue(numRegisteredAge, currentPatient.profile?.registeredAge),
        notes: finalCleanNotes,
        medicalHistory: input.medicalHistory !== undefined
          ? (Array.isArray(input.medicalHistory) ? input.medicalHistory.filter((s) => typeof s === 'string' && s.trim() !== '') : [])
          : (currentPatient.profile?.medicalHistory || []),
      },
      goal: currentPatient.goal
        ? {
            ...currentPatient.goal,
            initialWeight: resolveNewValue(numInitialWeight, currentPatient.goal.initialWeight),
            initialBodyFat: currentPatient.goal.initialBodyFat,
            targetWeight: resolveNewValue(numTargetWeight, currentPatient.goal.targetWeight),
            targetBodyFat: resolveNewValue(numTargetBodyFat, currentPatient.goal.targetBodyFat),
            mainMotivation: finalCleanNotes || currentPatient.goal.mainMotivation || '健康的な減量と習慣化',
          }
        : undefined,
    };

    // ローカルストレージを同期
    const existingList = readLocal<Patient[]>(STORAGE_KEYS.PATIENTS, [defaultPatient]);
    const updatedList = existingList.map((p) => (p.id === input.id ? updatedPatient : p));
    if (!updatedList.some((p) => p.id === input.id)) {
      updatedList.unshift(updatedPatient);
    }
    writeLocal(STORAGE_KEYS.PATIENTS, updatedList);

    return updatedPatient;
  },

  /**
   * 患者ステータス更新（継続中 / 終了済み / 休止中）
   * データを削除せず status カラムのみを安全に更新
   */
  async updatePatientStatus(
    patientId: string,
    status: 'active' | 'graduated' | 'paused'
  ): Promise<Patient> {
    if (!patientId || typeof patientId !== 'string' || !patientId.trim()) {
      throw new Error('患者IDが指定されていません。');
    }
    if (status !== 'active' && status !== 'graduated' && status !== 'paused') {
      throw new Error('無効なステータスが指定されました。');
    }

    const currentPatient = await this.getPatientById(patientId);
    if (!currentPatient) {
      throw new Error(`更新対象の患者（ID: ${patientId}）が見つかりません。`);
    }

    if (isProductionEnvironment() && !this.isSupabaseConnected()) {
      throw new Error(
        '本番環境ではSupabaseデータベースへの接続設定が必須です。ローカル保存は許可されていません。'
      );
    }

    if (
      this.isSupabaseConnected() &&
      isUUID(patientId) &&
      (await this.checkPatientExistsInSupabase(patientId))
    ) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        const staffSession = await authService.requireStaffEditorSession();
        const { data: updatedRows, error: statusError } = await client
          .from('patients')
          .update({
            status,
            updated_at: new Date().toISOString(),
          })
          .eq('id', patientId)
          .select('id, status');

        if (statusError) {
          console.error('[dataService] Failed to update patient status:', statusError);
          throw new Error(`患者ステータスの更新に失敗しました: ${statusError.message}`);
        }
        if (!updatedRows || updatedRows.length === 0 || updatedRows[0].status !== status) {
          throw new Error('患者ステータスの更新を確認できませんでした。');
        }

        try {
          await this.logAudit(
            'patients',
            patientId,
            'UPDATE',
            staffSession.name,
            { status: currentPatient.status },
            { status },
            '患者ステータス変更'
          );
        } catch (logErr) {
          console.warn('[dataService] ステータス変更の監査ログ記録に失敗しましたが、本体保存は正常です:', logErr);
        }
      }
    }

    const updatedPatient: Patient = {
      ...currentPatient,
      status,
    };

    const existingList = readLocal<Patient[]>(STORAGE_KEYS.PATIENTS, defaultPatients);
    const updatedList = existingList.map((p) => (p.id === patientId ? updatedPatient : p));
    if (!updatedList.some((p) => p.id === patientId)) {
      updatedList.unshift(updatedPatient);
    }
    writeLocal(STORAGE_KEYS.PATIENTS, updatedList);

    return updatedPatient;
  },

  /**
   * 患者個別削除（指定患者およびその関連データのみを安全に対象削除）
   * 
   * 【安全設計制約】
   * 1. patientId が 'patient-001' の場合は削除を拒否（保護エラーをスロー）
   * 2. 指定された患者IDに紐づくレコード（食事・InBody・相談・目標等）のみを削除
   * 3. 他の患者データ（特に初期基準患者 佐藤 美咲 様）は一切改変・削除しない
   * 4. Supabase接続時はPostgreSQLから個別削除＋監査ログ記録
   * 5. LocalStorage時は該当患者IDのみを各キーからフィルタ除外して保存
   */
  async deletePatient(patientId: string): Promise<{ success: boolean; deletedPatientId: string; message: string }> {
    if (!patientId || typeof patientId !== 'string' || !patientId.trim()) {
      throw new Error('削除対象の患者IDが指定されていません。');
    }

    const targetId = patientId.trim();

    // 既存本番患者 patient-001 の完全保護（削除不可バリデーション）
    if (targetId === 'patient-001') {
      throw new Error('初期基準患者（佐藤 美咲 様 / patient-001）は保護対象のため削除できません。');
    }

    // 削除対象の存在確認
    const existingList = readLocal<Patient[]>(STORAGE_KEYS.PATIENTS, [defaultPatient]);
    const targetPatient = existingList.find((p) => p.id === targetId);
    const targetName = targetPatient?.name || targetId;

    if (this.isSupabaseConnected() && isUUID(targetId) && (await this.checkPatientExistsInSupabase(targetId))) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        // スタッフ編集セッションの事前検証
        const staffSession = await authService.requireStaffEditorSession();

        // 関連テーブルのレコードを安全に個別削除（カスケード削除の有無にかかわらず安全に個別指定）
        try {
          await client.from('consultations').delete().eq('patient_id', targetId);
          await client.from('ai_analyses').delete().eq('patient_id', targetId);
          await client.from('meal_records').delete().eq('patient_id', targetId);
          await client.from('inbody_records').delete().eq('patient_id', targetId);
          await client.from('weekly_goals').delete().eq('patient_id', targetId);
          await client.from('patient_preferences').delete().eq('patient_id', targetId);
          await client.from('patient_profiles').delete().eq('patient_id', targetId);
          await client.from('goals').delete().eq('patient_id', targetId);

          const { error: delErr } = await client.from('patients').delete().eq('id', targetId);
          if (delErr) {
            console.error('[dataService] Failed to delete patient from Supabase:', delErr);
            throw new Error(`患者カルテの削除に失敗しました: ${delErr.message}`);
          }

          // 監査ログ
          this.logAudit('patients', targetId, 'DELETE', staffSession.name, { id: targetId, name: targetName }, undefined);
        } catch (dbErr: any) {
          console.error('[dataService] Supabase delete error:', dbErr);
          throw dbErr;
        }
      }
    }

    // ローカルストレージ側の個別安全削除（該当 patientId のみを除外）
    // 1. 患者一覧
    const updatedPatients = existingList.filter((p) => p.id !== targetId);
    // patient-001 の存在を常時保証
    if (!updatedPatients.some((p) => p.id === 'patient-001')) {
      updatedPatients.push(defaultPatient);
    }
    writeLocal(STORAGE_KEYS.PATIENTS, updatedPatients);

    // 2. 食事記録
    const existingMeals = readLocal<MealRecord[]>(STORAGE_KEYS.MEALS, defaultMealRecords);
    const updatedMeals = existingMeals.filter((m) => m.patientId !== targetId);
    writeLocal(STORAGE_KEYS.MEALS, updatedMeals);

    // 3. InBody記録
    const existingInBody = readLocal<InBodyRecord[]>(STORAGE_KEYS.INBODY, defaultInBodyRecords);
    const updatedInBody = existingInBody.filter((r) => r.patientId !== targetId);
    writeLocal(STORAGE_KEYS.INBODY, updatedInBody);

    // 4. 相談履歴
    const existingConsultations = readLocal<Consultation[]>(STORAGE_KEYS.CONSULTATIONS, defaultConsultations);
    const updatedConsultations = existingConsultations.filter((c) => c.patientId !== targetId);
    writeLocal(STORAGE_KEYS.CONSULTATIONS, updatedConsultations);

    // 5. 週間目標・補足キー
    const weeklyGoalsKey = 'sakura_diet_weekly_goals_v1';
    const existingWeeklyGoals = readLocal<any[]>(weeklyGoalsKey, []);
    if (Array.isArray(existingWeeklyGoals)) {
      writeLocal(weeklyGoalsKey, existingWeeklyGoals.filter((g) => g.patientId !== targetId));
    }

    const bodyMeasurementsKey = 'sakura_diet_body_measurements_v1';
    const existingMeasurements = readLocal<any[]>(bodyMeasurementsKey, []);
    if (Array.isArray(existingMeasurements)) {
      writeLocal(bodyMeasurementsKey, existingMeasurements.filter((m) => m.patientId !== targetId));
    }

    const aiAnalysesKey = 'sakura_diet_ai_analyses_v1';
    const existingAnalyses = readLocal<any[]>(aiAnalysesKey, []);
    if (Array.isArray(existingAnalyses)) {
      writeLocal(aiAnalysesKey, existingAnalyses.filter((a) => a.patientId !== targetId));
    }

    return {
      success: true,
      deletedPatientId: targetId,
      message: `患者「${targetName} 様」（ID: ${targetId}）のカルテおよび関連データを安全に削除しました。`,
    };
  },

  /**
   * 患者基本身体データの登録・更新（単一項目・複数項目の柔軟な保存）
   * - 未入力項目はNULLとし、架空の数値で埋めない
   * - 身長、開始時体重、現在体重、目標体重、体脂肪率、目標体脂肪率の個別更新に対応
   */
  async savePatientBodyMetrics(input: {
    patientId: string;
    height?: number | null;
    initialWeight?: number | null;
    currentWeight?: number | null;
    targetWeight?: number | null;
    bodyFatPercentage?: number | null;
    targetBodyFat?: number | null;
    mainMotivation?: string;
  }): Promise<{ patient: Patient; inBodyRecord?: InBodyRecord; notice?: string }> {
    if (!input.patientId) {
      throw new Error('患者IDが指定されていません。');
    }

    const currentPatient = await this.getPatientById(input.patientId);
    if (!currentPatient) {
      throw new Error('対象の患者データが見つかりません。');
    }

    // 全項目が undefined（未変更・フォームを開いた時点と同じ）の場合は早期リターン
    const hasAnyChange =
      input.height !== undefined ||
      input.initialWeight !== undefined ||
      input.currentWeight !== undefined ||
      input.targetWeight !== undefined ||
      input.bodyFatPercentage !== undefined ||
      input.targetBodyFat !== undefined ||
      input.mainMotivation !== undefined;

    if (!hasAnyChange) {
      return { patient: currentPatient, notice: '変更はありません' };
    }

    // 1. 入力値の厳格なバリデーション（数値の場合のみチェック。null=意図的削除、undefined=維持は許容）
    if (typeof input.height === 'number' && (isNaN(input.height) || input.height <= 0 || input.height > 300)) {
      throw new Error('身長は正の数値（0cm超〜300cm以下）を入力してください。');
    }
    if (typeof input.initialWeight === 'number' && (isNaN(input.initialWeight) || input.initialWeight <= 0 || input.initialWeight > 500)) {
      throw new Error('開始時体重は正の数値（0kg超〜500kg以下）を入力してください。');
    }
    if (typeof input.currentWeight === 'number' && (isNaN(input.currentWeight) || input.currentWeight <= 0 || input.currentWeight > 500)) {
      throw new Error('現在体重は正の数値（0kg超〜500kg以下）を入力してください。');
    }
    if (typeof input.targetWeight === 'number' && (isNaN(input.targetWeight) || input.targetWeight <= 0 || input.targetWeight > 500)) {
      throw new Error('目標体重は正の数値（0kg超〜500kg以下）を入力してください。');
    }
    if (typeof input.bodyFatPercentage === 'number' && (isNaN(input.bodyFatPercentage) || input.bodyFatPercentage < 0 || input.bodyFatPercentage > 100)) {
      throw new Error('体脂肪率は 0% 〜 100% の範囲で入力してください。');
    }
    if (typeof input.targetBodyFat === 'number' && (isNaN(input.targetBodyFat) || input.targetBodyFat < 0 || input.targetBodyFat > 100)) {
      throw new Error('目標体脂肪率は 0% 〜 100% の範囲で入力してください。');
    }

    let createdInBody: InBodyRecord | undefined;
    const savedSteps: string[] = [];

    if (isProductionEnvironment() && !this.isSupabaseConnected()) {
      throw new Error(
        '本番環境ではSupabaseデータベースへの接続設定が必須です。ローカル保存は許可されていません。'
      );
    }

    // 2. Supabase PostgreSQLへの永続化（UUID形式かつSupabase上に実在する患者のみ対象）
    if (this.isSupabaseConnected() && isUUID(input.patientId) && (await this.checkPatientExistsInSupabase(input.patientId))) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        // スタッフ認証セッションおよび編集権限の事前検証
        const staffSession = await authService.requireStaffEditorSession();

        // (a) patient_profiles テーブルの更新または作成
        const { data: existingProf, error: fetchProfErr } = await client
          .from('patient_profiles')
          .select('*')
          .eq('patient_id', input.patientId)
          .maybeSingle();

        if (fetchProfErr) {
          console.error('[dataService] Failed to check existing profile:', fetchProfErr);
          throw new Error(`患者プロファイルの参照に失敗しました: ${fetchProfErr.message}`);
        }

        if (existingProf) {
          const profUpdate: any = {
            updated_at: new Date().toISOString(),
          };
          // - undefined: 既存値を維持（更新ペイロードに含めない）
          // - null: 意図的に未設定化（NULLに更新）
          // - number: その数値に更新
          if (input.height !== undefined) profUpdate.height = input.height;
          if (input.initialWeight !== undefined) profUpdate.initial_weight = input.initialWeight;
          if (input.targetWeight !== undefined) profUpdate.target_weight = input.targetWeight;
          if (input.targetBodyFat !== undefined) profUpdate.target_body_fat = input.targetBodyFat;

          // 現在体重・体脂肪率・目標体重・目標体脂肪率の3状態（undefined:維持, null:未設定, number:数値更新）をnotesメタデータとして安全に永続化
          if (
            input.currentWeight !== undefined ||
            input.bodyFatPercentage !== undefined ||
            input.targetWeight !== undefined ||
            input.targetBodyFat !== undefined
          ) {
            const rawNotes = existingProf.notes || '';
            const nextNotes = embedMetricsInNotes(rawNotes, {
              currentWeight: input.currentWeight,
              bodyFatPercentage: input.bodyFatPercentage,
              targetWeight: input.targetWeight,
              targetBodyFat: input.targetBodyFat,
            });
            profUpdate.notes = nextNotes;
          }

          const { data: updatedProfRows, error: profErr } = await client
            .from('patient_profiles')
            .update(profUpdate)
            .eq('patient_id', input.patientId)
            .select();

          if (profErr) {
            console.error('[dataService] Failed to update patient profile:', profErr);
            throw new Error(`基本身体データ（プロファイル）の更新に失敗しました: ${profErr.message}`);
          }

          if (!updatedProfRows || updatedProfRows.length === 0) {
            throw new Error('患者プロフィールを更新できませんでした。認証状態または権限を確認してください。');
          }

          // 期待値の反映確認（.select()で取得した更新後レコード）
          const updatedProf = updatedProfRows[0];
          if (input.height === null && updatedProf.height !== null) {
            throw new Error('身長の未設定（NULL）保存に失敗しました。DBに値が残っています。');
          }
          if (typeof input.height === 'number' && parseFloat(updatedProf.height) !== input.height) {
            throw new Error('身長の更新値がDBに正しく反映されませんでした。');
          }
          const { meta: updatedMeta } = extractMetricsFromNotes(updatedProf.notes);
          if (input.currentWeight === null && updatedMeta.currentWeight !== null) {
            throw new Error('現在体重の未設定（NULL）保存に失敗しました。');
          }
          if (typeof input.currentWeight === 'number' && updatedMeta.currentWeight !== input.currentWeight) {
            throw new Error('現在体重の更新値がDBに正しく反映されませんでした。');
          }
          if (input.bodyFatPercentage === null && updatedMeta.bodyFatPercentage !== null) {
            throw new Error('体脂肪率の未設定（NULL）保存に失敗しました。');
          }
          if (typeof input.bodyFatPercentage === 'number' && updatedMeta.bodyFatPercentage !== input.bodyFatPercentage) {
            throw new Error('体脂肪率の更新値がDBに正しく反映されませんでした。');
          }
          if (input.targetWeight === null && updatedProf.target_weight !== null) {
            throw new Error('目標体重の未設定（NULL）保存に失敗しました。DBに値が残っています。');
          }
          if (typeof input.targetWeight === 'number' && parseFloat(updatedProf.target_weight) !== input.targetWeight) {
            throw new Error('目標体重の更新値がDBに正しく反映されませんでした。');
          }
          if (input.targetBodyFat === null && updatedProf.target_body_fat !== null) {
            throw new Error('目標体脂肪率の未設定（NULL）保存に失敗しました。DBに値が残っています。');
          }
          if (typeof input.targetBodyFat === 'number' && parseFloat(updatedProf.target_body_fat) !== input.targetBodyFat) {
            throw new Error('目標体脂肪率の更新値がDBに正しく反映されませんでした。');
          }

          // 保存後に患者プロフィールを再取得し、期待する値がDB上に確実に存在することを再確認（二重検証）
          const { data: recheckedProf, error: recheckErr } = await client
            .from('patient_profiles')
            .select('height, initial_weight, target_weight, target_body_fat, notes')
            .eq('patient_id', input.patientId)
            .maybeSingle();

          if (recheckErr || !recheckedProf) {
            throw new Error('保存後の患者プロフィール再取得確認に失敗しました。');
          }
          if (input.height === null && recheckedProf.height !== null) {
            throw new Error('身長の未設定（NULL）反映検証に失敗しました。DBに値が残っています。');
          }
          if (typeof input.height === 'number' && parseFloat(recheckedProf.height) !== input.height) {
            throw new Error('身長の更新値がDBに正しく反映されませんでした。');
          }
          const { meta: recheckedMeta } = extractMetricsFromNotes(recheckedProf.notes);
          if (input.currentWeight === null && recheckedMeta.currentWeight !== null) {
            throw new Error('現在体重の未設定（NULL）反映検証に失敗しました。DBに値が残っています。');
          }
          if (typeof input.currentWeight === 'number' && recheckedMeta.currentWeight !== input.currentWeight) {
            throw new Error('現在体重の更新値がDBに正しく反映されませんでした。');
          }
          if (input.bodyFatPercentage === null && recheckedMeta.bodyFatPercentage !== null) {
            throw new Error('体脂肪率の未設定（NULL）反映検証に失敗しました。DBに値が残っています。');
          }
          if (typeof input.bodyFatPercentage === 'number' && recheckedMeta.bodyFatPercentage !== input.bodyFatPercentage) {
            throw new Error('体脂肪率の更新値がDBに正しく反映されませんでした。');
          }
          if (input.targetWeight === null && recheckedProf.target_weight !== null) {
            throw new Error('目標体重の未設定（NULL）反映検証に失敗しました。DBに値が残っています。');
          }
          if (typeof input.targetWeight === 'number' && parseFloat(recheckedProf.target_weight) !== input.targetWeight) {
            throw new Error('目標体重の更新値がDBに正しく反映されませんでした。');
          }
          if (input.targetBodyFat === null && recheckedProf.target_body_fat !== null) {
            throw new Error('目標体脂肪率の未設定（NULL）反映検証に失敗しました。DBに値が残っています。');
          }
          if (typeof input.targetBodyFat === 'number' && parseFloat(recheckedProf.target_body_fat) !== input.targetBodyFat) {
            throw new Error('目標体脂肪率の更新値がDBに正しく反映されませんでした。');
          }
          if (input.targetWeight === null && recheckedMeta.targetWeight !== null) {
            throw new Error('目標体重メタデータの未設定反映に失敗しました。');
          }
          if (typeof input.targetWeight === 'number' && recheckedMeta.targetWeight !== input.targetWeight) {
            throw new Error('目標体重メタデータの更新値が正しく反映されませんでした。');
          }
          if (input.targetBodyFat === null && recheckedMeta.targetBodyFat !== null) {
            throw new Error('目標体脂肪率メタデータの未設定反映に失敗しました。');
          }
          if (typeof input.targetBodyFat === 'number' && recheckedMeta.targetBodyFat !== input.targetBodyFat) {
            throw new Error('目標体脂肪率メタデータの更新値が正しく反映されませんでした。');
          }

          savedSteps.push('プロファイル（身長・体重基準値）');
        } else if (
          typeof input.height === 'number' ||
          typeof input.initialWeight === 'number' ||
          typeof input.currentWeight === 'number' ||
          typeof input.bodyFatPercentage === 'number' ||
          typeof input.targetWeight === 'number' ||
          typeof input.targetBodyFat === 'number'
        ) {
          // プロファイル未作成の患者に対し、1つでも有効な数値が入力された場合のみ新規作成（すべて未入力・NULLの場合は作成しない）
          const initialNotesWithMeta = embedMetricsInNotes(null, {
            currentWeight: input.currentWeight,
            bodyFatPercentage: input.bodyFatPercentage,
            targetWeight: input.targetWeight,
            targetBodyFat: input.targetBodyFat,
          });
          const { data: insertedProfRows, error: profInsertErr } = await client
            .from('patient_profiles')
            .insert({
              patient_id: input.patientId,
              height: typeof input.height === 'number' ? input.height : null,
              initial_weight: typeof input.initialWeight === 'number' ? input.initialWeight : null,
              target_weight: typeof input.targetWeight === 'number' ? input.targetWeight : null,
              target_body_fat: typeof input.targetBodyFat === 'number' ? input.targetBodyFat : null,
              activity_level: 'light',
              notes: initialNotesWithMeta,
            })
            .select();

          if (profInsertErr) {
            console.error('[dataService] Failed to insert patient profile:', profInsertErr);
            throw new Error(`基本身体データ（プロファイル）の保存に失敗しました: ${profInsertErr.message}`);
          }

          if (!insertedProfRows || insertedProfRows.length === 0) {
            throw new Error('患者プロフィールを新規作成できませんでした。認証状態または権限を確認してください。');
          }

          const insertedProf = insertedProfRows[0];
          if (input.height === null && insertedProf.height !== null) {
            throw new Error('身長の未設定（NULL）保存に失敗しました。');
          }
          if (typeof input.height === 'number' && parseFloat(insertedProf.height) !== input.height) {
            throw new Error('身長の登録値がDBに正しく反映されませんでした。');
          }

          savedSteps.push('プロファイル（身長・体重基準値）');
        }

        // (b) goals テーブルの更新または作成
        let existingGoal: any = null;
        if (
          input.initialWeight !== undefined ||
          input.targetWeight !== undefined ||
          input.targetBodyFat !== undefined ||
          input.mainMotivation !== undefined
        ) {
          const { data: fetchedGoal, error: fetchGoalErr } = await client
            .from('goals')
            .select('*')
            .eq('patient_id', input.patientId)
            .maybeSingle();

          if (fetchGoalErr) {
            console.warn('[dataService] Failed to check existing goal:', fetchGoalErr);
          }
          existingGoal = fetchedGoal;

          if (existingGoal) {
            // 既存のgoalsレコードがある場合は、変更された項目のみ更新（undefinedは維持、nullはNULL化）
            const goalUpdate: any = {
              updated_at: new Date().toISOString(),
            };
            if (input.initialWeight !== undefined) goalUpdate.initial_weight = input.initialWeight;
            // 注意: goals.initial_body_fat はプログラム開始時基準値であり、DB NOT NULL制約があるため絶対にNULL化しない。
            // また現在の体脂肪率(bodyFatPercentage)で勝手に上書きしない（初期値と現在値・目標値を混同しない）
            if (input.targetWeight !== undefined) goalUpdate.target_weight = input.targetWeight;
            if (input.targetBodyFat !== undefined) goalUpdate.target_body_fat = input.targetBodyFat;
            if (input.mainMotivation !== undefined) goalUpdate.main_motivation = input.mainMotivation.trim();

            let { data: updatedGoalRows, error: goalErr } = await client
              .from('goals')
              .update(goalUpdate)
              .eq('patient_id', input.patientId)
              .select();

            // goalsテーブルのNOT NULL制約フォールバック
            if (goalErr && goalErr.message && goalErr.message.includes('not-null')) {
              console.warn('[dataService] goals table NOT NULL constraint on savePatientBodyMetrics, applying safe fallback:', goalErr.message);
              const safeGoalUpdate = { ...goalUpdate };
              if (safeGoalUpdate.target_weight === null) delete safeGoalUpdate.target_weight;
              if (safeGoalUpdate.target_body_fat === null) delete safeGoalUpdate.target_body_fat;
              if (safeGoalUpdate.initial_weight === null) delete safeGoalUpdate.initial_weight;

              if (Object.keys(safeGoalUpdate).length > 1) {
                const retry = await client
                  .from('goals')
                  .update(safeGoalUpdate)
                  .eq('patient_id', input.patientId)
                  .select();
                goalErr = retry.error;
                updatedGoalRows = retry.data;
              } else {
                goalErr = null;
                updatedGoalRows = [existingGoal];
              }
            }

            if (goalErr) {
              console.error('[dataService] Failed to update goal from body metrics:', goalErr);
              const prefix = savedSteps.length > 0 ? `【${savedSteps.join('、')}】は更新されましたが、` : '';
              throw new Error(`${prefix}目標設定の更新に失敗しました: ${goalErr.message}`);
            }

            if (!updatedGoalRows || updatedGoalRows.length === 0) {
              const prefix = savedSteps.length > 0 ? `【${savedSteps.join('、')}】は更新されましたが、` : '';
              throw new Error(`${prefix}目標設定を更新できませんでした。認証状態または権限を確認してください。`);
            }
            savedSteps.push('目標設定（目標体重・体脂肪率）');
          } else {
            // goals が存在しない場合：
            // 「体脂肪率だけ」や不完全な入力の場合は goals INSERT を実行しない（NOT NULL制約エラー防止）
            // 完全な目標設定（initial_weight, target_weight, target_body_fat がすべて正の数値）が揃っている場合のみ新規作成
            const resolvedInitialWeight =
              typeof input.initialWeight === 'number'
                ? input.initialWeight
                : input.initialWeight === null
                ? null
                : existingProf?.initial_weight != null && !isNaN(parseFloat(existingProf.initial_weight))
                ? parseFloat(existingProf.initial_weight)
                : currentPatient.profile?.initialWeight != null
                ? currentPatient.profile.initialWeight
                : null;

            const resolvedTargetWeight =
              typeof input.targetWeight === 'number'
                ? input.targetWeight
                : input.targetWeight === null
                ? null
                : existingProf?.target_weight != null && !isNaN(parseFloat(existingProf.target_weight))
                ? parseFloat(existingProf.target_weight)
                : currentPatient.profile?.targetWeight != null
                ? currentPatient.profile.targetWeight
                : null;

            const resolvedTargetBodyFat =
              typeof input.targetBodyFat === 'number'
                ? input.targetBodyFat
                : input.targetBodyFat === null
                ? null
                : existingProf?.target_body_fat != null && !isNaN(parseFloat(existingProf.target_body_fat))
                ? parseFloat(existingProf.target_body_fat)
                : currentPatient.profile?.targetBodyFat != null
                ? currentPatient.profile.targetBodyFat
                : null;

            const resolvedInitialBodyFat =
              typeof input.bodyFatPercentage === 'number' && input.bodyFatPercentage > 0
                ? input.bodyFatPercentage
                : currentPatient.goal?.initialBodyFat != null && currentPatient.goal.initialBodyFat > 0
                ? currentPatient.goal.initialBodyFat
                : 0;

            if (
              typeof resolvedInitialWeight === 'number' && resolvedInitialWeight > 0 &&
              typeof resolvedTargetWeight === 'number' && resolvedTargetWeight > 0 &&
              typeof resolvedTargetBodyFat === 'number' && resolvedTargetBodyFat > 0
            ) {
              const goalPayload = {
                patient_id: input.patientId,
                initial_weight: resolvedInitialWeight,
                initial_body_fat: resolvedInitialBodyFat,
                target_weight: resolvedTargetWeight,
                target_body_fat: resolvedTargetBodyFat,
                target_daily_calories: 1600,
                target_protein: 75.0,
                target_fat: 35.0,
                target_carbs: 180.0,
                main_motivation: (input.mainMotivation && input.mainMotivation.trim()) || '健康的な減量と習慣化',
              };

              const { data: insertedGoalRows, error: goalInsertErr } = await client
                .from('goals')
                .insert(goalPayload)
                .select();

              if (goalInsertErr) {
                console.error('[dataService] Failed to insert goal from body metrics:', goalInsertErr);
                const prefix = savedSteps.length > 0 ? `【${savedSteps.join('、')}】は更新されましたが、` : '';
                throw new Error(`${prefix}目標設定の保存に失敗しました: ${goalInsertErr.message}`);
              }

              if (!insertedGoalRows || insertedGoalRows.length === 0) {
                const prefix = savedSteps.length > 0 ? `【${savedSteps.join('、')}】は更新されましたが、` : '';
                throw new Error(`${prefix}目標設定を作成できませんでした。認証状態または権限を確認してください。`);
              }
              savedSteps.push('目標設定（目標体重・体脂肪率）');
            } else {
              console.info(
                '[dataService] 目標設定の必須項目（開始時体重・目標体重・目標体脂肪率）が揃っていないため、goals レコードの新規作成はスキップしました。'
              );
            }
          }
        }

        // (c) inbody_records テーブルへの現在体重・体脂肪率の安全な記録
        // 過去のInBody測定記録は改変・削除・上書きせず、有効な測定値が入力された場合のみ新規レコードを追記
        // ※現在体重・体脂肪率を空欄（未設定: null）に設定した場合、既存レコードの削除・変更は一切行わない
        if (
          typeof input.currentWeight === 'number' ||
          (typeof input.bodyFatPercentage === 'number' && input.currentWeight !== null)
        ) {
          let fallbackWeight: number | null = null;
          let fallbackBodyFat: number | null = null;

          // 過去のInBodyレコードから最新の有効値（非NULL数値）を安全に検索
          const { data: recentInBodyList, error: inBodyFetchErr } = await client
            .from('inbody_records')
            .select('weight, body_fat_percentage, measured_at')
            .eq('patient_id', input.patientId)
            .order('measured_at', { ascending: false })
            .limit(20);

          if (inBodyFetchErr) {
            console.warn('[dataService] Failed to query existing inbody records for fallback:', inBodyFetchErr);
          }

          if (recentInBodyList && recentInBodyList.length > 0) {
            const recWithWeight = recentInBodyList.find(
              (r: any) => r.weight !== null && r.weight !== undefined && !isNaN(parseFloat(r.weight))
            );
            if (recWithWeight) {
              fallbackWeight = parseFloat(recWithWeight.weight);
            }

            const recWithBodyFat = recentInBodyList.find(
              (r: any) => r.body_fat_percentage !== null && r.body_fat_percentage !== undefined && !isNaN(parseFloat(r.body_fat_percentage))
            );
            if (recWithBodyFat) {
              fallbackBodyFat = parseFloat(recWithBodyFat.body_fat_percentage);
            }
          }

          // 体重の優先探索:
          // 現在体重に数値が入っていれば最優先
          // 体脂肪率だけ入力された場合は以下の優先順位で有効な体重を探索：
          // ① 最新の既存InBody記録の有効なweight
          // ② patient_profiles.initial_weight（有効数値）
          // ③ goals.initial_weight（有効数値）
          // ④ 入力された開始時体重（有効数値）
          let resolvedWeight: number | null = null;
          if (typeof input.currentWeight === 'number') {
            resolvedWeight = input.currentWeight;
          } else if (input.currentWeight === undefined) {
            if (fallbackWeight !== null) {
              resolvedWeight = fallbackWeight;
            } else if (existingProf?.initial_weight != null && !isNaN(parseFloat(existingProf.initial_weight))) {
              resolvedWeight = parseFloat(existingProf.initial_weight);
            } else if (currentPatient.profile?.initialWeight != null) {
              resolvedWeight = currentPatient.profile.initialWeight;
            } else if (existingGoal?.initial_weight != null && !isNaN(parseFloat(existingGoal.initial_weight))) {
              resolvedWeight = parseFloat(existingGoal.initial_weight);
            } else if (currentPatient.goal?.initialWeight != null) {
              resolvedWeight = currentPatient.goal.initialWeight;
            } else if (typeof input.initialWeight === 'number') {
              resolvedWeight = input.initialWeight;
            }
          }

          // 体脂肪率のフォールバック解決
          let finalBodyFat: number | null = null;
          if (typeof input.bodyFatPercentage === 'number') {
            finalBodyFat = input.bodyFatPercentage;
          } else if (input.bodyFatPercentage === null) {
            finalBodyFat = null;
          } else if (fallbackBodyFat !== null) {
            finalBodyFat = fallbackBodyFat;
          }

          // 有効な体重が見つかった場合のみ新規InBodyレコードを作成
          if (resolvedWeight !== null && !isNaN(resolvedWeight)) {
            const measuredAtStr = new Date().toISOString();
            const { data: insertedInBodyRows, error: inBodyErr } = await client
              .from('inbody_records')
              .insert({
                patient_id: input.patientId,
                measured_at: measuredAtStr,
                record_type: 'measured',
                measurement_condition: 'カルテ基本身体データ更新',
                weight: resolvedWeight,
                body_fat_percentage: finalBodyFat,
              })
              .select();

            if (inBodyErr) {
              console.error('[dataService] Failed to insert inbody record from body metrics:', inBodyErr);
              const prefix = savedSteps.length > 0 ? `【${savedSteps.join('、')}】は更新されましたが、` : '';
              throw new Error(`${prefix}現在体重・体脂肪率の保存に失敗しました: ${inBodyErr.message}`);
            }

            if (!insertedInBodyRows || insertedInBodyRows.length === 0) {
              const prefix = savedSteps.length > 0 ? `【${savedSteps.join('、')}】は更新されましたが、` : '';
              throw new Error(`${prefix}現在体重・体脂肪率の保存レコードを確認できませんでした。認証状態または権限を確認してください。`);
            }

            const newInBody = insertedInBodyRows?.[0];
            if (newInBody) {
              createdInBody = {
                id: newInBody.id,
                patientId: newInBody.patient_id,
                measuredAt: newInBody.measured_at,
                recordType: newInBody.record_type,
                measurementCondition: newInBody.measurement_condition,
                weight: newInBody.weight !== null ? parseFloat(newInBody.weight) : undefined,
                bodyFatPercentage: newInBody.body_fat_percentage !== null ? parseFloat(newInBody.body_fat_percentage) : undefined,
                editHistory: newInBody.edit_history || [],
              };
            }
            savedSteps.push('現在体重・体脂肪率（InBody測定値）');
          } else {
            console.info(
              '[dataService] 有効な体重データ（最新InBody・プロファイル・目標・開始時体重）が存在しないため、InBody測定記録の作成は安全にスキップしました。'
            );
          }
        }

        await this.logAudit('patient_profiles', input.patientId, 'UPDATE', staffSession.name, undefined, input);
      }
    }

    // 3. ローカルステート・キャッシュ同期
    const resolveNewValue = (newVal: number | null | undefined, currentVal?: number | null) => {
      if (newVal === null) return null; // 意図的未設定（NULL）
      if (newVal !== undefined) return newVal; // 新しい数値
      return currentVal ?? null; // 変更なし（既存値を維持）
    };

    const cleanExistingNotes = extractMetricsFromNotes(currentPatient.profile?.notes).cleanNotes;

    const updatedProfile: PatientProfile = {
      ...currentPatient.profile,
      height: resolveNewValue(input.height, currentPatient.profile?.height),
      initialWeight: resolveNewValue(input.initialWeight, currentPatient.profile?.initialWeight),
      currentWeight: resolveNewValue(input.currentWeight, currentPatient.profile?.currentWeight),
      bodyFatPercentage: resolveNewValue(input.bodyFatPercentage, currentPatient.profile?.bodyFatPercentage),
      targetWeight: resolveNewValue(input.targetWeight, currentPatient.profile?.targetWeight),
      targetBodyFat: resolveNewValue(input.targetBodyFat, currentPatient.profile?.targetBodyFat),
      notes: cleanExistingNotes,
    };

    const updatedPatient: Patient = {
      ...currentPatient,
      profile: updatedProfile,
      goal: currentPatient.goal
        ? {
            ...currentPatient.goal,
            initialWeight: resolveNewValue(input.initialWeight, currentPatient.goal.initialWeight),
            initialBodyFat: currentPatient.goal.initialBodyFat,
            targetWeight: resolveNewValue(input.targetWeight, currentPatient.goal.targetWeight),
            targetBodyFat: resolveNewValue(input.targetBodyFat, currentPatient.goal.targetBodyFat),
            mainMotivation: input.mainMotivation !== undefined ? input.mainMotivation.trim() : (currentPatient.goal.mainMotivation || ''),
          }
        : undefined, // goalsがない患者に不完全なダミーgoalを作らない
    };

    // ローカルストレージ同期
    const existingList = readLocal<Patient[]>(STORAGE_KEYS.PATIENTS, [defaultPatient]);
    const updatedList = existingList.map((p) => (p.id === input.patientId ? updatedPatient : p));
    writeLocal(STORAGE_KEYS.PATIENTS, updatedList);

    if (createdInBody) {
      const localInBody = readLocal<InBodyRecord[]>(STORAGE_KEYS.INBODY, defaultInBodyRecords);
      writeLocal(STORAGE_KEYS.INBODY, [...localInBody, createdInBody]);
    } else if (!this.isSupabaseConnected() && (typeof input.currentWeight === 'number' || (typeof input.bodyFatPercentage === 'number' && input.currentWeight !== null))) {
      const localInBody = readLocal<InBodyRecord[]>(STORAGE_KEYS.INBODY, defaultInBodyRecords);
      const patientRecords = localInBody
        .filter((r) => r.patientId === input.patientId)
        .sort((a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime());
      
      const fallbackWeight = patientRecords.find((r) => r.weight != null)?.weight ?? (typeof input.initialWeight === 'number' ? input.initialWeight : currentPatient.profile?.initialWeight);
      const fallbackBodyFat = patientRecords.find((r) => r.bodyFatPercentage != null)?.bodyFatPercentage;
      const finalWeight = typeof input.currentWeight === 'number' ? input.currentWeight : fallbackWeight;
      const finalBodyFat = typeof input.bodyFatPercentage === 'number' ? input.bodyFatPercentage : fallbackBodyFat;

      if (finalWeight != null) {
        createdInBody = {
          id: `inbody-${Date.now()}`,
          patientId: input.patientId,
          measuredAt: new Date().toISOString(),
          recordType: 'measured',
          measurementCondition: 'カルテ基本身体データ更新',
          weight: finalWeight,
          bodyFatPercentage: finalBodyFat != null ? finalBodyFat : undefined,
          editHistory: [],
        };
        writeLocal(STORAGE_KEYS.INBODY, [...localInBody, createdInBody]);
      }
    }

    let notice: string | undefined;
    if (typeof input.bodyFatPercentage === 'number' && input.currentWeight === undefined) {
      if (createdInBody) {
        notice = `体脂肪率${input.bodyFatPercentage}%を保存しました`;
      } else {
        notice = '体脂肪率は保存しました。体重が未登録のためInBody測定記録は作成していません。';
      }
    }

    return { patient: updatedPatient, inBodyRecord: createdInBody, notice };
  },

  /**
   * スタッフ確定の個別目標カロリーの登録・更新
   * - goals.target_daily_calories に数値を保存
   * - patient_profiles.notes に詳細メタデータ（CalorieConfirmationMeta）を安全に埋め込み
   * - 両方の保存が成功し、再取得して一致することを検証
   */
  async confirmIndividualCalorieTarget(input: {
    patientId: string;
    targetCalories: number;
    reasonCategory:
      | 'doctor_order'
      | 'health_condition'
      | 'lactation_postpartum'
      | 'individual_plan'
      | 'other';
    reasonDetail: string;
  }): Promise<{ patient: Patient; success: boolean; message: string }> {
    // 1. 認証済みスタッフ確認
    const staffSession = await authService.requireStaffEditorSession();

    // 2. 入力値バリデーション
    if (
      typeof input.targetCalories !== 'number' ||
      isNaN(input.targetCalories) ||
      !isFinite(input.targetCalories) ||
      input.targetCalories <= 0 ||
      input.targetCalories > 10000
    ) {
      throw new Error('目標摂取カロリーには有効な正の数値（kcal）を入力してください。');
    }
    const cleanCalories = Math.round(input.targetCalories);

    // reasonCategory の実行時ホワイトリスト検証（CALORIE_CONFIRMATION_REASONS と照合）
    const validReasonCategories = CALORIE_CONFIRMATION_REASONS.map((r) => r.value);
    if (!validReasonCategories.includes(input.reasonCategory as any)) {
      throw new Error(
        `無効な理由カテゴリです。許可されたカテゴリ（${validReasonCategories.join(', ')}）から選択してください。`
      );
    }

    const cleanReason = (input.reasonDetail || '').trim();
    if (!cleanReason) {
      throw new Error('個別目標の確定理由・留意事項を入力してください。（空欄での確定はできません）');
    }

    const currentPatient = await this.getPatientById(input.patientId);
    if (!currentPatient) {
      throw new Error(`患者データが見つかりません (ID: ${input.patientId})`);
    }

    const nowIso = new Date().toISOString();
    const confirmationMeta: CalorieConfirmationMeta = {
      isConfirmed: true,
      confirmedCalories: cleanCalories,
      reasonCategory: input.reasonCategory,
      reasonDetail: cleanReason,
      confirmedByStaffId: staffSession.userId,
      confirmedByStaffName: staffSession.name,
      confirmedAt: nowIso,
    };

    const isConnected = this.isSupabaseConnected() && isUUID(input.patientId) && (await this.checkPatientExistsInSupabase(input.patientId));
    const client = getSupabaseClient();

    if (isConnected && client) {
      // 3. (a) 既存の目標レコードと更新前のtarget_daily_caloriesをバックアップ（補償処理用）
      const { data: existingGoal, error: fetchGoalErr } = await client
        .from('goals')
        .select('*')
        .eq('patient_id', input.patientId)
        .maybeSingle();

      if (fetchGoalErr) {
        throw new Error(`目標設定(goals)の確認に失敗しました: ${fetchGoalErr.message}`);
      }

      const previousGoalCalories = existingGoal?.target_daily_calories;
      const isExistingGoalRecord = !!existingGoal;

      // goals テーブルを更新または新規作成
      if (isExistingGoalRecord) {
        const { data: updatedGoalRows, error: updateGoalErr } = await client
          .from('goals')
          .update({
            target_daily_calories: cleanCalories,
            updated_at: nowIso,
          })
          .eq('patient_id', input.patientId)
          .select();

        if (updateGoalErr) {
          throw new Error(`目標カロリー(goals)の更新に失敗しました: ${updateGoalErr.message}`);
        }
        if (!updatedGoalRows || updatedGoalRows.length === 0) {
          throw new Error('目標カロリーを更新できませんでした。権限またはセッションを確認してください。');
        }
      } else {
        const { data: insertedGoalRows, error: insertGoalErr } = await client
          .from('goals')
          .insert({
            patient_id: input.patientId,
            initial_weight: currentPatient.profile?.initialWeight ?? 60.0,
            initial_body_fat: 0,
            target_weight: currentPatient.profile?.targetWeight ?? 50.0,
            target_body_fat: currentPatient.profile?.targetBodyFat ?? 20.0,
            target_daily_calories: cleanCalories,
            target_protein: 75.0,
            target_fat: 35.0,
            target_carbs: 180.0,
            main_motivation: currentPatient.profile?.notes || '個別確定目標プログラム',
          })
          .select();

        if (insertGoalErr) {
          throw new Error(`目標設定(goals)の新規作成に失敗しました: ${insertGoalErr.message}`);
        }
        if (!insertedGoalRows || insertedGoalRows.length === 0) {
          throw new Error('目標設定を新規作成できませんでした。');
        }
      }

      // 3. (b) patient_profiles テーブルの notes にメタデータを埋め込み保存
      const { data: existingProf, error: fetchProfErr } = await client
        .from('patient_profiles')
        .select('*')
        .eq('patient_id', input.patientId)
        .maybeSingle();

      if (fetchProfErr || !existingProf) {
        // goalsの更新のみ成功しているため、更新前値への補償ロールバックを試みる
        if (isExistingGoalRecord && previousGoalCalories !== undefined) {
          await client
            .from('goals')
            .update({ target_daily_calories: previousGoalCalories })
            .eq('patient_id', input.patientId);
        }
        throw new Error(
          '患者プロフィールの参照に失敗したため、確定情報の保存を中断しました。（目標数値は元の値へ復旧しました）'
        );
      }

      const nextNotes = embedMetricsInNotes(existingProf.notes, {
        calorieConfirmation: confirmationMeta,
      });

      const { data: updatedProfRows, error: updateProfErr } = await client
        .from('patient_profiles')
        .update({
          notes: nextNotes,
          updated_at: nowIso,
        })
        .eq('patient_id', input.patientId)
        .select();

      if (updateProfErr || !updatedProfRows || updatedProfRows.length === 0) {
        // notes保存失敗時の補償処理（goals を更新前のカロリーに戻す）
        let compensationFailed = false;
        try {
          if (isExistingGoalRecord && previousGoalCalories !== undefined) {
            await client
              .from('goals')
              .update({ target_daily_calories: previousGoalCalories })
              .eq('patient_id', input.patientId);
          }
        } catch (compErr) {
          compensationFailed = true;
          console.error('[dataService] 補償ロールバックに失敗しました:', compErr);
        }

        if (compensationFailed) {
          throw new Error(
            `確定メタデータ保存に失敗し、かつ目標数値の復旧にも失敗しました。不整合が発生している可能性があるため、スタッフ画面から再確認・再保存してください。（詳細: ${updateProfErr?.message || '更新行なし'}）`
          );
        }

        throw new Error(
          `患者プロフィールへの確定メタデータ保存に失敗したため、目標数値を元の状態（${previousGoalCalories ?? '未設定'} kcal）へロールバックしました。もう一度お試しください。`
        );
      }

      // 3. (c) 保存後再取得による突合検証（二重チェック）
      let savedMeta: PatientProfileMetricsMeta | null = null;
      try {
        const { meta } = extractMetricsFromNotes(updatedProfRows[0].notes);
        savedMeta = meta;
      } catch (parseErr) {
        throw new Error(
          '確定情報のDB保存は完了した可能性がありますが、保存結果の確認解析に失敗しました。画面を再読み込みしてカルテ状態を確認してください。'
        );
      }

      if (
        !savedMeta?.calorieConfirmation?.isConfirmed ||
        savedMeta.calorieConfirmation.confirmedCalories !== cleanCalories
      ) {
        throw new Error(
          '保存後のメタデータ照合に失敗しました。確定データが一致しないため、目標変更画面から再度確定を行ってください。'
        );
      }

      // 監査ログ（監査ログ失敗でメイン保存成功を偽装・失敗化させない）
      try {
        await this.logAudit(
          'goals',
          input.patientId,
          'UPDATE',
          staffSession.name,
          previousGoalCalories !== undefined ? { target_daily_calories: previousGoalCalories } : undefined,
          {
            individualConfirmedCalories: cleanCalories,
            reasonCategory: input.reasonCategory,
            reasonDetail: cleanReason,
            confirmedAt: nowIso,
          },
          cleanReason,
          staffSession.userId
        );
      } catch (logErr) {
        console.warn('[dataService] 監査ログの書き込みに失敗しましたが、目標保存は正常です:', logErr);
      }
    }

    // 4. ローカルキャッシュ更新・整合
    const cleanExistingNotes = extractMetricsFromNotes(currentPatient.profile?.notes).cleanNotes;
    const updatedPatient: Patient = {
      ...currentPatient,
      profile: {
        ...currentPatient.profile,
        notes: cleanExistingNotes,
      },
      goal: {
        ...(currentPatient.goal || {
          id: `goal-${Date.now()}`,
          patientId: input.patientId,
          targetPfc: { protein: 75, fat: 35, carbs: 180 },
          mainMotivation: '健康的な減量と習慣化',
          confirmedByStaffId: staffSession.userId,
          confirmedAt: nowIso,
        }),
        targetDailyCalories: cleanCalories,
        calorieConfirmation: confirmationMeta,
      },
    };

    const existingList = readLocal<Patient[]>(STORAGE_KEYS.PATIENTS, [defaultPatient]);
    const updatedList = existingList.map((p) => (p.id === input.patientId ? updatedPatient : p));
    if (!updatedList.some((p) => p.id === input.patientId)) {
      updatedList.unshift(updatedPatient);
    }
    writeLocal(STORAGE_KEYS.PATIENTS, updatedList);

    return {
      patient: updatedPatient,
      success: true,
      message: `個別目標摂取カロリーを ${cleanCalories.toLocaleString()} kcal（スタッフ確認済み）として確定・保存しました。`,
    };
  },

  /**
   * スタッフ確定の個別目標カロリーの解除（標準計算値へのリセット）
   */
  async clearIndividualCalorieTarget(patientId: string): Promise<{
    patient: Patient;
    success: boolean;
    message: string;
  }> {
    const staffSession = await authService.requireStaffEditorSession();
    const currentPatient = await this.getPatientById(patientId);
    if (!currentPatient) {
      throw new Error(`患者データが見つかりません (ID: ${patientId})`);
    }

    const nowIso = new Date().toISOString();
    const isConnected = this.isSupabaseConnected() && isUUID(patientId) && (await this.checkPatientExistsInSupabase(patientId));
    const client = getSupabaseClient();

    if (isConnected && client) {
      // 1. patient_profiles の notes メタデータから calorieConfirmation を null 解除
      const { data: existingProf, error: fetchProfErr } = await client
        .from('patient_profiles')
        .select('*')
        .eq('patient_id', patientId)
        .maybeSingle();

      if (fetchProfErr || !existingProf) {
        throw new Error(`患者プロフィールの参照に失敗したため、解除を中止しました: ${fetchProfErr?.message || 'レコードなし'}`);
      }

      const nextNotes = embedMetricsInNotes(existingProf.notes, {
        calorieConfirmation: null,
      });

      const { data: updatedProfRows, error: profErr } = await client
        .from('patient_profiles')
        .update({
          notes: nextNotes,
          updated_at: nowIso,
        })
        .eq('patient_id', patientId)
        .select();

      if (profErr || !updatedProfRows || updatedProfRows.length === 0) {
        throw new Error(`確定情報の解除に失敗しました: ${profErr?.message || '更新行なし'}`);
      }

      // 2. 解除後のメタデータ照合（nullになっていることを確認）
      const { meta: checkMeta } = extractMetricsFromNotes(updatedProfRows[0].notes);
      if (checkMeta.calorieConfirmation && checkMeta.calorieConfirmation.isConfirmed) {
        throw new Error('解除後のメタデータ検証に失敗しました。確定状態が残存しています。');
      }

      try {
        await this.logAudit('goals', patientId, 'UPDATE', staffSession.name, undefined, {
          clearedIndividualCalorieTarget: true,
        });
      } catch (logErr) {
        console.warn('[dataService] 解除監査ログの書き込みに失敗しましたが、解除は正常です:', logErr);
      }
    }

    const cleanExistingNotes = extractMetricsFromNotes(currentPatient.profile?.notes).cleanNotes;
    const updatedPatient: Patient = {
      ...currentPatient,
      profile: {
        ...currentPatient.profile,
        notes: cleanExistingNotes,
      },
      goal: currentPatient.goal
        ? {
            ...currentPatient.goal,
            calorieConfirmation: null,
          }
        : undefined,
    };

    const existingList = readLocal<Patient[]>(STORAGE_KEYS.PATIENTS, [defaultPatient]);
    const updatedList = existingList.map((p) => (p.id === patientId ? updatedPatient : p));
    writeLocal(STORAGE_KEYS.PATIENTS, updatedList);

    return {
      patient: updatedPatient,
      success: true,
      message: '個別目標カロリーの確定を解除し、標準計算値（参考値）へ戻しました。',
    };
  },

  /**
   * スタッフによる肥満遺伝子検査情報の登録・更新・解除
   * patient_profiles.notes 内のメタデータに安全に保持（DBスキーマ・カラム変更なし）
   */
  async saveGeneticTestRecord(
    patientId: string,
    geneticData: GeneticTestMeta | null
  ): Promise<{ patient: Patient; success: boolean; message: string }> {
    const staffSession = await authService.requireStaffEditorSession();
    const currentPatient = await this.getPatientById(patientId);
    if (!currentPatient) {
      throw new Error(`患者データが見つかりません (ID: ${patientId})`);
    }

    const nowIso = new Date().toISOString();
    let cleanGeneticMeta: GeneticTestMeta | null = null;

    if (geneticData && geneticData.status !== 'untested') {
      cleanGeneticMeta = {
        status: geneticData.status,
        type: geneticData.type || undefined,
        testDate: geneticData.testDate?.trim() || undefined,
        testedGene: geneticData.testedGene?.trim() || undefined,
        notes: geneticData.notes?.trim() || undefined,
        registeredAt: nowIso,
        registeredByStaffName: staffSession.name,
      };
    } else {
      // 未検査設定（初期化）
      cleanGeneticMeta = {
        status: 'untested',
        registeredAt: nowIso,
        registeredByStaffName: staffSession.name,
      };
    }

    const isConnected = this.isSupabaseConnected() && isUUID(patientId) && (await this.checkPatientExistsInSupabase(patientId));
    const client = getSupabaseClient();

    if (isConnected && client) {
      const { data: existingProf, error: fetchProfErr } = await client
        .from('patient_profiles')
        .select('*')
        .eq('patient_id', patientId)
        .maybeSingle();

      if (fetchProfErr || !existingProf) {
        throw new Error(
          `患者プロフィールの参照に失敗したため、遺伝子検査情報の保存を中止しました: ${fetchProfErr?.message || 'レコードなし'}`
        );
      }

      const nextNotes = embedMetricsInNotes(existingProf.notes, {
        geneticTest: cleanGeneticMeta,
      });

      const { data: updatedProfRows, error: profErr } = await client
        .from('patient_profiles')
        .update({
          notes: nextNotes,
          updated_at: nowIso,
        })
        .eq('patient_id', patientId)
        .select();

      if (profErr || !updatedProfRows || updatedProfRows.length === 0) {
        throw new Error(`遺伝子検査情報の保存に失敗しました: ${profErr?.message || '更新行なし'}`);
      }

      // 保存後検証
      const { meta: checkMeta } = extractMetricsFromNotes(updatedProfRows[0].notes);
      if (cleanGeneticMeta?.status === 'tested' && checkMeta.geneticTest?.status !== 'tested') {
        throw new Error('保存後のメタデータ照合に失敗しました。');
      }

      try {
        await this.logAudit('patient_profiles', patientId, 'UPDATE', staffSession.name, undefined, {
          geneticTestStatus: cleanGeneticMeta?.status,
          geneticType: cleanGeneticMeta?.type,
        });
      } catch (logErr) {
        console.warn('[dataService] 遺伝子検査登録の監査ログ記録に失敗しましたが、本体保存は正常です:', logErr);
      }
    }

    const cleanExistingNotes = extractMetricsFromNotes(currentPatient.profile?.notes).cleanNotes;
    const updatedPatient: Patient = {
      ...currentPatient,
      profile: {
        ...currentPatient.profile,
        notes: cleanExistingNotes,
        geneticTest: cleanGeneticMeta,
      },
    };

    const existingList = readLocal<Patient[]>(STORAGE_KEYS.PATIENTS, [defaultPatient]);
    const updatedList = existingList.map((p) => (p.id === patientId ? updatedPatient : p));
    if (!updatedList.some((p) => p.id === patientId)) {
      updatedList.unshift(updatedPatient);
    }
    writeLocal(STORAGE_KEYS.PATIENTS, updatedList);

    return {
      patient: updatedPatient,
      success: true,
      message:
        cleanGeneticMeta?.status === 'tested'
          ? '肥満遺伝子検査情報をカルテに登録・保存しました。'
          : '遺伝子検査情報を更新しました。',
    };
  },

  /**
   * スタッフの指導記録（履歴）を追加保存
   * patient_profiles.notes 内のメタタグに安全に追加（既存メモ・他メタデータは完全保持）
   */
  async saveGuidanceRecord(
    patientId: string,
    content: string
  ): Promise<{ patient: Patient; record: GuidanceRecordItem; success: boolean; message: string }> {
    const trimmedContent = content.trim();
    if (!trimmedContent) {
      throw new Error('指導記録の内容を入力してください。');
    }

    const staffSession = await authService.requireStaffEditorSession();
    const currentPatient = await this.getPatientById(patientId);
    if (!currentPatient) {
      throw new Error(`患者データが見つかりません (ID: ${patientId})`);
    }

    const nowIso = new Date().toISOString();
    const newRecord: GuidanceRecordItem = {
      id: `guidance-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      recordedAt: nowIso,
      recordedBy: staffSession.name || '院長 桜井',
      content: trimmedContent,
    };

    const existingRecords = Array.isArray(currentPatient.profile?.guidanceRecords)
      ? currentPatient.profile.guidanceRecords
      : [];
    const nextRecords: GuidanceRecordItem[] = [newRecord, ...existingRecords];

    const fallbackMeta: PatientProfileMetricsMeta = {
      currentWeight: currentPatient.profile?.currentWeight,
      bodyFatPercentage: currentPatient.profile?.bodyFatPercentage,
      targetWeight: currentPatient.profile?.targetWeight,
      targetBodyFat: currentPatient.profile?.targetBodyFat,
      registeredAge: currentPatient.profile?.registeredAge,
      calorieConfirmation: currentPatient.goal?.calorieConfirmation,
      geneticTest: currentPatient.profile?.geneticTest,
      guidanceRecords: existingRecords,
      nextGuidancePolicy: currentPatient.profile?.nextGuidancePolicy,
    };

    const isConnected =
      this.isSupabaseConnected() &&
      isUUID(patientId) &&
      (await this.checkPatientExistsInSupabase(patientId));
    const client = getSupabaseClient() || supabase;

    if (isConnected && client) {
      const { data: existingProf, error: fetchProfErr } = await client
        .from('patient_profiles')
        .select('*')
        .eq('patient_id', patientId)
        .maybeSingle();

      if (fetchProfErr) {
        throw new Error(`患者プロファイルの参照に失敗しました: ${fetchProfErr.message}`);
      }

      if (existingProf) {
        const nextNotes = embedMetricsInNotes(
          existingProf.notes,
          { guidanceRecords: nextRecords },
          fallbackMeta
        );
        const { data: updatedProfRows, error: profErr } = await client
          .from('patient_profiles')
          .update({
            notes: nextNotes,
            updated_at: nowIso,
          })
          .eq('patient_id', patientId)
          .select();

        if (profErr || !updatedProfRows || updatedProfRows.length === 0) {
          throw new Error(`指導記録の保存に失敗しました: ${profErr?.message || '更新行なし'}`);
        }

        const { meta: checkMeta } = extractMetricsFromNotes(updatedProfRows[0].notes);
        if (!Array.isArray(checkMeta.guidanceRecords) || !checkMeta.guidanceRecords.some((r) => r.id === newRecord.id)) {
          throw new Error('保存後の指導記録照合に失敗しました。');
        }
      } else {
        const cleanNotes = extractMetricsFromNotes(currentPatient.profile?.notes).cleanNotes;
        const nextNotes = embedMetricsInNotes(
          cleanNotes,
          { guidanceRecords: nextRecords },
          fallbackMeta
        );
        const { data: insertedProfRows, error: profInsertErr } = await client
          .from('patient_profiles')
          .insert({
            patient_id: patientId,
            activity_level: 'light',
            notes: nextNotes,
            medical_history: Array.isArray(currentPatient.profile?.medicalHistory)
              ? currentPatient.profile.medicalHistory
              : [],
          })
          .select();

        if (profInsertErr || !insertedProfRows || insertedProfRows.length === 0) {
          throw new Error(`指導記録の保存に失敗しました: ${profInsertErr?.message || '作成行なし'}`);
        }
      }

      try {
        await this.logAudit('patient_profiles', patientId, 'UPDATE', staffSession.name, undefined, {
          guidanceRecordId: newRecord.id,
        });
      } catch (logErr) {
        console.warn('[dataService] 指導記録の監査ログ記録に失敗しましたが、本体保存は正常です:', logErr);
      }
    }

    const cleanExistingNotes = extractMetricsFromNotes(currentPatient.profile?.notes).cleanNotes;
    const updatedPatient: Patient = {
      ...currentPatient,
      profile: {
        ...currentPatient.profile,
        notes: cleanExistingNotes,
        guidanceRecords: nextRecords,
      },
    };

    const existingList = readLocal<Patient[]>(STORAGE_KEYS.PATIENTS, [defaultPatient]);
    const updatedList = existingList.map((p) => (p.id === patientId ? updatedPatient : p));
    if (!updatedList.some((p) => p.id === patientId)) {
      updatedList.unshift(updatedPatient);
    }
    writeLocal(STORAGE_KEYS.PATIENTS, updatedList);

    return {
      patient: updatedPatient,
      record: newRecord,
      success: true,
      message: 'スタッフの指導記録を保存しました。',
    };
  },

  /**
   * 次回の指導方針を保存・更新
   * patient_profiles.notes 内のメタタグに安全に保持（既存メモ・他メタデータは完全保持）
   */
  async saveNextGuidancePolicy(
    patientId: string,
    content: string
  ): Promise<{ patient: Patient; policy: NextGuidancePolicyMeta | null; success: boolean; message: string }> {
    const staffSession = await authService.requireStaffEditorSession();
    const currentPatient = await this.getPatientById(patientId);
    if (!currentPatient) {
      throw new Error(`患者データが見つかりません (ID: ${patientId})`);
    }

    const nowIso = new Date().toISOString();
    const trimmedContent = content.trim();
    const nextPolicy: NextGuidancePolicyMeta | null = trimmedContent
      ? {
          content: trimmedContent,
          updatedAt: nowIso,
          updatedBy: staffSession.name || '院長 桜井',
        }
      : null;

    const fallbackMeta: PatientProfileMetricsMeta = {
      currentWeight: currentPatient.profile?.currentWeight,
      bodyFatPercentage: currentPatient.profile?.bodyFatPercentage,
      targetWeight: currentPatient.profile?.targetWeight,
      targetBodyFat: currentPatient.profile?.targetBodyFat,
      registeredAge: currentPatient.profile?.registeredAge,
      calorieConfirmation: currentPatient.goal?.calorieConfirmation,
      geneticTest: currentPatient.profile?.geneticTest,
      guidanceRecords: currentPatient.profile?.guidanceRecords,
      nextGuidancePolicy: currentPatient.profile?.nextGuidancePolicy,
    };

    const isConnected =
      this.isSupabaseConnected() &&
      isUUID(patientId) &&
      (await this.checkPatientExistsInSupabase(patientId));
    const client = getSupabaseClient() || supabase;

    if (isConnected && client) {
      const { data: existingProf, error: fetchProfErr } = await client
        .from('patient_profiles')
        .select('*')
        .eq('patient_id', patientId)
        .maybeSingle();

      if (fetchProfErr) {
        throw new Error(`患者プロファイルの参照に失敗しました: ${fetchProfErr.message}`);
      }

      if (existingProf) {
        const nextNotes = embedMetricsInNotes(
          existingProf.notes,
          { nextGuidancePolicy: nextPolicy },
          fallbackMeta
        );
        const { data: updatedProfRows, error: profErr } = await client
          .from('patient_profiles')
          .update({
            notes: nextNotes,
            updated_at: nowIso,
          })
          .eq('patient_id', patientId)
          .select();

        if (profErr || !updatedProfRows || updatedProfRows.length === 0) {
          throw new Error(`次回の指導方針の保存に失敗しました: ${profErr?.message || '更新行なし'}`);
        }
      } else {
        const cleanNotes = extractMetricsFromNotes(currentPatient.profile?.notes).cleanNotes;
        const nextNotes = embedMetricsInNotes(
          cleanNotes,
          { nextGuidancePolicy: nextPolicy },
          fallbackMeta
        );
        const { data: insertedProfRows, error: profInsertErr } = await client
          .from('patient_profiles')
          .insert({
            patient_id: patientId,
            activity_level: 'light',
            notes: nextNotes,
            medical_history: Array.isArray(currentPatient.profile?.medicalHistory)
              ? currentPatient.profile.medicalHistory
              : [],
          })
          .select();

        if (profInsertErr || !insertedProfRows || insertedProfRows.length === 0) {
          throw new Error(`次回の指導方針の保存に失敗しました: ${profInsertErr?.message || '作成行なし'}`);
        }
      }

      try {
        await this.logAudit('patient_profiles', patientId, 'UPDATE', staffSession.name, undefined, {
          nextGuidancePolicyUpdatedAt: nowIso,
        });
      } catch (logErr) {
        console.warn('[dataService] 次回の指導方針の監査ログ記録に失敗しましたが、本体保存は正常です:', logErr);
      }
    }

    const cleanExistingNotes = extractMetricsFromNotes(currentPatient.profile?.notes).cleanNotes;
    const updatedPatient: Patient = {
      ...currentPatient,
      profile: {
        ...currentPatient.profile,
        notes: cleanExistingNotes,
        nextGuidancePolicy: nextPolicy,
      },
    };

    const existingList = readLocal<Patient[]>(STORAGE_KEYS.PATIENTS, [defaultPatient]);
    const updatedList = existingList.map((p) => (p.id === patientId ? updatedPatient : p));
    if (!updatedList.some((p) => p.id === patientId)) {
      updatedList.unshift(updatedPatient);
    }
    writeLocal(STORAGE_KEYS.PATIENTS, updatedList);

    return {
      patient: updatedPatient,
      policy: nextPolicy,
      success: true,
      message: nextPolicy ? '次回の指導方針を保存しました。' : '次回の指導方針をクリアしました。',
    };
  },

  /**
   * 単一患者取得
   */
  async getPatientById(id: string): Promise<Patient | undefined> {
    const list = await this.getPatients();
    return list.find((p) => p.id === id) || (id === defaultPatient.id ? defaultPatient : id === testPatient.id ? testPatient : undefined);
  },

  /**
   * 食事記録一覧取得
   */
  async getMealRecords(patientId: string = 'patient-001'): Promise<MealRecord[]> {
    const client = getSupabaseClient() || supabase;
    if (this.isSupabaseConnected() && client && isUUID(patientId)) {
      try {
        const { data, error } = await client
          .from('meal_records')
          .select('*')
          .eq('patient_id', patientId)
          .order('meal_date', { ascending: false });

        if (!error && data) {
          const mapped: MealRecord[] = data.map((d: any) => ({
            id: d.id,
            patientId: d.patient_id,
            mealDate: d.meal_date,
            mealType: d.meal_type,
            mealName: d.meal_name,
            calories: d.calories,
            protein: parseFloat(d.protein),
            fat: parseFloat(d.fat),
            carbs: parseFloat(d.carbs),
            description: d.description,
            createdAt: d.meal_time || '12:00',
            status: d.status,
            staffCorrection: d.staff_correction,
          }));
          // 他の患者のキャッシュを消さずに当患者分をマージ更新（0件になった場合も古いキャッシュを消去して復活を防止）
          const allCurrent = readLocal<MealRecord[]>(STORAGE_KEYS.MEALS, defaultMealRecords);
          const others = allCurrent.filter((m) => m.patientId !== patientId);
          writeLocal(STORAGE_KEYS.MEALS, [...mapped, ...others]);
          return mapped;
        }
      } catch (e) {
        console.warn('[dataService] Supabase fetch meals error, fallback to local:', e);
      }
    }

    const localMeals = readLocal<MealRecord[]>(STORAGE_KEYS.MEALS, defaultMealRecords);
    return localMeals.filter((m) => m.patientId === patientId);
  },

  /**
   * 全患者の食事記録一覧取得（スタッフ運用ダッシュボード用）
   */
  async getAllMealRecords(): Promise<MealRecord[]> {
    const client = getSupabaseClient() || supabase;
    if (this.isSupabaseConnected() && client) {
      try {
        const { data, error } = await client
          .from('meal_records')
          .select('*')
          .order('meal_date', { ascending: false });

        if (!error && data) {
          const mapped: MealRecord[] = data.map((d: any) => ({
            id: d.id,
            patientId: d.patient_id,
            mealDate: d.meal_date,
            mealType: d.meal_type,
            mealName: d.meal_name,
            calories: d.calories,
            protein: parseFloat(d.protein),
            fat: parseFloat(d.fat),
            carbs: parseFloat(d.carbs),
            description: d.description,
            createdAt: d.meal_time || '12:00',
            status: d.status,
            staffCorrection: d.staff_correction,
          }));
          const localMeals = readLocal<MealRecord[]>(STORAGE_KEYS.MEALS, defaultMealRecords);
          const nonSupabaseLocal = localMeals.filter((m) => !isUUID(m.patientId));
          return [...mapped, ...nonSupabaseLocal];
        }
      } catch (e) {
        console.warn('[dataService] Supabase fetch all meals error, fallback to local:', e);
      }
    }

    return readLocal<MealRecord[]>(STORAGE_KEYS.MEALS, defaultMealRecords);
  },

  /**
   * 食事記録の追加（Supabaseファースト・重複防止・永続化）
   */
  async addMealRecord(
    record: Omit<MealRecord, 'id' | 'createdAt'>
  ): Promise<MealRecord> {
    const isProd = isProductionEnvironment();

    // 本番環境におけるSupabase未接続時のローカル保存遮断
    if (isProd && !this.isSupabaseConnected()) {
      throw new Error(
        '本番環境ではSupabaseデータベースへの接続設定が必須です。食事記録のローカル保存は許可されていません。'
      );
    }

    const mealTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // 1. Supabase接続かつUUID形式かつSupabase上に実在する患者の場合のみ「Supabaseファースト（先行DB書き込み）」
    if (this.isSupabaseConnected() && isUUID(record.patientId) && (await this.checkPatientExistsInSupabase(record.patientId))) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        // 重複防止チェック: 同一患者・同一日・同一食事タイプ・同一料理名で15秒以内の完全重複リクエストを抑止
        // （DBスキーマ変更を行わずにアプリ層で安全に連打・重複登録を防止）
        try {
          const { data: recentMeals, error: dupCheckErr } = await client
            .from('meal_records')
            .select('id, meal_name, meal_date, meal_type, created_at, status')
            .eq('patient_id', record.patientId)
            .eq('meal_date', record.mealDate)
            .eq('meal_type', record.mealType)
            .order('created_at', { ascending: false })
            .limit(5);

          if (!dupCheckErr && recentMeals && recentMeals.length > 0) {
            const duplicate = recentMeals.find(
              (m: any) =>
                m.meal_name === record.mealName &&
                m.status === record.status &&
                m.created_at &&
                Math.abs(Date.now() - new Date(m.created_at).getTime()) < 15000
            );
            if (duplicate) {
              console.warn('[dataService] Duplicate meal submission detected within 15s window, reusing existing record:', duplicate.id);
              const confirmedRecord: MealRecord = {
                ...record,
                id: duplicate.id,
                createdAt: mealTime,
              };
              return confirmedRecord;
            }
          }
        } catch (dupErr) {
          console.warn('[dataService] Duplicate check skipped on error:', dupErr);
        }

        const { data: inserted, error: insertErr } = await client
          .from('meal_records')
          .insert({
            patient_id: record.patientId,
            meal_date: record.mealDate,
            meal_time: mealTime,
            meal_type: record.mealType,
            meal_name: record.mealName,
            calories: record.calories,
            protein: record.protein,
            fat: record.fat,
            carbs: record.carbs,
            description: record.description,
            status: record.status,
          })
          .select();

        if (insertErr) {
          console.error('[dataService] Supabase meal insert error:', insertErr);
          throw new Error(`食事記録の保存に失敗しました: ${insertErr.message}`);
        }

        if (!inserted || inserted.length === 0) {
          throw new Error('食事記録をDBに作成できませんでした。権限または通信状態を確認してください。');
        }

        const savedRow = inserted[0];
        const confirmedRecord: MealRecord = {
          id: savedRow.id,
          patientId: savedRow.patient_id,
          mealDate: savedRow.meal_date,
          createdAt: savedRow.meal_time || mealTime,
          mealType: savedRow.meal_type,
          mealName: savedRow.meal_name,
          calories: savedRow.calories,
          protein: typeof savedRow.protein === 'string' ? parseFloat(savedRow.protein) : savedRow.protein,
          fat: typeof savedRow.fat === 'string' ? parseFloat(savedRow.fat) : savedRow.fat,
          carbs: typeof savedRow.carbs === 'string' ? parseFloat(savedRow.carbs) : savedRow.carbs,
          description: savedRow.description,
          status: savedRow.status,
        };

        // DB保存成功後にのみ、ローカルキャッシュに同期（先行書き込みによるゴースト残骸を根絶）
        const current = readLocal<MealRecord[]>(STORAGE_KEYS.MEALS, defaultMealRecords);
        const updated = [confirmedRecord, ...current.filter((m) => m.id !== confirmedRecord.id)];
        writeLocal(STORAGE_KEYS.MEALS, updated);

        return confirmedRecord;
      }
    }

    // 2. Supabase未接続時（ローカル開発・テスト環境のみ）
    const tempId = `meal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const localRecord: MealRecord = {
      ...record,
      id: tempId,
      createdAt: mealTime,
    };
    const current = readLocal<MealRecord[]>(STORAGE_KEYS.MEALS, defaultMealRecords);
    const updated = [localRecord, ...current];
    writeLocal(STORAGE_KEYS.MEALS, updated);
    return localRecord;
  },

  /**
   * 食事記録の削除
   */
  async deleteMealRecord(id: string): Promise<void> {
    if (!id) {
      throw new Error('削除対象の食事記録IDが指定されていません。');
    }

    if (isProductionEnvironment() && !this.isSupabaseConnected() && isUUID(id)) {
      throw new Error(
        '本番環境ではSupabaseデータベースへの接続設定が必須です。食事記録削除のローカル処理は許可されていません。'
      );
    }

    let deletedFromSupabase = false;

    if (this.isSupabaseConnected() && isUUID(id)) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        // 1. 削除前にスタッフ編集権限を確認（view_only・未認証は禁止）
        const staffSession = await authService.requireStaffEditorSession();

        // 2. 削除対象の存在確認（監査ログ用に削除前スナップショットを取得）
        const { data: existingRecord, error: checkErr } = await client
          .from('meal_records')
          .select('*')
          .eq('id', id)
          .maybeSingle();

        if (checkErr || !existingRecord) {
          throw new Error(`削除対象の食事記録（ID: ${id}）が見つかりません。`);
        }

        // 3. DBから該当レコードを削除し、削除件数を確認
        const { data: deletedRows, error: delErr } = await client
          .from('meal_records')
          .delete()
          .eq('id', id)
          .select();

        if (delErr) {
          console.error('[dataService] Supabase meal delete error:', delErr);
          throw new Error(`食事記録の削除に失敗しました: ${delErr.message}`);
        }
        if (!deletedRows || deletedRows.length === 0) {
          throw new Error('食事記録を削除できませんでした。対象が存在しないか削除権限がありません。');
        }

        // 4. DELETE後にDB再照会して対象IDが残存していないことを確認
        const { data: recheckedRow, error: recheckErr } = await client
          .from('meal_records')
          .select('id')
          .eq('id', id)
          .maybeSingle();

        if (recheckErr) {
          console.warn('[dataService] Meal delete recheck query warning:', recheckErr);
        }
        if (recheckedRow) {
          throw new Error('食事記録の削除確認（DB再照会）に失敗しました（DB上にレコードが残存しています）。');
        }

        deletedFromSupabase = true;

        // 5. 監査ログ記録（ログ失敗によって削除完了を巻き戻さない）
        try {
          await this.logAudit(
            'meal_records',
            id,
            'DELETE',
            staffSession.name,
            existingRecord,
            undefined,
            '食事記録の削除',
            staffSession.userId
          );
        } catch (auditErr) {
          console.warn('[dataService] Failed to write meal delete audit log:', auditErr);
        }
      }
    }

    // ローカルキャッシュからも確実に削除
    const current = readLocal<MealRecord[]>(STORAGE_KEYS.MEALS, defaultMealRecords);
    const localTarget = current.find((m) => m.id === id);
    const updated = current.filter((m) => m.id !== id);
    writeLocal(STORAGE_KEYS.MEALS, updated);

    if (!deletedFromSupabase && localTarget) {
      try {
        await this.logAudit(
          'meal_records',
          id,
          'DELETE',
          'スタッフ',
          localTarget,
          undefined,
          '食事記録の削除（ローカルキャッシュ）'
        );
      } catch (auditErr) {
        console.warn('[dataService] Failed to write local meal delete audit log:', auditErr);
      }
    }
  },

  /**
   * スタッフによる食事記録の確認確定（AI提案 → スタッフ確定）
   */
  /**
   * スタッフによる食事記録の確認確定（AI提案 → スタッフ確定）
   */
  async confirmMealRecord(mealId: string, staffName: string): Promise<void> {
    const current = readLocal<MealRecord[]>(STORAGE_KEYS.MEALS, defaultMealRecords);
    const existing = current.find((m) => m.id === mealId);
    const originalSnapshot = existing
      ? {
          mealDate: existing.mealDate,
          mealType: existing.mealType,
          mealName: existing.mealName,
          calories: existing.calories,
          protein: existing.protein,
          fat: existing.fat,
          carbs: existing.carbs,
          description: existing.description,
        }
      : null;

    const staffCorrection = {
      id: `sc-${Date.now()}`,
      staffId: 'staff-01',
      staffName,
      originalValue: originalSnapshot,
      confirmedAt: new Date().toISOString(),
    };

    if (isProductionEnvironment() && !this.isSupabaseConnected()) {
      throw new Error(
        '本番環境ではSupabaseデータベースへの接続設定が必須です。食事確定のローカル処理は許可されていません。'
      );
    }

    if (this.isSupabaseConnected() && isUUID(mealId)) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        // 1. スタッフ権限の検証
        await authService.requireStaffEditorSession();

        // 2. UPDATE実行
        const { data: updatedRows, error: updateErr } = await client
          .from('meal_records')
          .update({
            status: 'staff_confirmed',
            staff_correction: staffCorrection,
          })
          .eq('id', mealId)
          .select();

        if (updateErr) {
          console.error('[dataService] Supabase confirm meal error:', updateErr);
          throw new Error(`食事記録の確認確定に失敗しました: ${updateErr.message}`);
        }
        if (!updatedRows || updatedRows.length === 0) {
          throw new Error('食事記録の確認確定に失敗しました。対象が存在しないか編集権限がありません。');
        }

        // 3. DB再取得 & 4. 実際に変更値が保存されていることを確認
        const { data: recheckedRow, error: recheckErr } = await client
          .from('meal_records')
          .select('*')
          .eq('id', mealId)
          .maybeSingle();

        if (recheckErr || !recheckedRow || recheckedRow.status !== 'staff_confirmed') {
          throw new Error('食事記録の確認確定検証（DB再照会）に失敗しました。');
        }
      }
    }

    const updated = current.map((m) => {
      if (m.id === mealId) {
        return {
          ...m,
          status: 'staff_confirmed' as const,
          staffCorrection,
        };
      }
      return m;
    });
    writeLocal(STORAGE_KEYS.MEALS, updated);

    await this.logAudit(
      'meal_records',
      mealId,
      'UPDATE',
      staffName,
      { status: 'ai_proposed' },
      { status: 'staff_confirmed' },
      'スタッフによる目視確認・承認確定'
    );
  },

  /**
   * スタッフによる食事記録の修正確定
   */
  async correctMealRecord(
    mealId: string,
    correctedData: Partial<MealRecord>,
    reason: string,
    staffName: string
  ): Promise<void> {
    const current = readLocal<MealRecord[]>(STORAGE_KEYS.MEALS, defaultMealRecords);
    let originalSnapshot: any = null;

    const staffCorrection = {
      id: `sc-${Date.now()}`,
      staffId: 'staff-01',
      staffName,
      correctedValue: correctedData,
      correctionReason: reason,
      confirmedAt: new Date().toISOString(),
    };

    if (isProductionEnvironment() && !this.isSupabaseConnected()) {
      throw new Error(
        '本番環境ではSupabaseデータベースへの接続設定が必須です。食事修正確定のローカル処理は許可されていません。'
      );
    }

    if (this.isSupabaseConnected() && isUUID(mealId)) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        // 1. スタッフ権限の検証
        await authService.requireStaffEditorSession();

        // 2. カラム名マッピング（mealName -> meal_name, mealType -> meal_type 等）
        const dbPayload: any = {
          status: 'staff_corrected',
          staff_correction: staffCorrection,
        };
        if (correctedData.calories !== undefined) dbPayload.calories = correctedData.calories;
        if (correctedData.protein !== undefined) dbPayload.protein = correctedData.protein;
        if (correctedData.fat !== undefined) dbPayload.fat = correctedData.fat;
        if (correctedData.carbs !== undefined) dbPayload.carbs = correctedData.carbs;
        if (correctedData.mealName !== undefined) dbPayload.meal_name = correctedData.mealName;
        if (correctedData.mealType !== undefined) dbPayload.meal_type = correctedData.mealType;
        if (correctedData.mealDate !== undefined) dbPayload.meal_date = correctedData.mealDate;
        if (correctedData.description !== undefined) dbPayload.description = correctedData.description;

        // 3. UPDATE実行
        const { data: updatedRows, error: updateErr } = await client
          .from('meal_records')
          .update(dbPayload)
          .eq('id', mealId)
          .select();

        if (updateErr) {
          console.error('[dataService] Supabase correct meal error:', updateErr);
          throw new Error(`食事記録の修正確定に失敗しました: ${updateErr.message}`);
        }
        if (!updatedRows || updatedRows.length === 0) {
          throw new Error('食事記録の修正確定に失敗しました。対象が存在しないか編集権限がありません。');
        }

        // 4. DB再取得 & 実際に変更値が保存されていることを確認
        const { data: recheckedRow, error: recheckErr } = await client
          .from('meal_records')
          .select('*')
          .eq('id', mealId)
          .maybeSingle();

        if (recheckErr || !recheckedRow || recheckedRow.status !== 'staff_corrected') {
          throw new Error('食事記録の修正確定検証（DB再照会）に失敗しました。');
        }
      }
    }

    const updated = current.map((m) => {
      if (m.id === mealId) {
        originalSnapshot = {
          mealDate: m.mealDate,
          mealType: m.mealType,
          mealName: m.mealName,
          calories: m.calories,
          protein: m.protein,
          fat: m.fat,
          carbs: m.carbs,
          description: m.description,
        };
        return {
          ...m,
          ...correctedData,
          status: 'staff_corrected' as const,
          staffCorrection: {
            ...staffCorrection,
            originalValue: originalSnapshot,
          },
        };
      }
      return m;
    });
    writeLocal(STORAGE_KEYS.MEALS, updated);

    await this.logAudit(
      'meal_records',
      mealId,
      'UPDATE',
      staffName,
      originalSnapshot,
      correctedData,
      reason
    );
  },

  /**
   * InBody測定データ取得（時系列昇順整頓）
   */
  async getInBodyRecords(patientId: string = 'patient-001'): Promise<InBodyRecord[]> {
    if (this.isSupabaseConnected() && supabase && isUUID(patientId)) {
      try {
        const { data, error } = await supabase
          .from('inbody_records')
          .select('*')
          .eq('patient_id', patientId)
          .order('measured_at', { ascending: true });

        if (!error && data && data.length > 0) {
          const mapped: InBodyRecord[] = data.map((d: any) => ({
            id: d.id,
            patientId: d.patient_id,
            measuredAt: d.measured_at,
            recordType: d.record_type,
            measurementCondition: d.measurement_condition,
            weight: d.weight !== null ? parseFloat(d.weight) : undefined,
            skeletalMuscleMass: d.skeletal_muscle_mass !== null ? parseFloat(d.skeletal_muscle_mass) : undefined,
            bodyFatMass: d.body_fat_mass !== null ? parseFloat(d.body_fat_mass) : undefined,
            bodyFatPercentage: d.body_fat_percentage !== null ? parseFloat(d.body_fat_percentage) : undefined,
            bmr: d.bmr !== null ? parseInt(d.bmr, 10) : undefined,
            totalBodyWater: d.total_body_water !== null ? parseFloat(d.total_body_water) : undefined,
            visceralFatLevel: d.visceral_fat_level !== null ? parseInt(d.visceral_fat_level, 10) : undefined,
            inBodyScore: d.inbody_score !== null ? parseInt(d.inbody_score, 10) : undefined,
            staffComment: d.staff_comment,
            editHistory: d.edit_history || [],
          }));
          const existingLocal = readLocal<InBodyRecord[]>(STORAGE_KEYS.INBODY, defaultInBodyRecords);
          const merged = [...existingLocal.filter((r) => r.patientId !== patientId), ...mapped];
          writeLocal(STORAGE_KEYS.INBODY, merged);
          return mapped;
        }
      } catch (e) {
        console.warn('[dataService] Supabase fetch inbody error, fallback to local:', e);
      }
    }

    const localInBody = readLocal<InBodyRecord[]>(STORAGE_KEYS.INBODY, defaultInBodyRecords);
    return localInBody
      .filter((r) => r.patientId === patientId)
      .sort((a, b) => new Date(a.measuredAt).getTime() - new Date(b.measuredAt).getTime());
  },

  /**
   * 全患者のInBody測定データ取得（スタッフ運用ダッシュボード用）
   */
  async getAllInBodyRecords(): Promise<InBodyRecord[]> {
    if (this.isSupabaseConnected() && supabase) {
      try {
        const { data, error } = await supabase
          .from('inbody_records')
          .select('*')
          .order('measured_at', { ascending: true });

        if (!error && data && data.length > 0) {
          const mapped: InBodyRecord[] = data.map((d: any) => ({
            id: d.id,
            patientId: d.patient_id,
            measuredAt: d.measured_at,
            recordType: d.record_type,
            measurementCondition: d.measurement_condition,
            weight: d.weight !== null ? parseFloat(d.weight) : undefined,
            skeletalMuscleMass: d.skeletal_muscle_mass !== null ? parseFloat(d.skeletal_muscle_mass) : undefined,
            bodyFatMass: d.body_fat_mass !== null ? parseFloat(d.body_fat_mass) : undefined,
            bodyFatPercentage: d.body_fat_percentage !== null ? parseFloat(d.body_fat_percentage) : undefined,
            bmr: d.bmr !== null ? parseInt(d.bmr, 10) : undefined,
            totalBodyWater: d.total_body_water !== null ? parseFloat(d.total_body_water) : undefined,
            visceralFatLevel: d.visceral_fat_level !== null ? parseInt(d.visceral_fat_level, 10) : undefined,
            inBodyScore: d.inbody_score !== null ? parseInt(d.inbody_score, 10) : undefined,
            staffComment: d.staff_comment,
            editHistory: d.edit_history || [],
          }));
          const localInBody = readLocal<InBodyRecord[]>(STORAGE_KEYS.INBODY, defaultInBodyRecords);
          const nonSupabaseLocal = localInBody.filter((r) => !isUUID(r.patientId));
          return [...mapped, ...nonSupabaseLocal].sort(
            (a, b) => new Date(a.measuredAt).getTime() - new Date(b.measuredAt).getTime()
          );
        }
      } catch (e) {
        console.warn('[dataService] Supabase fetch all inbody error, fallback to local:', e);
      }
    }

    return readLocal<InBodyRecord[]>(STORAGE_KEYS.INBODY, defaultInBodyRecords);
  },

  /**
   * 患者の最新InBody測定結果（体重・体脂肪率）をカルテプロファイルと同期
   */
  async syncPatientLatestInBodyMetrics(patientId: string): Promise<void> {
    try {
      const allInBody = readLocal<InBodyRecord[]>(STORAGE_KEYS.INBODY, defaultInBodyRecords)
        .filter((r) => r.patientId === patientId)
        .sort((a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime());

      const latestW = allInBody.find((r) => r.weight != null && !isNaN(r.weight))?.weight;
      const latestF = allInBody.find((r) => r.bodyFatPercentage != null && !isNaN(r.bodyFatPercentage))?.bodyFatPercentage;

      const patients = readLocal<Patient[]>(STORAGE_KEYS.PATIENTS, [defaultPatient]);
      const pIdx = patients.findIndex((p) => p.id === patientId);
      if (pIdx !== -1) {
        const curP = patients[pIdx];
        const cleanNotes = extractMetricsFromNotes(curP.profile?.notes).cleanNotes;
        const newCurrentWeight = latestW !== undefined ? latestW : (curP.profile?.initialWeight ?? null);
        const newBodyFat = latestF !== undefined ? latestF : (curP.profile?.bodyFatPercentage ?? null);

        const updatedNotes = embedMetricsInNotes(cleanNotes, {
          currentWeight: newCurrentWeight,
          bodyFatPercentage: newBodyFat,
        });

        patients[pIdx] = {
          ...curP,
          profile: {
            ...curP.profile,
            currentWeight: newCurrentWeight,
            bodyFatPercentage: newBodyFat,
            notes: cleanNotes,
          },
        };
        writeLocal(STORAGE_KEYS.PATIENTS, patients);

        if (this.isSupabaseConnected() && isUUID(patientId) && (await this.checkPatientExistsInSupabase(patientId))) {
          const client = getSupabaseClient() || supabase;
          if (client) {
            await client
              .from('patient_profiles')
              .update({ notes: updatedNotes, updated_at: new Date().toISOString() })
              .eq('patient_id', patientId);
          }
        }
      }
    } catch (err) {
      console.warn('[dataService] syncPatientLatestInBodyMetrics notice:', err);
    }
  },

  /**
   * InBody測定データの新規登録
   */
  async addInBodyRecord(
    record: Omit<InBodyRecord, 'id' | 'editHistory'>
  ): Promise<InBodyRecord> {
    if (!record.patientId) {
      throw new Error('患者IDが指定されていません。');
    }
    if (!record.measuredAt) {
      throw new Error('測定日時を入力してください。');
    }

    let createdId = `inbody-${Date.now()}`;
    let createdRecord: InBodyRecord = {
      ...record,
      id: createdId,
      editHistory: [],
    };

    if (isProductionEnvironment() && !this.isSupabaseConnected() && isUUID(record.patientId)) {
      throw new Error(
        '本番環境ではSupabaseデータベースへの接続設定が必須です。InBodyデータのローカル保存は許可されていません。'
      );
    }

    if (this.isSupabaseConnected() && isUUID(record.patientId) && (await this.checkPatientExistsInSupabase(record.patientId))) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        // 1. すべての書き込み前に "authService.requireStaffEditorSession()" を実行（admin/staffのみ、view_only禁止）
        const staffSession = await authService.requireStaffEditorSession();

        // 2. INSERTは ".insert(...).select()" を使用し、作成されたIDを確認する
        const { data: insertedRows, error: inBodyErr } = await client
          .from('inbody_records')
          .insert({
            patient_id: record.patientId,
            measured_at: record.measuredAt,
            record_type: record.recordType || 'measured',
            measurement_condition: record.measurementCondition ?? null,
            weight: typeof record.weight === 'number' && !isNaN(record.weight) ? record.weight : null,
            skeletal_muscle_mass: typeof record.skeletalMuscleMass === 'number' && !isNaN(record.skeletalMuscleMass) ? record.skeletalMuscleMass : null,
            body_fat_mass: typeof record.bodyFatMass === 'number' && !isNaN(record.bodyFatMass) ? record.bodyFatMass : null,
            body_fat_percentage: typeof record.bodyFatPercentage === 'number' && !isNaN(record.bodyFatPercentage) ? record.bodyFatPercentage : null,
            bmr: typeof record.bmr === 'number' && !isNaN(record.bmr) ? record.bmr : null,
            total_body_water: typeof record.totalBodyWater === 'number' && !isNaN(record.totalBodyWater) ? record.totalBodyWater : null,
            visceral_fat_level: typeof record.visceralFatLevel === 'number' && !isNaN(record.visceralFatLevel) ? record.visceralFatLevel : null,
            inbody_score: typeof record.inBodyScore === 'number' && !isNaN(record.inBodyScore) ? record.inBodyScore : null,
            staff_comment: record.staffComment ?? null,
            edit_history: [],
          })
          .select();

        if (inBodyErr) {
          console.error('[dataService] Supabase inbody insert error:', inBodyErr);
          throw new Error(`InBody測定記録の保存に失敗しました: ${inBodyErr.message}`);
        }

        if (!insertedRows || insertedRows.length === 0) {
          throw new Error('InBody測定記録を作成できませんでした。認証状態または権限を確認してください。');
        }

        const insertedRow = insertedRows[0];
        if (!insertedRow || !insertedRow.id) {
          throw new Error('作成されたInBodyレコードIDを確認できませんでした。');
        }

        createdId = insertedRow.id;

        // 3. INSERT後、DBを再照会して実際に保存されたことを確認する
        const { data: recheckedRow, error: recheckErr } = await client
          .from('inbody_records')
          .select('*')
          .eq('id', createdId)
          .maybeSingle();

        if (recheckErr || !recheckedRow) {
          throw new Error('InBody測定記録の作成確認（DB再照会）に失敗しました。');
        }

        createdRecord = {
          id: recheckedRow.id,
          patientId: recheckedRow.patient_id,
          measuredAt: recheckedRow.measured_at,
          recordType: recheckedRow.record_type,
          measurementCondition: recheckedRow.measurement_condition,
          weight: recheckedRow.weight !== null ? parseFloat(recheckedRow.weight) : undefined,
          skeletalMuscleMass: recheckedRow.skeletal_muscle_mass !== null ? parseFloat(recheckedRow.skeletal_muscle_mass) : undefined,
          bodyFatMass: recheckedRow.body_fat_mass !== null ? parseFloat(recheckedRow.body_fat_mass) : undefined,
          bodyFatPercentage: recheckedRow.body_fat_percentage !== null ? parseFloat(recheckedRow.body_fat_percentage) : undefined,
          bmr: recheckedRow.bmr !== null ? parseFloat(recheckedRow.bmr) : undefined,
          totalBodyWater: recheckedRow.total_body_water !== null ? parseFloat(recheckedRow.total_body_water) : undefined,
          visceralFatLevel: recheckedRow.visceral_fat_level !== null ? parseInt(recheckedRow.visceral_fat_level, 10) : undefined,
          inBodyScore: recheckedRow.inbody_score !== null ? parseInt(recheckedRow.inbody_score, 10) : undefined,
          staffComment: recheckedRow.staff_comment,
          editHistory: recheckedRow.edit_history || [],
        };

        // 監査ログ
        await this.logAudit(
          'inbody_records',
          createdId,
          'INSERT',
          staffSession.name,
          undefined,
          createdRecord,
          '来院時新規InBody記録'
        );
      }
    }

    const current = readLocal<InBodyRecord[]>(STORAGE_KEYS.INBODY, defaultInBodyRecords);
    const updated = [...current.filter((r) => r.id !== createdRecord.id), createdRecord];
    writeLocal(STORAGE_KEYS.INBODY, updated);

    await this.syncPatientLatestInBodyMetrics(record.patientId);

    return createdRecord;
  },

  /**
   * InBody測定データの編集更新（編集履歴を削除せず保持）
   */
  async updateInBodyRecord(
    id: string,
    updatedFields: Partial<InBodyRecord>,
    staffName: string,
    reason: string
  ): Promise<InBodyRecord> {
    if (!id) {
      throw new Error('更新対象のInBody記録IDが指定されていません。');
    }

    const current = readLocal<InBodyRecord[]>(STORAGE_KEYS.INBODY, defaultInBodyRecords);
    const targetIndex = current.findIndex((r) => r.id === id);

    let updatedRecord: InBodyRecord;

    if (isProductionEnvironment() && !this.isSupabaseConnected() && isUUID(id)) {
      throw new Error(
        '本番環境ではSupabaseデータベースへの接続設定が必須です。InBody修正のローカル保存は許可されていません。'
      );
    }

    if (this.isSupabaseConnected() && isUUID(id)) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        // 1. すべての書き込み前に "authService.requireStaffEditorSession()" を実行（admin/staffのみ、view_only禁止）
        const staffSession = await authService.requireStaffEditorSession();

        // 2. 既存DBレコードの取得・存在確認
        const { data: existingDbRecord, error: fetchErr } = await client
          .from('inbody_records')
          .select('*')
          .eq('id', id)
          .maybeSingle();

        if (fetchErr || !existingDbRecord) {
          throw new Error(`更新対象のInBody測定記録（ID: ${id}）がDBで見つかりません。`);
        }

        const previousSnapshot: Partial<InBodyRecord> = {
          measuredAt: existingDbRecord.measured_at,
          recordType: existingDbRecord.record_type,
          measurementCondition: existingDbRecord.measurement_condition,
          weight: existingDbRecord.weight !== null ? parseFloat(existingDbRecord.weight) : undefined,
          bodyFatPercentage: existingDbRecord.body_fat_percentage !== null ? parseFloat(existingDbRecord.body_fat_percentage) : undefined,
          bodyFatMass: existingDbRecord.body_fat_mass !== null ? parseFloat(existingDbRecord.body_fat_mass) : undefined,
          skeletalMuscleMass: existingDbRecord.skeletal_muscle_mass !== null ? parseFloat(existingDbRecord.skeletal_muscle_mass) : undefined,
          bmr: existingDbRecord.bmr !== null ? parseFloat(existingDbRecord.bmr) : undefined,
          totalBodyWater: existingDbRecord.total_body_water !== null ? parseFloat(existingDbRecord.total_body_water) : undefined,
          visceralFatLevel: existingDbRecord.visceral_fat_level !== null ? parseInt(existingDbRecord.visceral_fat_level, 10) : undefined,
          inBodyScore: existingDbRecord.inbody_score !== null ? parseInt(existingDbRecord.inbody_score, 10) : undefined,
          staffComment: existingDbRecord.staff_comment,
        };

        const newEditAudit = {
          updatedAt: new Date().toISOString(),
          updatedBy: staffName || staffSession.name,
          updateReason: reason,
          previousData: previousSnapshot,
          newData: updatedFields,
        };

        const currentEditHistory = Array.isArray(existingDbRecord.edit_history) ? existingDbRecord.edit_history : [];
        const nextEditHistory = [...currentEditHistory, newEditAudit];

        // 3. UPDATEは ".update(...).eq('id', recordId).select()" を使用し、更新件数1件以上を必須とする
        const updatePayload: any = {
          edit_history: nextEditHistory,
        };
        if (updatedFields.measuredAt !== undefined) updatePayload.measured_at = updatedFields.measuredAt;
        if (updatedFields.recordType !== undefined) updatePayload.record_type = updatedFields.recordType;
        if (updatedFields.measurementCondition !== undefined) updatePayload.measurement_condition = updatedFields.measurementCondition ?? null;
        if (updatedFields.weight !== undefined) updatePayload.weight = updatedFields.weight ?? null;
        if (updatedFields.skeletalMuscleMass !== undefined) updatePayload.skeletal_muscle_mass = updatedFields.skeletalMuscleMass ?? null;
        if (updatedFields.bodyFatMass !== undefined) updatePayload.body_fat_mass = updatedFields.bodyFatMass ?? null;
        if (updatedFields.bodyFatPercentage !== undefined) updatePayload.body_fat_percentage = updatedFields.bodyFatPercentage ?? null;
        if (updatedFields.bmr !== undefined) updatePayload.bmr = updatedFields.bmr ?? null;
        if (updatedFields.totalBodyWater !== undefined) updatePayload.total_body_water = updatedFields.totalBodyWater ?? null;
        if (updatedFields.visceralFatLevel !== undefined) updatePayload.visceral_fat_level = updatedFields.visceralFatLevel ?? null;
        if (updatedFields.inBodyScore !== undefined) updatePayload.inbody_score = updatedFields.inBodyScore ?? null;
        if (updatedFields.staffComment !== undefined) updatePayload.staff_comment = updatedFields.staffComment ?? null;

        const { data: updatedRows, error: inBodyErr } = await client
          .from('inbody_records')
          .update(updatePayload)
          .eq('id', id)
          .select();

        if (inBodyErr) {
          console.error('[dataService] Supabase inbody update error:', inBodyErr);
          throw new Error(`InBody測定記録の更新に失敗しました: ${inBodyErr.message}`);
        }
        if (!updatedRows || updatedRows.length === 0) {
          throw new Error('InBody測定記録を更新できませんでした（0件更新）。対象レコードまたは編集権限を確認してください。');
        }

        // 4. UPDATE後、DBを再照会して変更内容を確認する
        const { data: recheckedRow, error: recheckErr } = await client
          .from('inbody_records')
          .select('*')
          .eq('id', id)
          .maybeSingle();

        if (recheckErr || !recheckedRow) {
          throw new Error('InBody測定記録の更新確認（DB再照会）に失敗しました。');
        }

        updatedRecord = {
          id: recheckedRow.id,
          patientId: recheckedRow.patient_id,
          measuredAt: recheckedRow.measured_at,
          recordType: recheckedRow.record_type,
          measurementCondition: recheckedRow.measurement_condition,
          weight: recheckedRow.weight !== null ? parseFloat(recheckedRow.weight) : undefined,
          skeletalMuscleMass: recheckedRow.skeletal_muscle_mass !== null ? parseFloat(recheckedRow.skeletal_muscle_mass) : undefined,
          bodyFatMass: recheckedRow.body_fat_mass !== null ? parseFloat(recheckedRow.body_fat_mass) : undefined,
          bodyFatPercentage: recheckedRow.body_fat_percentage !== null ? parseFloat(recheckedRow.body_fat_percentage) : undefined,
          bmr: recheckedRow.bmr !== null ? parseFloat(recheckedRow.bmr) : undefined,
          totalBodyWater: recheckedRow.total_body_water !== null ? parseFloat(recheckedRow.total_body_water) : undefined,
          visceralFatLevel: recheckedRow.visceral_fat_level !== null ? parseInt(recheckedRow.visceral_fat_level, 10) : undefined,
          inBodyScore: recheckedRow.inbody_score !== null ? parseInt(recheckedRow.inbody_score, 10) : undefined,
          staffComment: recheckedRow.staff_comment,
          editHistory: recheckedRow.edit_history || [],
        };

        // 監査ログ
        await this.logAudit(
          'inbody_records',
          id,
          'UPDATE',
          staffSession.name,
          previousSnapshot,
          updatedFields,
          reason
        );

        if (targetIndex !== -1) {
          current[targetIndex] = updatedRecord;
          writeLocal(STORAGE_KEYS.INBODY, current);
        }

        return updatedRecord;
      }
    }

    if (targetIndex === -1) {
      throw new Error(`InBody record with id ${id} not found.`);
    }

    const currentRecord = current[targetIndex];
    const previousSnapshot: Partial<InBodyRecord> = {
      measuredAt: currentRecord.measuredAt,
      recordType: currentRecord.recordType,
      measurementCondition: currentRecord.measurementCondition,
      weight: currentRecord.weight,
      bodyFatPercentage: currentRecord.bodyFatPercentage,
      bodyFatMass: currentRecord.bodyFatMass,
      skeletalMuscleMass: currentRecord.skeletalMuscleMass,
      bmr: currentRecord.bmr,
      totalBodyWater: currentRecord.totalBodyWater,
      visceralFatLevel: currentRecord.visceralFatLevel,
      inBodyScore: currentRecord.inBodyScore,
      staffComment: currentRecord.staffComment,
    };

    const newEditAudit = {
      updatedAt: new Date().toISOString(),
      updatedBy: staffName,
      updateReason: reason,
      previousData: previousSnapshot,
      newData: updatedFields,
    };

    updatedRecord = {
      ...currentRecord,
      ...updatedFields,
      recordType: updatedFields.recordType || 'corrected',
      editHistory: [...(currentRecord.editHistory || []), newEditAudit],
    };

    current[targetIndex] = updatedRecord;
    writeLocal(STORAGE_KEYS.INBODY, current);

    await this.syncPatientLatestInBodyMetrics(updatedRecord.patientId);

    await this.logAudit(
      'inbody_records',
      id,
      'UPDATE',
      staffName,
      previousSnapshot,
      updatedFields,
      reason
    );

    return updatedRecord;
  },

  /**
   * InBody測定データの削除
   */
  async deleteInBodyRecord(id: string): Promise<void> {
    if (!id) {
      throw new Error('削除対象のInBody記録IDが指定されていません。');
    }

    if (isProductionEnvironment() && !this.isSupabaseConnected() && isUUID(id)) {
      throw new Error(
        '本番環境ではSupabaseデータベースへの接続設定が必須です。InBody削除のローカル処理は許可されていません。'
      );
    }

    if (this.isSupabaseConnected() && isUUID(id)) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        // 1. 削除前にAuthセッションとadmin/staff権限を確認（view_onlyは禁止）
        const staffSession = await authService.requireStaffEditorSession();

        // 2. 削除対象の存在確認
        const { data: existingRecord, error: checkErr } = await client
          .from('inbody_records')
          .select('*')
          .eq('id', id)
          .maybeSingle();

        if (checkErr || !existingRecord) {
          throw new Error(`削除対象のInBody測定記録（ID: ${id}）が見つかりません。`);
        }

        // 3. DELETEは ".delete().eq('id', recordId).select()" を使用し、削除件数1件以上を確認
        const { data: deletedRows, error: delErr } = await client
          .from('inbody_records')
          .delete()
          .eq('id', id)
          .select();

        if (delErr) {
          console.error('[dataService] Supabase inbody delete error:', delErr);
          throw new Error(`InBody測定記録の削除に失敗しました: ${delErr.message}`);
        }

        if (!deletedRows || deletedRows.length === 0) {
          throw new Error('InBody測定記録を削除できませんでした（0件削除）。対象レコードまたは権限を確認してください。');
        }

        // 4. DELETE後、DBを再照会して対象IDが存在しないことを確認
        const { data: recheckedRow, error: recheckErr } = await client
          .from('inbody_records')
          .select('id')
          .eq('id', id)
          .maybeSingle();

        if (recheckErr) {
          console.warn('[dataService] InBody delete recheck query warning:', recheckErr);
        }

        if (recheckedRow) {
          throw new Error('InBody測定記録の削除確認（DB再照会）に失敗しました（DB上にレコードが残存しています）。');
        }

        // 監査ログ
        await this.logAudit(
          'inbody_records',
          id,
          'DELETE',
          staffSession.name,
          existingRecord,
          undefined,
          'InBody測定記録の削除'
        );
      }
    }

    // ローカルストレージからも削除
    const current = readLocal<InBodyRecord[]>(STORAGE_KEYS.INBODY, defaultInBodyRecords);
    const targetRec = current.find((r) => r.id === id);
    const targetPatientId = targetRec?.patientId;
    const updated = current.filter((r) => r.id !== id);
    writeLocal(STORAGE_KEYS.INBODY, updated);

    if (targetPatientId) {
      await this.syncPatientLatestInBodyMetrics(targetPatientId);
    }
  },

  /**
   * 体重・身体測定記録取得
   */
  async getBodyMeasurements(patientId: string = 'patient-001'): Promise<BodyMeasurement[]> {
    return [...mockBodyMeasurements.filter((m) => m.patientId === patientId)];
  },

  /**
   * 週間目標取得
   */
  async getWeeklyGoals(patientId: string = 'patient-001'): Promise<WeeklyGoal[]> {
    return [...mockWeeklyGoals.filter((w) => w.patientId === patientId)];
  },

  /**
   * 相談チャット履歴取得
   */
  async getConsultations(patientId: string = 'patient-001'): Promise<Consultation[]> {
    if (this.isSupabaseConnected() && isUUID(patientId)) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        try {
          const { data, error } = await client
            .from('consultations')
            .select('*')
            .eq('patient_id', patientId)
            .order('created_at', { ascending: true });

          if (!error && Array.isArray(data) && data.length > 0) {
            return data.map((d: any) => ({
              id: d.id,
              patientId: d.patient_id,
              sender: d.sender,
              senderName: d.sender_name,
              message: d.message,
              category: d.category || 'meal',
              createdAt: d.created_at ? new Date(d.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '12:00',
              isRead: Boolean(d.is_read),
            }));
          }
        } catch (err) {
          console.warn('[dataService] Supabase getConsultations error, fallback to local:', err);
        }
      }
    }
    const list = readLocal<Consultation[]>(STORAGE_KEYS.CONSULTATIONS, defaultConsultations);
    return list.filter((c) => c.patientId === patientId);
  },

  /**
   * 相談メッセージ送信
   */
  async sendConsultation(
    msg: Omit<Consultation, 'id' | 'createdAt' | 'isRead'>
  ): Promise<Consultation> {
    if (!msg.message || !msg.message.trim()) {
      throw new Error('メッセージ内容を入力してください。');
    }

    const newMsg: Consultation = {
      ...msg,
      id: `c-${Date.now()}`,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      isRead: false,
    };

    const current = readLocal<Consultation[]>(STORAGE_KEYS.CONSULTATIONS, defaultConsultations);
    const updated = [...current, newMsg];
    writeLocal(STORAGE_KEYS.CONSULTATIONS, updated);

    if (this.isSupabaseConnected() && isUUID(newMsg.patientId) && (await this.checkPatientExistsInSupabase(newMsg.patientId))) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        try {
          const { data, error } = await client
            .from('consultations')
            .insert({
              patient_id: newMsg.patientId,
              sender: newMsg.sender,
              sender_name: newMsg.senderName,
              message: newMsg.message,
              category: newMsg.category,
              is_read: false,
            })
            .select();

          if (!error && data && data.length > 0) {
            newMsg.id = data[0].id;
          }
        } catch (err) {
          console.warn('[dataService] Supabase consultation insert error:', err);
        }
      }
    }

    return newMsg;
  },

  /**
   * 患者からの相談メッセージを既読化
   * ※患者メッセージ（sender === 'patient'）のみを対象とし、スタッフ返信は対象外
   */
  async markConsultationsAsRead(
    patientId: string,
    messageIds?: string[]
  ): Promise<{ success: boolean; updatedCount: number }> {
    const current = readLocal<Consultation[]>(STORAGE_KEYS.CONSULTATIONS, defaultConsultations);
    let updatedCount = 0;

    const updated = current.map((c) => {
      if (c.patientId === patientId && c.sender === 'patient' && !c.isRead) {
        if (!messageIds || messageIds.includes(c.id)) {
          updatedCount++;
          return { ...c, isRead: true };
        }
      }
      return c;
    });

    if (updatedCount > 0) {
      writeLocal(STORAGE_KEYS.CONSULTATIONS, updated);
    }

    if (this.isSupabaseConnected() && isUUID(patientId)) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        try {
          let query = client
            .from('consultations')
            .update({ is_read: true })
            .eq('patient_id', patientId)
            .eq('sender', 'patient')
            .eq('is_read', false);

          if (messageIds && messageIds.length > 0) {
            query = query.in('id', messageIds);
          }

          await query;
        } catch (err) {
          console.warn('[dataService] Supabase markConsultationsAsRead error:', err);
        }
      }
    }

    return { success: true, updatedCount };
  },

  /**
   * スタッフ確認が必要な保留項目一覧取得
   */
  async getPendingReviews(): Promise<{
    pendingMeals: MealRecord[];
    unreadConsultations: Consultation[];
  }> {
    if (this.isSupabaseConnected()) {
      const client = getSupabaseClient() || supabase;
      if (client) {
        try {
          const { data, error } = await client
            .from('meal_records')
            .select('*')
            .eq('status', 'ai_proposed')
            .order('meal_date', { ascending: false });

          if (!error && data) {
            const pendingMeals: MealRecord[] = data.map((d: any) => ({
              id: d.id,
              patientId: d.patient_id,
              mealDate: d.meal_date,
              mealType: d.meal_type,
              mealName: d.meal_name,
              calories: d.calories,
              protein: parseFloat(d.protein),
              fat: parseFloat(d.fat),
              carbs: parseFloat(d.carbs),
              description: d.description,
              createdAt: d.meal_time || '12:00',
              status: d.status,
              staffCorrection: d.staff_correction,
            }));
            const consultations = readLocal<Consultation[]>(STORAGE_KEYS.CONSULTATIONS, defaultConsultations);
            const unreadConsultations = consultations.filter((c) => !c.isRead && c.sender === 'patient');
            const localMeals = readLocal<MealRecord[]>(STORAGE_KEYS.MEALS, defaultMealRecords);
            const localPendingMeals = localMeals.filter(
              (m) => m.status === 'ai_proposed' && !isUUID(m.patientId)
            );
            return {
              pendingMeals: [...pendingMeals, ...localPendingMeals],
              unreadConsultations,
            };
          }
        } catch (e) {
          console.warn('[dataService] Supabase getPendingReviews error, fallback to local:', e);
        }
      }
    }

    const meals = readLocal<MealRecord[]>(STORAGE_KEYS.MEALS, defaultMealRecords);
    const consultations = readLocal<Consultation[]>(STORAGE_KEYS.CONSULTATIONS, defaultConsultations);
    const pendingMeals = meals.filter((m) => m.status === 'ai_proposed');
    const unreadConsultations = consultations.filter((c) => !c.isRead && c.sender === 'patient');
    return { pendingMeals, unreadConsultations };
  },

  /**
  /**
   * サーバーサイドAI API呼び出し用スタッフ認証ヘッダー構築
   */
  async getStaffApiHeaders(): Promise<Record<string, string>> {
    const token = await authService.getAccessToken();
    if (!token) {
      throw new Error('スタッフ認証トークンが見つかりません。スタッフとして再度ログインしてください。');
    }

    const { url, anonKey } = getSupabaseEnv();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    };

    if (anonKey) {
      headers['X-Supabase-Anon-Key'] = anonKey;
    }
    if (url) {
      headers['X-Supabase-Url'] = url;
    }

    return headers;
  },

  /**
   * Gemini AIによる食事内容の栄養解析
   * ※サーバーサイドAPI (/api/analyze-meal) を経由して呼び出し
   */
  async analyzeMealWithAI(mealText: string, mealQuantity?: string): Promise<MealAnalysisResult> {
    const headers = await this.getStaffApiHeaders();

    const response = await fetch('/api/analyze-meal', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        mealText,
        mealQuantity: mealQuantity?.trim() || undefined,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `HTTP エラー: ${response.status}`);
    }

    const data: MealAnalysisResult = await response.json();
    return data;
  },

  /**
   * Gemini AIによる食事写真の栄養解析
   * ※サーバーサイドAPI (/api/analyze-meal) を経由して呼び出し
   */
  async analyzeMealPhotoWithAI(
    imageBase64: string,
    imageMimeType: string = 'image/jpeg',
    noteText?: string
  ): Promise<MealAnalysisResult> {
    const headers = await this.getStaffApiHeaders();

    const response = await fetch('/api/analyze-meal', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        imageBase64,
        imageMimeType,
        mealText: noteText || undefined,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `HTTP エラー: ${response.status}`);
    }

    const data: MealAnalysisResult = await response.json();
    return data;
  },

  /**
   * Gemini AIによるInBody測定用紙写真の自動数値読み取り
   * ※サーバーサイドAPI (/api/analyze-inbody-sheet) を経由して呼び出し
   * ※抽出値はフォームへの仮反映用。スタッフ確認・編集後に正式保存される安全設計
   * ※写真は一時的な解析のみに使用し、恒久保存・DB保存は行いません
   */
  async analyzeInBodyPhotoWithAI(
    imageBase64: string,
    imageMimeType: string = 'image/jpeg'
  ): Promise<InBodySheetAnalysisResult> {
    const headers = await this.getStaffApiHeaders();

    const response = await fetch('/api/analyze-inbody-sheet', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        imageBase64,
        imageMimeType,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `HTTP エラー: ${response.status}`);
    }

    const data: InBodySheetAnalysisResult = await response.json();
    return data;
  },

  /**
   * Gemini AIによる1週間の食事アドバイス文章生成
   * ※サーバーサイドAPI (/api/generate-meal-advice) を経由して呼び出し
   * ※スタッフが明示的にボタンを押した時のみ実行（無料枠・安全設計）
   */
  async generateWeeklyMealAdvice(
    payload: {
      period: {
        startDateStr: string;
        endDateStr: string;
        formattedPeriod: string;
      };
      summary: {
        totalDays: number;
        recordedDaysCount: number;
        noRecordDaysCount: number;
        confirmedMealsCount: number;
        pendingMealsCount: number;
        validConfirmedDaysCount: number;
      };
      calorieAnalysis: {
        targetCalories: number | null;
        formattedTargetCalories: string;
        averageCalories: number | null;
        formattedAverageCalories: string;
        diffAverageCalories: number | null;
        formattedDiffAverageCalories: string;
      };
      pfcAnalysis: {
        targetProtein: number | null;
        formattedTargetProtein: string;
        averageProtein: number | null;
        formattedAverageProtein: string;
        diffAverageProtein: number | null;
        formattedDiffAverageProtein: string;
        targetFat: number | null;
        formattedTargetFat: string;
        averageFat: number | null;
        formattedAverageFat: string;
        diffAverageFat: number | null;
        formattedDiffAverageFat: string;
        targetCarbs: number | null;
        formattedTargetCarbs: string;
        averageCarbs: number | null;
        formattedAverageCarbs: string;
        diffAverageCarbs: number | null;
        formattedDiffAverageCarbs: string;
      };
      inBodyComparison?: {
        hasInBodyData: boolean;
        formattedStartWeight?: string;
        startDateText?: string | null;
        formattedEndWeight?: string;
        endDateText?: string | null;
        formattedWeightDiff?: string;
        note?: string;
      };
      daysSummary?: Array<{
        dateStr: string;
        dayOfWeek: string;
        formattedDate: string;
        dayStatusText: string;
        mealCount: number;
        formattedCalories: string;
      }>;
      patientInfo?: {
        age?: number;
        gender?: string;
        targetCalories?: number | null;
        geneticTest?: {
          status: string;
          type?: string;
          typeLabel?: string;
          testedGene?: string;
          notes?: string;
        };
      };
      customStaffNote?: string;
    }
  ): Promise<WeeklyMealAiAdviceResult> {
    const headers = await this.getStaffApiHeaders();

    const response = await fetch('/api/generate-meal-advice', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `HTTP エラー: ${response.status}`);
    }

    const data: WeeklyMealAiAdviceResult = await response.json();
    return data;
  },

  /**
   * Gemini AIによる毎日の食事アドバイス生成（カロリー・PFC分析）
   * ※サーバーサイドAPI (/api/generate-daily-meal-advice) を経由して呼び出し
   * ※スタッフが明示的にボタンを押した時のみ実行
   */
  async generateDailyMealAdvice(payload: {
    targetDateStr: string;
    target: {
      calories: number | null;
      formattedCalories: string;
      source: string;
      sourceLabel: string;
      pfcMode: 'auto' | 'custom';
      protein: number | null;
      formattedProtein: string;
      fat: number | null;
      formattedFat: string;
      carbs: number | null;
      formattedCarbs: string;
      pRatio: number | null;
      fRatio: number | null;
      cRatio: number | null;
    };
    actual: {
      status: string;
      confirmedMealsCount: number;
      pendingMealsCount: number;
      calories: number | null;
      formattedCalories: string;
      protein: number | null;
      formattedProtein: string;
      fat: number | null;
      formattedFat: string;
      carbs: number | null;
      formattedCarbs: string;
    };
    weightBaselines?: {
      currentWeightKg: number | null;
      targetWeightKg: number | null;
      currentWeightBaselineCalories: number | null;
      targetWeightBaselineCalories: number | null;
      calorieAdjustmentWidth: number | null;
      formattedCurrentBaseline: string;
      formattedTargetBaseline: string;
      formattedAdjustmentWidth: string;
    };
    slotCalories?: {
      breakfast: number | null;
      lunch: number | null;
      dinner: number | null;
      snack: number | null;
      breakfastCount: number;
      lunchCount: number;
      dinnerCount: number;
      snackCount: number;
      pendingSlots: string[];
      formattedBreakfast: string;
      formattedLunch: string;
      formattedDinner: string;
      formattedSnack: string;
    };
    progress?: {
      isInProgress: boolean;
      isDinnerOrSnackMissing: boolean;
      hasSnackRecords: boolean;
      statusSummaryLabel: string;
    };
    weightProgressContext?: {
      initialWeightKg: number | null;
      currentWeightKg: number | null;
      targetWeightKg: number | null;
      weightChangeFromStartKg: number | null;
      remainingToTargetKg: number | null;
      recentInBodyChangeKg: number | null;
      recentInBodyDaysSpan: number | null;
      latestInBodyDate: string | null;
      activityLevel?: string;
      healthConsiderations?: string[];
    };
    comparison: Record<string, any>;
    mealSlots: {
      recordedConfirmedSlots: string[];
      unrecordedMainSlots: string[];
      nextLikelyMealLabel: string;
    };
    confirmedMeals: Array<{
      id: string;
      mealType: string;
      mealTypeLabel: string;
      mealName: string;
      calories: number;
      protein: number;
      fat: number;
      carbs: number;
      description?: string;
    }>;
    patientInfo?: {
      age?: number;
      gender?: string;
      healthConsiderations?: string[];
      geneticTest?: {
        status: string;
        type?: string;
        typeLabel?: string;
        notes?: string;
      };
    };
    customStaffNote?: string;
  }): Promise<DailyMealAiAdviceResult> {
    const headers = await this.getStaffApiHeaders();

    const response = await fetch('/api/generate-daily-meal-advice', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `HTTP エラー: ${response.status}`);
    }

    const data: DailyMealAiAdviceResult = await response.json();
    return data;
  },

  /**
   * STEP 52: LocalStorage既存患者データの安全なバックアップ取得（JSONエクスポート）
   * 読み取り専用で全患者・食事・InBody・目標・身体測定・相談履歴・監査ログを完全保全
   */
  async exportLocalStorageBackup(): Promise<DietAppBackupData> {
    return backupService.generateBackup();
  },

  /**
   * STEP 52: JSONバックアップファイルのブラウザダウンロード実行
   */
  async downloadLocalStorageBackup(): Promise<{
    filename: string;
    backupData: DietAppBackupData;
    fileSizeBytes: number;
  }> {
    return backupService.downloadBackupJson();
  },
};
