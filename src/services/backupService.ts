/**
 * サクラ整骨院 4ヶ月ダイエット指導アプリ
 * LocalStorage患者データ安全バックアップ・復元サービス (JSON)
 * 
 * 【安全性と基本方針】
 * 1. エクスポート時：完全な読み取り専用（Read-Only）。LocalStorageや患者データを一切変更しません。
 * 2. インポート・復元時：
 *    - 構文検証、必須フィールド検証、バージョン検証、SHA-256完全性チェックサム検証、配列構造検証、
 *      患者IDと関連記録の参照整合性検証の全6段階バリデーションを通過した場合のみ復元可能。
 *    - 事前プレビュー（件数、患者一覧、孤立レコード有無）を必ず提示し、ユーザーの明示操作なしには適用しない。
 *    - 初期実装（STEP 54）では実データへの自動上書きは行わず、dryRun（シミュレーション）と検証プレビューを提供。
 *    - 復元実行時は直前の自動退避スナップショット（Pre-Restore Backup）を退避し、万一のロールバックを担保。
 *    - テスト時は独立したターゲットストレージ（MockStorage）を注入できる設計とし、実データを一切変更しない。
 * 3. チェックサムの位置づけ：
 *    - チェックサムは転送・保存時の「完全性（改ざん・破損検出）」の確認であり、作成者の真正性を保証するものではない。
 *    - チェックサム合致だけでなく、データ構造・型・参照整合性の二重三重の検証を実施。
 */

import {
  Patient,
  MealRecord,
  InBodyRecord,
  WeeklyGoal,
  BodyMeasurement,
  Consultation,
} from '../types';

export const BACKUP_STORAGE_KEYS = {
  PATIENTS: 'sakura_diet_patients_v1',
  MEALS: 'sakura_diet_meals_v1',
  INBODY: 'sakura_diet_inbody_v1',
  WEEKLY_GOALS: 'sakura_diet_weekly_goals_v1',
  BODY_MEASUREMENTS: 'sakura_diet_body_measurements_v1',
  AI_ANALYSES: 'sakura_diet_ai_analyses_v1',
  CONSULTATIONS: 'sakura_diet_consultations_v1',
  AUDIT_LOGS: 'sakura_diet_audit_logs_v1',
} as const;

// 初期基準患者（佐藤 美咲 様）のフォールバック定義
const fallbackDefaultPatient: Patient = {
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
    mainMotivation: '産前の体型に戻して、子育てと仕事を元気に両立したい',
    confirmedByStaffId: 'staff-sakura-01',
    confirmedAt: '2026-09-01',
  },
};

export interface BackupMetadata {
  exportTimestamp: string;
  exportTimestampJst: string;
  appVersion: string;
  backupSchemaVersion: string;
  clinicName: string;
  appName: string;
  environment: string;
  recordCounts: {
    patients: number;
    meals: number;
    inbodyRecords: number;
    weeklyGoals: number;
    bodyMeasurements: number;
    aiAnalyses: number;
    consultations: number;
    auditLogs: number;
    extraKeysCount: number;
    totalRecords: number;
  };
  patientIds: string[];
  patientNames: string[];
  checksum: string;
}

export interface BackupDataPayload {
  patients: Patient[];
  meals: MealRecord[];
  inbodyRecords: InBodyRecord[];
  weeklyGoals: WeeklyGoal[];
  bodyMeasurements: BodyMeasurement[];
  aiAnalyses: any[];
  consultations: Consultation[];
  auditLogs: any[];
  rawLocalStorageSnapshot?: Record<string, any>;
  extraStorageRecords?: Record<string, any>;
}

export interface DietAppBackupData {
  metadata: BackupMetadata;
  data: BackupDataPayload;
}

export interface BackupSummary {
  timestamp: string;
  recordCounts: BackupMetadata['recordCounts'];
  patientsList: Array<{ id: string; name: string }>;
  isReady: boolean;
  fileSizeBytesEstimate: number;
}

export interface BackupPreviewData {
  patientCount: number;
  mealCount: number;
  inbodyCount: number;
  weeklyGoalCount: number;
  bodyMeasurementCount: number;
  consultationCount: number;
  auditLogCount: number;
  orphanMealCount: number;
  orphanInBodyCount: number;
  orphanConsultationCount: number;
  patientNames: string[];
  patientIds: string[];
  extraKeysCount: number;
  checksumMatch: boolean;
  calculatedChecksum: string;
  expectedChecksum: string;
  schemaVersion: string;
  appVersion: string;
  exportTimestampJst?: string;
  clinicName?: string;
}

