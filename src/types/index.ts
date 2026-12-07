/**
 * サクラ整骨院 4ヶ月ダイエット指導アプリ
 * データモデル・型定義
 */

// ユーザー種別
export type UserRole = 'patient' | 'staff';

// ナビゲーションタブ（患者側）
export type PatientTab = 'home' | 'meal' | 'goal' | 'consultation' | 'settings';

// ナビゲーションタブ（スタッフ側）
export type StaffTab = 'dashboard' | 'patients' | 'patient_detail' | 'pending_reviews';

/**
 * 1. 患者基本情報 (Patient)
 */
export interface Patient {
  id: string;
  name: string;
  nameKana: string;
  gender: 'male' | 'female' | 'other';
  birthDate?: string; // YYYY-MM-DD (未登録時はundefined)
  programStartDate: string; // YYYY-MM-DD
  programEndDate: string; // YYYY-MM-DD (4ヶ月後)
  currentWeek: number; // 1〜16週
  assignedStaffId: string;
  assignedStaffName: string;
  status: 'active' | 'graduated' | 'paused';
  profile: PatientProfile;
  goal?: Goal;
  storageSource?: 'supabase' | 'local'; // STEP 54: 保存先識別（Supabase連携 or 端末保存）
  syncStatus?: 'synced' | 'local_only'; // STEP 54: 同期ステータス（表示用）
}

export interface GuidanceRecordItem {
  id: string;
  recordedAt: string; // ISO 8601
  recordedBy: string;
  content: string;
}

export interface NextGuidancePolicyMeta {
  content: string;
  updatedAt: string; // ISO 8601
  updatedBy: string;
}

/**
 * 2. 患者プロフィール・問診補足 (PatientProfile)
 */
export interface PatientProfile {
  height?: number | null; // cm (未測定・未設定時はundefinedまたはnull)
  initialWeight?: number | null; // kg (未測定・未設定時はundefinedまたはnull)
  currentWeight?: number | null; // kg (明示的未設定時はnull、数値設定時はnumber、未設定初期時はundefined)
  bodyFatPercentage?: number | null; // % (明示的未設定時はnull、数値設定時はnumber、未設定初期時はundefined)
  targetWeight?: number | null; // kg (未設定時はundefinedまたはnull)
  targetBodyFat?: number | null; // % (未測定・未設定時はundefinedまたはnull)
  registeredAge?: number | null; // 年齢（生年月日未登録時用。patient_profiles.notesメタタグに保持）
  occupation?: string;
  activityLevel?: 'sedentary' | 'light' | 'moderate' | 'high' | 'very_high' | string; // 日常活動強度
  allergies?: string[];
  medicalHistory?: string[]; // 既往歴・健康配慮事項
  notes?: string; // 整骨院カルテ等のスタッフメモ
  geneticTest?: GeneticTestMeta | null; // 肥満遺伝子検査結果（メタデータとして安全に保持）
  guidanceRecords?: GuidanceRecordItem[]; // スタッフの指導記録履歴
  nextGuidancePolicy?: NextGuidancePolicyMeta | null; // 次回の指導方針
}

/**
 * 肥満遺伝子検査結果メタデータ定義
 * 実際の整骨院・肥満遺伝子検査サービスで採用されている3大肥満遺伝子分類（β3AR, UCP1, β2AR）
 */
export interface GeneticTestMeta {
  status: 'untested' | 'tested' | 'unknown'; // 未検査, 登録済み（検査結果あり）, 結果不明
  type?: 'apple' | 'pear' | 'banana' | 'standard' | 'other'; // りんご型(糖代謝/内臓脂肪), 洋なし型(脂質代謝/皮下脂肪), バナナ型(タンパク質代謝/筋肉不足), 標準型(リスク変異なし), その他
  testDate?: string; // 検査日・確認日 (YYYY-MM-DD)
  testedGene?: string; // 検査対象遺伝子 (例: β3AR / UCP1 / β2AR)
  notes?: string; // 検査レポート所見・生活指導メモ
  registeredAt?: string; // 登録日時 (ISO 8601)
  registeredByStaffName?: string; // 登録スタッフ氏名
}