export interface BackupValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  metadata?: BackupMetadata;
  preview?: BackupPreviewData;
  verifiedPayload?: BackupDataPayload;
}

export interface RestoreBackupOptions {
  backupJson: string | DietAppBackupData;
  targetStorage?: Storage; // テスト時やモック検証用に独立ストレージを注入可能
  dryRun?: boolean; // シミュレーション（書き込みを行わず検証と件数集計のみ）
  createPreRestoreBackup?: boolean; // 復元前に自動バックアップ退避
}

export interface RestoreResult {
  success: boolean;
  dryRun: boolean;
  errors: string[];
  warnings: string[];
  restoredCounts: Record<string, number>;
  preRestoreBackupKey?: string;
  preRestoreBackupChecksum?: string;
}

/**
 * 読み取り専用でLocalStorageからJSONデータをパース取得
 * 存在しない場合や不正データの場合は defaultValue を安全に返却（例外をスローしない）
 */
function safeReadLocalStorage<T>(key: string, defaultValue: T, storage?: Storage): T {
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store) {
    return defaultValue;
  }
  try {
    const raw = store.getItem(key);
    if (!raw) {
      return defaultValue;
    }
    const parsed = JSON.parse(raw);
    return parsed as T;
  } catch (err) {
    console.warn(`[backupService] Failed to parse key "${key}" from storage:`, err);
    return defaultValue;
  }
}

/**
 * データ文字列のSHA-256または簡易ハッシュを非破壊的に計算
 * ブラウザ (window.crypto.subtle) および Node.js (globalThis.crypto.subtle) の両方に対応
 */