export const GENETIC_TYPE_OPTIONS = [
  {
    value: 'apple',
    label: 'りんご型（糖質代謝リスク / β3AR遺伝子変異）',
    shortLabel: 'りんご型（糖代謝リスク）',
    description: '糖質の過剰摂取で内臓脂肪が蓄積しやすい体質傾向。血糖コントロールと主食・甘味の適量指導を重視。',
  },
  {
    value: 'pear',
    label: '洋なし型（脂質代謝リスク / UCP1遺伝子変異）',
    shortLabel: '洋なし型（脂質代謝リスク）',
    description: '脂質の代謝効率が低く皮下脂肪がつきやすい体質傾向。揚げ物・油脂類の控えめと体を温める指導を重視。',
  },
  {
    value: 'banana',
    label: 'バナナ型（タンパク質代謝 / β2AR遺伝子変異）',
    shortLabel: 'バナナ型（筋分解リスク）',
    description: '一度太ると痩せにくく筋肉が落ちやすい体質傾向。毎食十分なタンパク質摂取と筋力維持の指導を重視。',
  },
  {
    value: 'standard',
    label: '標準型（野生型 / 主要リスク変異なし）',
    shortLabel: '標準型（変異なし）',
    description: '特定の代謝リスク変異がなく、摂取カロリーと消費カロリーのバランスが素直に体重に反映されやすい体質。',
  },
  {
    value: 'other',
    label: 'その他・複合型（他機関判定）',
    shortLabel: 'その他・複合型',
    description: '上記以外の複合変異または他検査機関による分類。所見メモに詳細を記載。',
  },
] as const;

/**
 * スタッフ問診・健康管理用 配慮事項選択項目（定義済み定数）
 */
export const HEALTH_CONSIDERATION_OPTIONS = [
  '授乳中',
  '産後',
  '糖尿病・血糖値に関する配慮',
  '服薬中',
  '高血圧',
  '腎疾患',
  'その他',
] as const;

export type HealthConsiderationOption = typeof HEALTH_CONSIDERATION_OPTIONS[number];

/**
 * スタッフ確定の個別目標カロリーメタデータ
 * patient_profiles.notes 内の <!--__PATIENT_METRICS__:{...}--> に安全に保持される
 */
export interface CalorieConfirmationMeta {
  isConfirmed: boolean;
  confirmedCalories: number; // goals.target_daily_calories と突合するための数値
  reasonCategory:
    | 'doctor_order' // 主治医等の指示
    | 'health_condition' // 健康状態への配慮
    | 'lactation_postpartum' // 授乳・産後への配慮
    | 'individual_plan' // 個別指導計画
    | 'other'; // その他
  reasonDetail: string; // 確定理由・留意事項（必須）
  confirmedByStaffId: string; // 確定スタッフID
  confirmedByStaffName: string; // 確定スタッフ氏名
  confirmedAt: string; // 確定日時 (ISO 8601 string)
}

export const CALORIE_CONFIRMATION_REASONS = [
  { value: 'doctor_order', label: '主治医等の指示（医療機関）' },
  { value: 'health_condition', label: '健康状態への配慮（糖尿病・血糖・血圧等）' },
  { value: 'lactation_postpartum', label: '授乳・産後への配慮（エネルギー付加量等）' },
  { value: 'individual_plan', label: '個別指導計画（緩やかな減量・生活状況）' },
  { value: 'other', label: 'その他（カルテ個別判断）' },
] as const;

/**
 * 3. 日常の身体計測記録 (BodyMeasurement)
 */
export interface BodyMeasurement {
  id: string;
  patientId: string;
  measuredAt: string; // ISO 8601 string
  weight: number; // kg
  bodyFatPercentage?: number; // %
  muscleMass?: number; // kg
  waistCircumference?: number; // cm
  notes?: string;
}

export type InBodyRecordType = 'measured' | 'estimated' | 'corrected'; // 「測定値」「推定値」「修正値」

/**
 * InBody編集履歴・監査ログ
 */