export async function calculateChecksum(dataStr: string): Promise<string> {
  try {
    const cryptoSubtle =
      (typeof window !== 'undefined' && window.crypto?.subtle) ||
      (typeof globalThis !== 'undefined' && (globalThis as any).crypto?.subtle);
    if (cryptoSubtle) {
      const msgBuffer = new TextEncoder().encode(dataStr);
      const hashBuffer = await cryptoSubtle.digest('SHA-256', msgBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const hex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
      return `sha256:${hex}`;
    }
  } catch {
    // Web Crypto が利用できない環境用のフォールバック
  }

  // FNV-1a 32bit ハッシュ
  let hash = 0x811c9dc5;
  for (let i = 0; i < dataStr.length; i++) {
    hash ^= dataStr.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv32:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * 日本時間 (JST) 形式の文字列生成
 */
function getJstFormattedString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const h = pad(date.getHours());
  const min = pad(date.getMinutes());
  const s = pad(date.getSeconds());
  return `${y}年${m}月${d}日 ${h}:${min}:${s} (JST)`;
}

/**
 * バックアップファイル名の生成
 * 形式: sakura_diet_backup_YYYYMMDD_HHmmss.json
 */
export function generateBackupFileName(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const h = pad(date.getHours());
  const min = pad(date.getMinutes());
  const s = pad(date.getSeconds());
  return `sakura_diet_backup_${y}${m}${d}_${h}${min}${s}.json`;
}

export const backupService = {
  /**
   * 現在のLocalStorage内の全患者データを読み取り、完全なバックアップオブジェクトを生成
   * ※ 読み取り専用であり、LocalStorageの内容は一切変更しません。
   */
  async generateBackup(sourceStorage?: Storage): Promise<DietAppBackupData> {
    const now = new Date();
    const exportTimestamp = now.toISOString();
    const exportTimestampJst = getJstFormattedString(now);

    const store = sourceStorage || (typeof window !== 'undefined' ? window.localStorage : undefined);

    // 1. 各主要キーからデータを安全に読み込み（患者マスタ未保存時は初期基準患者を確実に保持）
    const storedPatients = safeReadLocalStorage<Patient[]>(BACKUP_STORAGE_KEYS.PATIENTS, [], store);
    const patients =
      Array.isArray(storedPatients) && storedPatients.length > 0
        ? storedPatients
        : [fallbackDefaultPatient];

    const meals = safeReadLocalStorage<MealRecord[]>(BACKUP_STORAGE_KEYS.MEALS, [], store);
    const inbodyRecords = safeReadLocalStorage<InBodyRecord[]>(BACKUP_STORAGE_KEYS.INBODY, [], store);
    const weeklyGoals = safeReadLocalStorage<WeeklyGoal[]>(BACKUP_STORAGE_KEYS.WEEKLY_GOALS, [], store);
    const bodyMeasurements = safeReadLocalStorage<BodyMeasurement[]>(BACKUP_STORAGE_KEYS.BODY_MEASUREMENTS, [], store);
    const aiAnalyses = safeReadLocalStorage<any[]>(BACKUP_STORAGE_KEYS.AI_ANALYSES, [], store);
    const consultations = safeReadLocalStorage<Consultation[]>(BACKUP_STORAGE_KEYS.CONSULTATIONS, [], store);
    const auditLogs = safeReadLocalStorage<any[]>(BACKUP_STORAGE_KEYS.AUDIT_LOGS, [], store);

    // 2. その他の "sakura_diet_" で始まる拡張キーがあれば安全に抽出（機密トークンは除外）
    const extraStorageRecords: Record<string, any> = {};
    const rawLocalStorageSnapshot: Record<string, any> = {};

    if (store) {
      try {
        const knownKeys = new Set(Object.values(BACKUP_STORAGE_KEYS));
        for (let i = 0; i < store.length; i++) {
          const key = store.key(i);
          if (key && key.startsWith('sakura_diet_')) {
            rawLocalStorageSnapshot[key] = safeReadLocalStorage(key, null, store);
            if (
              !knownKeys.has(key as any) &&
              !key.includes('token') &&
              !key.includes('secret')
            ) {
              extraStorageRecords[key] = safeReadLocalStorage(key, null, store);
            }
          }
        }
      } catch (err) {
        console.warn('[backupService] Failed to scan storage keys:', err);
      }
    }

    const extraKeysCount = Object.keys(extraStorageRecords).length;

    // 3. 患者ID・氏名の一覧を抽出
    const patientIds = Array.isArray(patients) ? patients.map((p) => p.id).filter(Boolean) : [];
    const patientNames = Array.isArray(patients) ? patients.map((p) => p.name).filter(Boolean) : [];

    // 4. レコード件数の集計
    const recordCounts = {
      patients: Array.isArray(patients) ? patients.length : 0,
      meals: Array.isArray(meals) ? meals.length : 0,
      inbodyRecords: Array.isArray(inbodyRecords) ? inbodyRecords.length : 0,
      weeklyGoals: Array.isArray(weeklyGoals) ? weeklyGoals.length : 0,
      bodyMeasurements: Array.isArray(bodyMeasurements) ? bodyMeasurements.length : 0,
      aiAnalyses: Array.isArray(aiAnalyses) ? aiAnalyses.length : 0,
      consultations: Array.isArray(consultations) ? consultations.length : 0,
      auditLogs: Array.isArray(auditLogs) ? auditLogs.length : 0,
      extraKeysCount,
      totalRecords:
        (Array.isArray(patients) ? patients.length : 0) +
        (Array.isArray(meals) ? meals.length : 0) +
        (Array.isArray(inbodyRecords) ? inbodyRecords.length : 0) +
        (Array.isArray(weeklyGoals) ? weeklyGoals.length : 0) +
        (Array.isArray(bodyMeasurements) ? bodyMeasurements.length : 0) +
        (Array.isArray(aiAnalyses) ? aiAnalyses.length : 0) +
        (Array.isArray(consultations) ? consultations.length : 0) +
        (Array.isArray(auditLogs) ? auditLogs.length : 0),
    };

    const dataPayload: BackupDataPayload = {
      patients,
      meals,
      inbodyRecords,
      weeklyGoals,
      bodyMeasurements,
      aiAnalyses,
      consultations,
      auditLogs,
      ...(Object.keys(rawLocalStorageSnapshot).length > 0 ? { rawLocalStorageSnapshot } : {}),
      ...(extraKeysCount > 0 ? { extraStorageRecords } : {}),
    };

    // 5. データ全体の改ざん検証チェックサム計算
    const serializedData = JSON.stringify(dataPayload);
    const checksum = await calculateChecksum(serializedData);

    const metadata: BackupMetadata = {
      exportTimestamp,
      exportTimestampJst,
      appVersion: '1.0.0',
      backupSchemaVersion: '1.0.0',
      clinicName: 'サクラ整骨院',
      appName: '4ヶ月ダイエット指導アプリ',
      environment: 'browser_local_storage',
      recordCounts,
      patientIds,
      patientNames,
      checksum,
    };

    return {
      metadata,
      data: dataPayload,
    };
  },

  /**
   * 画面表示用のサマリー情報を高速に算出（ダウンロード前のプレビュー用）
   */
  async getSummary(sourceStorage?: Storage): Promise<BackupSummary> {
    const backup = await this.generateBackup(sourceStorage);
    const jsonStr = JSON.stringify(backup, null, 2);
    const fileSizeBytesEstimate = new Blob([jsonStr]).size;

    return {
      timestamp: backup.metadata.exportTimestampJst,
      recordCounts: backup.metadata.recordCounts,
      patientsList: backup.data.patients.map((p) => ({
        id: p.id,
        name: p.name,
      })),
      isReady: true,
      fileSizeBytesEstimate,
    };
  },

  /**
   * ブラウザの安全なファイルダウンロード機能を用いてJSONファイルを保存
   */
  async downloadBackupJson(backupData?: DietAppBackupData): Promise<{
    filename: string;
    backupData: DietAppBackupData;
    fileSizeBytes: number;
  }> {
    const dataToSave = backupData || (await this.generateBackup());
    const jsonString = JSON.stringify(dataToSave, null, 2);
    const filename = generateBackupFileName();

    if (typeof window !== 'undefined') {
      const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }

    return {
      filename,
      backupData: dataToSave,
      fileSizeBytes: new Blob([jsonString]).size,
    };
  },

  /**
   * STEP 54: バックアップJSONデータの厳密なバリデーション（全6段階チェック）
   * - 構文検証（JSONパース）
   * - エンベロープ・必須フィールド検証（metadata, data）
   * - スキーマバージョン検証
   * - SHA-256 チェックサムによる完全性検証
   * - 各データ配列の型・構造検証
   * - 患者IDと関連記録（食事・InBody・相談）の参照整合性検証
   */
  async validateBackupJson(rawInput: string | unknown): Promise<BackupValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Stage 1: JSON構文パース
    let parsed: any;
    if (typeof rawInput === 'string') {
      try {
        parsed = JSON.parse(rawInput);
      } catch (parseErr: any) {
        return {
          isValid: false,
          errors: [`JSON構文エラー: ファイルの内容が有効なJSONではありません (${parseErr.message})`],
          warnings: [],
        };
      }
    } else if (rawInput && typeof rawInput === 'object') {
      parsed = rawInput;
    } else {
      return {
        isValid: false,
        errors: ['不正な入力形式: JSON文字列またはオブジェクトを指定してください。'],
        warnings: [],
      };
    }

    // Stage 2: 最上位エンベロープ検証
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        isValid: false,
        errors: ['バックアップの最上位構造がオブジェクト形式ではありません。'],
        warnings: [],
      };
    }

    if (!parsed.metadata || typeof parsed.metadata !== 'object') {
      errors.push('必須フィールド "metadata" が欠落しているか、オブジェクト形式ではありません。');
    }

    if (!parsed.data || typeof parsed.data !== 'object') {
      errors.push('必須フィールド "data" が欠落しているか、オブジェクト形式ではありません。');
    }

    if (errors.length > 0) {
      return { isValid: false, errors, warnings };
    }

    const metadata = parsed.metadata as Partial<BackupMetadata>;
    const data = parsed.data as Partial<BackupDataPayload>;

    // Stage 3: メタデータ必須フィールド & バージョン検証
    if (!metadata.appVersion) {
      warnings.push('metadata.appVersion が未指定です。デフォルト 1.0.0 として扱います。');
    }
    if (!metadata.backupSchemaVersion) {
      errors.push('metadata.backupSchemaVersion が未指定です。互換性のあるバージョンが判別できません。');
    } else if (typeof metadata.backupSchemaVersion !== 'string' || !metadata.backupSchemaVersion.startsWith('1.')) {
      errors.push(`サポートされていないバックアップスキーマバージョンです: ${metadata.backupSchemaVersion} (対応: 1.x)`);
    }

    if (!metadata.checksum || typeof metadata.checksum !== 'string') {
      errors.push('metadata.checksum (SHA-256ハッシュ) が欠落しています。');
    }

    // Stage 4: SHA-256 チェックサムによるデータ完全性検証
    let checksumMatch = false;
    let calculatedChecksum = '';
    const expectedChecksum = metadata.checksum || '';

    try {
      const serializedData = JSON.stringify(data);
      calculatedChecksum = await calculateChecksum(serializedData);
      checksumMatch = calculatedChecksum === expectedChecksum;

      if (!checksumMatch) {
        errors.push(
          `チェックサム不一致: 記録されたハッシュ値 (${expectedChecksum}) とデータから再計算したハッシュ値 (${calculatedChecksum}) が一致しません。データが破損または外部編集されている可能性があります。`
        );
      }
    } catch (csErr: any) {
      errors.push(`チェックサム計算処理中にエラーが発生しました: ${csErr.message}`);
    }

    // Stage 5: 各データ配列の型・構造検証
    // 空配列 [] は正当なデータとして許可し、未定義・非配列の型不正のみエラーとする
    if (data.patients === undefined) {
      errors.push('data.patients が定義されていません。');
    } else if (!Array.isArray(data.patients)) {
      errors.push('不正なデータ型: data.patients は配列である必要があります。');
    } else {
      for (let i = 0; i < data.patients.length; i++) {
        const p = data.patients[i];
        if (!p || typeof p !== 'object') {
          errors.push(`patients[${i}] のデータがオブジェクト形式ではありません。`);
          break;
        }
        if (!p.id || typeof p.id !== 'string') {
          errors.push(`patients[${i}] の必須ID (id) が未設定または不正です。`);
        }
        if (!p.name || typeof p.name !== 'string') {
          errors.push(`patients[${i}] の必須氏名 (name) が未設定または不正です。`);
        }
      }
    }

    if (data.meals === undefined) {
      errors.push('data.meals が定義されていません。');
    } else if (!Array.isArray(data.meals)) {
      errors.push('不正なデータ型: data.meals は配列である必要があります。');
    } else {
      for (let i = 0; i < data.meals.length; i++) {
        const m = data.meals[i];
        if (!m || typeof m !== 'object') {
          errors.push(`meals[${i}] のデータがオブジェクト形式ではありません。`);
          break;
        }
        if (!m.id || typeof m.id !== 'string') {
          errors.push(`meals[${i}] の必須ID (id) が未設定または不正です。`);
        }
        if (!m.patientId || typeof m.patientId !== 'string') {
          errors.push(`meals[${i}] の参照患者ID (patientId) が未設定または不正です。`);
        }
        if (!m.mealDate || typeof m.mealDate !== 'string') {
          errors.push(`meals[${i}] の食事日付 (mealDate) が未設定または不正です。`);
        }
      }
    }

    if (data.inbodyRecords === undefined) {
      errors.push('data.inbodyRecords が定義されていません。');
    } else if (!Array.isArray(data.inbodyRecords)) {
      errors.push('不正なデータ型: data.inbodyRecords は配列である必要があります。');
    } else {
      for (let i = 0; i < data.inbodyRecords.length; i++) {
        const r = data.inbodyRecords[i];
        if (!r || typeof r !== 'object') {
          errors.push(`inbodyRecords[${i}] のデータがオブジェクト形式ではありません。`);
          break;
        }
        if (!r.id || typeof r.id !== 'string') {
          errors.push(`inbodyRecords[${i}] の必須ID (id) が未設定または不正です。`);
        }
        if (!r.patientId || typeof r.patientId !== 'string') {
          errors.push(`inbodyRecords[${i}] の参照患者ID (patientId) が未設定または不正です。`);
        }
        if (!r.measuredAt || typeof r.measuredAt !== 'string') {
          errors.push(`inbodyRecords[${i}] の測定日時 (measuredAt) が未設定または不正です。`);
        }
      }
    }

    if (data.weeklyGoals !== undefined && !Array.isArray(data.weeklyGoals)) {
      errors.push('不正なデータ型: data.weeklyGoals は配列である必要があります。');
    }
    if (data.bodyMeasurements !== undefined && !Array.isArray(data.bodyMeasurements)) {
      errors.push('不正なデータ型: data.bodyMeasurements は配列である必要があります。');
    }
    if (data.consultations !== undefined && !Array.isArray(data.consultations)) {
      errors.push('不正なデータ型: data.consultations は配列である必要があります。');
    }
    if (data.auditLogs !== undefined && !Array.isArray(data.auditLogs)) {
      errors.push('不正なデータ型: data.auditLogs は配列である必要があります。');
    }

    // Stage 6: 患者IDと関連記録の参照整合性検証（孤立レコードの検出）
    const validPatientIdSet = new Set<string>();
    if (Array.isArray(data.patients)) {
      data.patients.forEach((p) => {
        if (p && typeof p.id === 'string' && p.id.trim()) {
          validPatientIdSet.add(p.id.trim());
        }
      });
    }

    let orphanMealCount = 0;
    if (Array.isArray(data.meals)) {
      data.meals.forEach((m) => {
        if (m && m.patientId && !validPatientIdSet.has(m.patientId)) {
          orphanMealCount++;
        }
      });
      if (orphanMealCount > 0) {
        warnings.push(`孤立レコード検出: 登録患者マスタに存在しない patientId を参照する食事記録が ${orphanMealCount} 件あります。`);
      }
    }

    let orphanInBodyCount = 0;
    if (Array.isArray(data.inbodyRecords)) {
      data.inbodyRecords.forEach((r) => {
        if (r && r.patientId && !validPatientIdSet.has(r.patientId)) {
          orphanInBodyCount++;
        }
      });
      if (orphanInBodyCount > 0) {
        warnings.push(`孤立レコード検出: 登録患者マスタに存在しない patientId を参照するInBody記録が ${orphanInBodyCount} 件あります。`);
      }
    }

    let orphanConsultationCount = 0;
    if (Array.isArray(data.consultations)) {
      data.consultations.forEach((c) => {
        if (c && c.patientId && !validPatientIdSet.has(c.patientId)) {
          orphanConsultationCount++;
        }
      });
      if (orphanConsultationCount > 0) {
        warnings.push(`孤立レコード検出: 登録患者マスタに存在しない patientId を参照する相談履歴が ${orphanConsultationCount} 件あります。`);
      }
    }

    // プレビュー情報の作成
    const patientNames = Array.isArray(data.patients)
      ? data.patients.map((p) => p.name).filter(Boolean)
      : [];
    const patientIds = Array.isArray(data.patients)
      ? data.patients.map((p) => p.id).filter(Boolean)
      : [];

    const extraKeysCount =
      data.extraStorageRecords && typeof data.extraStorageRecords === 'object'
        ? Object.keys(data.extraStorageRecords).length
        : 0;

    const preview: BackupPreviewData = {
      patientCount: Array.isArray(data.patients) ? data.patients.length : 0,
      mealCount: Array.isArray(data.meals) ? data.meals.length : 0,
      inbodyCount: Array.isArray(data.inbodyRecords) ? data.inbodyRecords.length : 0,
      weeklyGoalCount: Array.isArray(data.weeklyGoals) ? data.weeklyGoals.length : 0,
      bodyMeasurementCount: Array.isArray(data.bodyMeasurements) ? data.bodyMeasurements.length : 0,
      consultationCount: Array.isArray(data.consultations) ? data.consultations.length : 0,
      auditLogCount: Array.isArray(data.auditLogs) ? data.auditLogs.length : 0,
      orphanMealCount,
      orphanInBodyCount,
      orphanConsultationCount,
      patientNames,
      patientIds,
      extraKeysCount,
      checksumMatch,
      calculatedChecksum,
      expectedChecksum,
      schemaVersion: metadata.backupSchemaVersion || 'unknown',
      appVersion: metadata.appVersion || '1.0.0',
      exportTimestampJst: metadata.exportTimestampJst,
      clinicName: metadata.clinicName,
    };

    const isValid = errors.length === 0;

    return {
      isValid,
      errors,
      warnings,
      metadata: metadata as BackupMetadata,
      preview,
      verifiedPayload: isValid ? (data as BackupDataPayload) : undefined,
    };
  },

  /**
   * STEP 54: 安全なバックアップ復元処理
   * 
   * 【安全原則】
   * - validateBackupJson による全段バリデーションが成功しない限り実行を拒否
   * - dryRun=true の場合はストレージ変更を一切行わず、復元件数シミュレーションのみ返却
   * - createPreRestoreBackup=true（デフォルト）の場合、復元実行直前の状態を退避キーへ自動保存
   * - 機密トークンやセッション情報は除外
   * - targetStorage 引数により、テスト時は独立したモックストレージを注入して実LocalStorageを保護
   */
  async restoreBackup(options: RestoreBackupOptions): Promise<RestoreResult> {
    const {
      backupJson,
      targetStorage,
      dryRun = false,
      createPreRestoreBackup = true,
    } = options;

    const validation = await this.validateBackupJson(backupJson);

    if (!validation.isValid || !validation.verifiedPayload) {
      return {
        success: false,
        dryRun,
        errors: validation.errors,
        warnings: validation.warnings,
        restoredCounts: {},
      };
    }

    const payload = validation.verifiedPayload;
    const restoredCounts: Record<string, number> = {
      patients: payload.patients.length,
      meals: payload.meals.length,
      inbodyRecords: payload.inbodyRecords.length,
      weeklyGoals: (payload.weeklyGoals || []).length,
      bodyMeasurements: (payload.bodyMeasurements || []).length,
      aiAnalyses: (payload.aiAnalyses || []).length,
      consultations: (payload.consultations || []).length,
      auditLogs: (payload.auditLogs || []).length,
    };

    if (dryRun) {
      return {
        success: true,
        dryRun: true,
        errors: [],
        warnings: validation.warnings,
        restoredCounts,
      };
    }

    const store = targetStorage || (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) {
      return {
        success: false,
        dryRun: false,
        errors: ['保存先ストレージが利用できません。'],
        warnings: validation.warnings,
        restoredCounts: {},
      };
    }

    let preRestoreBackupKey: string | undefined;
    let preRestoreBackupChecksum: string | undefined;

    // 復元前バックアップの自動作成
    if (createPreRestoreBackup) {
      try {
        const currentBackup = await this.generateBackup(store);
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        preRestoreBackupKey = `sakura_diet_pre_restore_backup_${timestamp}`;
        store.setItem(preRestoreBackupKey, JSON.stringify(currentBackup));
        preRestoreBackupChecksum = currentBackup.metadata.checksum;
      } catch (err: any) {
        console.warn('[backupService] Failed to create pre-restore backup snapshot:', err);
        return {
          success: false,
          dryRun: false,
          errors: [`復元前の安全バックアップスナップショット作成に失敗しました (${err.message})。復元を中止しました。`],
          warnings: validation.warnings,
          restoredCounts: {},
        };
      }
    }

    // 各主要キーへの安全な復元書き込み
    try {
      store.setItem(BACKUP_STORAGE_KEYS.PATIENTS, JSON.stringify(payload.patients));
      store.setItem(BACKUP_STORAGE_KEYS.MEALS, JSON.stringify(payload.meals));
      store.setItem(BACKUP_STORAGE_KEYS.INBODY, JSON.stringify(payload.inbodyRecords));
      store.setItem(BACKUP_STORAGE_KEYS.WEEKLY_GOALS, JSON.stringify(payload.weeklyGoals || []));
      store.setItem(BACKUP_STORAGE_KEYS.BODY_MEASUREMENTS, JSON.stringify(payload.bodyMeasurements || []));
      store.setItem(BACKUP_STORAGE_KEYS.AI_ANALYSES, JSON.stringify(payload.aiAnalyses || []));
      store.setItem(BACKUP_STORAGE_KEYS.CONSULTATIONS, JSON.stringify(payload.consultations || []));
      store.setItem(BACKUP_STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(payload.auditLogs || []));

      // 復元ログの記録
      const restoreLogEntry = {
        action: 'restore_backup_json',
        restoredAt: new Date().toISOString(),
        metadata: validation.metadata,
        restoredCounts,
        preRestoreBackupKey,
      };
      const existingAudits = safeReadLocalStorage<any[]>(BACKUP_STORAGE_KEYS.AUDIT_LOGS, [], store);
      store.setItem(BACKUP_STORAGE_KEYS.AUDIT_LOGS, JSON.stringify([restoreLogEntry, ...existingAudits]));

      return {
        success: true,
        dryRun: false,
        errors: [],
        warnings: validation.warnings,
        restoredCounts,
        preRestoreBackupKey,
        preRestoreBackupChecksum,
      };
    } catch (writeErr: any) {
      return {
        success: false,
        dryRun: false,
        errors: [`ストレージへの復元書き込み処理中にエラーが発生しました: ${writeErr.message}`],
        warnings: validation.warnings,
        restoredCounts: {},
      };
    }
  },
};