export interface InBodyEditAudit {
  updatedAt: string; // ISO 8601
  updatedBy: string; // 変更者（スタッフ名）
  updateReason: string; // 変更理由
  previousData: Partial<InBodyRecord>;
  newData: Partial<InBodyRecord>;
}

/**
 * 4. InBody計測データ (InBodyRecord)
 */
export interface InBodyRecord {
  id: string;
  patientId: string;
  measuredAt: string; // YYYY-MM-DD or ISO string
  recordType: InBodyRecordType; // 「測定値」「推定値」「修正値」
  measurementCondition?: string; // 例: "来院時・施術前", "夕方測定", "空腹時"
  weight?: number; // kg (存在しない場合はundefined = データ不足)
  skeletalMuscleMass?: number; // 骨格筋量 (kg)
  bodyFatMass?: number; // 体脂肪量 (kg)
  bodyFatPercentage?: number; // 体脂肪率 (%)
  bmr?: number; // 基礎代謝量 (kcal)
  totalBodyWater?: number; // 体水分量 (kg / L)
  visceralFatLevel?: number; // 内臓脂肪レベル
  inBodyScore?: number; // InBody点数
  staffComment?: string; // スタッフからの分析フィードバック
  editHistory?: InBodyEditAudit[]; // 過去の編集履歴（削除せず保存）
}

/**
 * 5. 食事記録 (MealRecord)
 */
export interface MealRecord {
  id: string;
  patientId: string;
  mealDate: string; // YYYY-MM-DD
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  mealName: string;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  description?: string;
  createdAt: string;
  aiAnalysisId?: string;
  // AIの提案か、スタッフ確認済みか
  status: 'ai_proposed' | 'staff_confirmed' | 'staff_corrected';
  staffCorrection?: StaffCorrection;
}

/**
 * 6. 運動記録 (ExerciseRecord)
 */
export interface ExerciseRecord {
  id: string;
  patientId: string;
  recordedAt: string;
  exerciseType: string; // 'ウォーキング' | '自重筋トレ' | '整骨院EMS' | 'ストレッチ' 等
  durationMinutes: number;
  estimatedBurnedCalories?: number;
  memo?: string;
}

/**
 * 7. 睡眠記録 (SleepRecord)
 */
export interface SleepRecord {
  id: string;
  patientId: string;
  recordedDate: string; // YYYY-MM-DD
  sleepHours: number;
  quality: 'good' | 'average' | 'poor';
  memo?: string;
}

/**
 * 8. 水分摂取記録 (WaterRecord)
 */
export interface WaterRecord {
  id: string;
  patientId: string;
  recordedDate: string; // YYYY-MM-DD
  amountMl: number;
  targetMl: number;
}

/**
 * 9. 4ヶ月プログラム目標 (Goal)
 */
export interface Goal {
  id: string;
  patientId: string;
  initialWeight?: number | null; // kg
  initialBodyFat?: number | null; // %
  targetWeight?: number | null; // kg
  targetBodyFat?: number | null; // %
  targetDailyCalories: number; // kcal
  targetPfc: {
    protein: number; // g
    fat: number; // g
    carbs: number; // g
    isCustom?: boolean; // スタッフ個別設定フラグ（true: 個別設定、falseまたは未設定で自動モード時は目標カロリー×30/20/50%に自動追従）
  };
  mainMotivation: string; // ダイエットの動機・なりたい姿
  confirmedByStaffId: string;
  confirmedAt: string;
  calorieConfirmation?: CalorieConfirmationMeta | null; // スタッフ確定の個別目標カロリーメタ情報
}

/**
 * 10. 週間目標 (WeeklyGoal)
 */
export interface WeeklyGoal {
  id: string;
  patientId: string;
  weekNumber: number; // 1〜16週
  startDate: string;
  endDate: string;
  actionGoals: string[]; // 例: ["夕食の主食を半分にする", "水分1.5L摂取", "姿勢リセット体操"]
  targetWeightForWeek: number;
  staffComment?: string;
  achieved?: boolean;
}

/**
 * 11. 相談・チャット (Consultation)
 */
export interface Consultation {
  id: string;
  patientId: string;
  sender: 'patient' | 'staff';
  senderName: string;
  message: string;
  category: 'meal' | 'condition' | 'schedule' | 'other';
  createdAt: string;
  isRead: boolean;
}

/**
 * 12. AI分析・提案記録 (AIAnalysis)
 * ※AIは提案のみを行い、直接本番目標やデータを勝手に確定・変更しない
 */
export interface AIAnalysis {
  id: string;
  patientId: string;
  analysisType: 'meal' | 'weekly_summary' | 'trend';
  rawInput: string;
  proposedData: {
    mealName?: string;
    calories?: number;
    protein?: number;
    fat?: number;
    carbs?: number;
    description?: string;
    advice?: string;
  };
  aiRecommendation: string;
  // スタッフのレビュー状況
  status: 'pending_staff_review' | 'approved' | 'rejected' | 'modified';
  createdAt: string;
}

/**
 * 13. スタッフによる確認・確定・修正 (StaffCorrection)
 */
export interface StaffCorrection {
  id: string;
  aiAnalysisId?: string;
  staffId: string;
  staffName: string;
  originalValue?: any;
  correctedValue?: any;
  correctionReason?: string;
  confirmedAt: string;
}

/**
 * 食事分析APIの料理別内訳アイテム
 */
export interface MealAnalysisDishItem {
  dishName: string;
  portion: string;
  ingredients?: string;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
}

/**
 * 食事分析APIレスポンス
 */
export interface MealAnalysisResult {
  mealName: string;
  estimatedPortion?: string;
  isStandardServingFallback?: boolean;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  description?: string;
  items?: MealAnalysisDishItem[];
}

/**
 * 週間食事アドバイスAIレスポンス
 */
export interface WeeklyMealAiAdviceResult {
  advice: string;
  keyPoints: string[];
}

/**
 * 毎日のAI食事アドバイスレスポンス（カロリー中心・統一評価方針対応）
 */
export interface DailyMealAiAdviceResult {
  calorieBreakdownSummary?: {
    breakfastLabel: string;
    lunchLabel: string;
    dinnerLabel: string;
    snackLabel: string | null;
    totalLabel: string;
    targetDiffLabel: string;
    isInProgress: boolean;
  };
  goodPoints: string[];
  improvements: string[];
  nextMealAdvice: {
    whatToEat: string[];
    howMuchToAdjust: string[];
    keyFocus: string;
  };
  targetReviewComment?: string;
  patientMessageText: string;
}

/**
 * InBody測定用紙写真AI自動読み取りレスポンス
 * ※用紙の数値を客観的に抽出した仮入力データ。スタッフ確認・修正を経て正式保存される
 */
export interface InBodySheetAnalysisResult {
  measuredAt?: string | null;
  weight?: number | null;
  skeletalMuscleMass?: number | null;
  bodyFatMass?: number | null;
  bodyFatPercentage?: number | null;
  bmr?: number | null;
  totalBodyWater?: number | null;
  visceralFatLevel?: number | null;
  inBodyScore?: number | null;
  notes?: string;
}

/**
 * 14. スタッフユーザー (StaffUser)
 */
export interface StaffUser {
  id: string;
  authUserId?: string;
  name: string;
  email?: string;
  role: 'admin' | 'staff' | 'view_only';
  title?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * 15. 患者嗜好・目標設定 (PatientPreference)
 */
export interface PatientPreference {
  id: string;
  patientId: string;
  preferredMealStyle?: string;
  notificationEnabled: boolean;
  waterTargetMl: number;
  sleepTargetHours: number;
}

/**
 * 16. 監査ログ (AuditLog)
 */
export interface AuditLog {
  id: string;
  targetTable: string;
  targetRecordId: string;
  action: 'INSERT' | 'UPDATE' | 'DELETE';
  changedByUserId?: string;
  changedByName: string;
  previousData?: Record<string, any>;
  newData?: Record<string, any>;
  changeReason?: string;
  createdAt: string;
}

/**
 * 17. アクセスログ (AccessLog)
 */
export interface AccessLog {
  id: string;
  userId?: string;
  role: string;
  action: string;
  patientId?: string;
  ipAddress?: string;
  userAgent?: string;
  createdAt: string;
}

