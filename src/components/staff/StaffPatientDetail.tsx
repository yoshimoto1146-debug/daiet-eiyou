import React, { useState, useMemo, useEffect } from 'react';
import {
  Patient,
  InBodyRecord,
  MealRecord,
  StaffCorrection,
  WeeklyGoal,
  InBodyRecordType,
  HEALTH_CONSIDERATION_OPTIONS,
  CALORIE_CONFIRMATION_REASONS,
  CalorieConfirmationMeta,
  Consultation,
  GeneticTestMeta,
  GENETIC_TYPE_OPTIONS,
} from '../../types';
import {
  UserCheck,
  Activity,
  Utensils,
  Calendar,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  PlusCircle,
  Edit3,
  Clock,
  ChevronDown,
  ChevronUp,
  History,
  X,
  Loader2,
  User,
  Scale,
  TrendingDown,
  TrendingUp,
  Trash2,
  Flame,
  Target,
  PieChart,
  Sparkles,
  Bell,
  ListOrdered,
  LayoutDashboard,
  AlertTriangle,
  MessageSquare,
  Send,
  ShieldCheck,
  Dna,
  Printer,
  Camera,
  ArrowLeft,
  FileText,
} from 'lucide-react';
import { dataService } from '../../services/dataService';
import {
  calculateBmr,
  calculateAgeFromBirthDate,
  calculateTdee,
  getActivityLevelLabel,
  calculateDailyCalorieBalance,
  calculateDailyPfcBalance,
  calculateWeightLossPace,
  calculateWeightLossDuration,
  compareWeightLossDurationWithCourse,
  calculateRequiredWeeklyWeightLoss,
  calculateSixteenWeekProjectedWeight,
  calculateWeeklyWeightProjection,
  calculateWeeklyWeightComparison,
  calculateSixteenWeekDietProgress,
  calculateDailyNutritionComparison,
  compareInBodyWithEstimatedBmr,
} from '../../utils/bmrCalculator';
import { calculateLogicalTargetCalories } from '../../utils/calorieTargetCalculator';
import { WeeklyWeightComparisonChart } from './WeeklyWeightComparisonChart';
import { SixteenWeekDietProgressCard } from './SixteenWeekDietProgressCard';
import { DailyNutritionComparisonCard } from './DailyNutritionComparisonCard';
import { DailyMealGuidanceSection } from './DailyMealGuidanceSection';
import { WeeklyMealAnalysisSection } from './WeeklyMealAnalysisSection';
import { MealEditModal } from './MealEditModal';
import { StaffMealPhotoAnalyzer } from './StaffMealPhotoAnalyzer';
import { StaffInBodyPhotoReader } from './StaffInBodyPhotoReader';
import { FourMonthDietOverviewDashboard } from './FourMonthDietOverviewDashboard';
import { SixteenWeekPlanSheetModal } from './SixteenWeekPlanSheetModal';
import { InBodyProgressChart } from '../patient/InBodyProgressChart';
import { StaffMealTextModal } from './StaffMealTextModal';
import type { InBodySheetAnalysisResult } from '../../types';
import {
  validateInBodyExtractedData,
  type InBodyValidationResult,
} from '../../utils/inbodyValidation';

interface StaffPatientDetailProps {
  patient: Patient;
  inBodyRecords: InBodyRecord[];
  meals: MealRecord[];
  weeklyGoals: WeeklyGoal[];
  onConfirmMeal: (mealId: string) => Promise<void>;
  onCorrectMeal?: (
    mealId: string,
    correctedData: Partial<MealRecord>,
    reason: string
  ) => Promise<void>;
  onDeleteMeal?: (mealId: string) => Promise<void>;
  onAddInBodyRecord: (
    record: Omit<InBodyRecord, 'id' | 'editHistory'>
  ) => Promise<void>;
  onUpdateInBodyRecord: (
    id: string,
    updatedFields: Partial<InBodyRecord>,
    reason: string
  ) => Promise<void>;
  onDeleteInBodyRecord?: (id: string) => Promise<void>;
  onDeletePatient?: (patientId: string) => Promise<void>;
  onPatientUpdated?: (updatedPatient: Patient) => Promise<void>;
  onMealsUpdated?: () => Promise<void> | void;
  consultations?: Consultation[];
  onConsultationsUpdated?: () => Promise<void> | void;
  onBackToPatients?: () => void;
}

export const StaffPatientDetail: React.FC<StaffPatientDetailProps> = ({
  patient,
  inBodyRecords,
  meals,
  weeklyGoals,
  onConfirmMeal,
  onCorrectMeal,
  onDeleteMeal,
  onAddInBodyRecord,
  onUpdateInBodyRecord,
  onDeleteInBodyRecord,
  onDeletePatient,
  onPatientUpdated,
  onMealsUpdated,
  consultations = [],
  onConsultationsUpdated,
  onBackToPatients,
}) => {
  const [activeTab, setActiveTab] = useState<
    'basic_goal' | 'meal_management' | 'weight_body' | 'progress_guidance'
  >('basic_goal');

  // 16週ダイエット指導計画シート 印刷・PDF出力モーダル
  const [isPlanSheetModalOpen, setIsPlanSheetModalOpen] = useState(false);

  // 個別患者削除ステート
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeletingPatient, setIsDeletingPatient] = useState(false);
  const [deletePatientError, setDeletePatientError] = useState<string | null>(null);

  const handleConfirmDeletePatient = async () => {
    if (patient.id === 'patient-001') {
      setDeletePatientError('初期基準患者（佐藤 美咲 様 / patient-001）は保護対象のため削除できません。');
      return;
    }

    setIsDeletingPatient(true);
    setDeletePatientError(null);
    try {
      if (onDeletePatient) {
        await onDeletePatient(patient.id);
      } else {
        await dataService.deletePatient(patient.id);
      }
      setIsDeleteModalOpen(false);
    } catch (err: any) {
      console.error('Failed to delete patient:', err);
      setDeletePatientError(err?.message || '患者カルテの削除に失敗しました。');
    } finally {
      setIsDeletingPatient(false);
    }
  };
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [editingMeal, setEditingMeal] = useState<MealRecord | null>(null);
  const [isMealEditModalOpen, setIsMealEditModalOpen] = useState(false);
  const [mealToDelete, setMealToDelete] = useState<MealRecord | null>(null);
  const [isDeletingMeal, setIsDeletingMeal] = useState(false);
  const [deleteMealError, setDeleteMealError] = useState<string | null>(null);
  const [isMealTextModalOpen, setIsMealTextModalOpen] = useState(false);
  const [textModalDefaultMealType, setTextModalDefaultMealType] = useState<
    MealRecord['mealType']
  >('breakfast');
  const [isMealPhotoModalOpen, setIsMealPhotoModalOpen] = useState(false);
  const [photoModalDefaultMealType, setPhotoModalDefaultMealType] = useState<
    MealRecord['mealType']
  >('breakfast');
  const [mealCategoryFilter, setMealCategoryFilter] = useState<
    'all' | 'pending' | 'breakfast' | 'lunch' | 'dinner' | 'snack'
  >('all');
  const [mealFeedbackMessage, setMealFeedbackMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [nutritionComparisonDate, setNutritionComparisonDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [weeklyAnalysisEndDate, setWeeklyAnalysisEndDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );

  const [guidanceContentInput, setGuidanceContentInput] = useState('');
  const [isSavingGuidanceRecord, setIsSavingGuidanceRecord] = useState(false);
  const [guidanceRecordFeedback, setGuidanceRecordFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [nextPolicyInput, setNextPolicyInput] = useState(
    patient.profile?.nextGuidancePolicy?.content || ''
  );
  const [isSavingNextPolicy, setIsSavingNextPolicy] = useState(false);
  const [nextPolicyFeedback, setNextPolicyFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // 患者が切り替わった場合、カルテの表示タブと一時入力状態を安全リセット
  useEffect(() => {
    setActiveTab('basic_goal');
    setGuidanceContentInput('');
    setGuidanceRecordFeedback(null);
    setNextPolicyFeedback(null);
  }, [patient.id]);

  useEffect(() => {
    setNextPolicyInput(patient.profile?.nextGuidancePolicy?.content || '');
  }, [patient.id, patient.profile?.nextGuidancePolicy?.content]);

  // データ取り違え防止の多重防御（カルテ患者IDと厳密に一致するレコードのみを対象化）
  const safeMeals = useMemo(
    () => meals.filter((m) => m.patientId === patient.id),
    [meals, patient.id]
  );
  const safeInBodyRecords = useMemo(
    () => inBodyRecords.filter((r) => r.patientId === patient.id),
    [inBodyRecords, patient.id]
  );

  // 食事確認待ちリスト（未確定のai_proposed状態の食事、食事日降順・登録日時降順）
  const patientPendingMeals = useMemo(() => {
    return safeMeals
      .filter((m) => m.status === 'ai_proposed')
      .sort((a, b) => {
        const dateDiff = b.mealDate.localeCompare(a.mealDate);
        if (dateDiff !== 0) return dateDiff;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
  }, [safeMeals]);

  // フィルター適用後の食事リスト
  const filteredMeals = useMemo(() => {
    if (mealCategoryFilter === 'all') return safeMeals;
    if (mealCategoryFilter === 'pending') return patientPendingMeals;
    return safeMeals.filter((m) => m.mealType === mealCategoryFilter);
  }, [safeMeals, mealCategoryFilter, patientPendingMeals]);

  // 最新のInBody測定記録から現在体重と体脂肪率を取得（日付の新しい順に最初の非NULL値を取得）
  const sortedInBody = useMemo(() => {
    return [...safeInBodyRecords].sort(
      (a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime()
    );
  }, [safeInBodyRecords]);
  const latestRecordWithWeight = sortedInBody.find((r) => r.weight != null);
  const latestRecordWithFat = sortedInBody.find((r) => r.bodyFatPercentage != null);

  // 現在体重の表示値の決定（現在値とInBody履歴の明確な分離）:
  // 1. カルテ基本データ (patient.profile.currentWeight) が明示的に設定されている場合:
  //    - null = 明示的に「未設定」（過去のInBody履歴があってもカルテ現在体重は未設定）
  //    - number = その数値 (kg)
  // 2. patient.profile.currentWeight が未設定(undefined)の初期状態の場合のみ:
  //    - 最新InBody記録のweight、それもなければ初期体重(initialWeight)にフォールバック
  const currentWeightExplicit = patient.profile?.currentWeight;
  const effectiveWeight: number | null | undefined =
    currentWeightExplicit !== undefined
      ? currentWeightExplicit
      : (latestRecordWithWeight?.weight ?? patient.profile?.initialWeight ?? null);

  // 体脂肪率の表示値の決定（現在値とInBody履歴の明確な分離）:
  // 1. カルテ基本データ (patient.profile.bodyFatPercentage) が明示的に設定されている場合:
  //    - null = 明示的に「未設定」（過去のInBody履歴があってもカルテ体脂肪率は未設定）
  //    - number = その数値 (%)
  // 2. patient.profile.bodyFatPercentage が未設定(undefined)の初期状態の場合のみ:
  //    - 最新InBody記録のbodyFatPercentage、それもなければ目標初期体脂肪率にフォールバック
  const currentBodyFatExplicit = patient.profile?.bodyFatPercentage;
  const effectiveBodyFat: number | null | undefined =
    currentBodyFatExplicit !== undefined
      ? currentBodyFatExplicit
      : (latestRecordWithFat?.bodyFatPercentage ?? patient.goal?.initialBodyFat ?? null);

  // 目標体重 (カルテ登録値またはゴール設定値)
  const effectiveTargetWeight = patient.profile?.targetWeight ?? patient.goal?.targetWeight ?? null;

  // 基礎代謝（BMR）計算: Harris-Benedict式（改訂版）※参考身体指標表示用
  // 身長・体重・年齢・性別のいずれかが未設定・不正な場合は計算せず null（未計算）
  const calculatedBmr = calculateBmr({
    height: patient.profile?.height,
    weight: effectiveWeight,
    gender: patient.gender,
    birthDate: patient.birthDate,
  });
  const calculatedAge = calculateAgeFromBirthDate(patient.birthDate);
  const effectiveDisplayAge =
    calculatedAge !== null ? calculatedAge : (patient.profile?.registeredAge ?? null);

  // 1日の消費カロリー（TDEE）計算: BMR × 活動係数 ※参考身体指標表示用
  // BMR未計算、または活動量未設定・不正値の場合は未計算（null）
  const calculatedTdee = calculateTdee(calculatedBmr, patient.profile?.activityLevel);

  // 個別目標カロリー設定・変更モーダル状態
  const [isCalorieConfirmModalOpen, setIsCalorieConfirmModalOpen] = useState(false);
  const [calorieModalInput, setCalorieModalInput] = useState<string>('');
  const [calorieModalReasonCat, setCalorieModalReasonCat] = useState<
    'doctor_order' | 'health_condition' | 'lactation_postpartum' | 'individual_plan' | 'other'
  >('doctor_order');
  const [calorieModalReasonDetail, setCalorieModalReasonDetail] = useState<string>('');
  const [calorieModalError, setCalorieModalError] = useState<string | null>(null);
  const [isSubmittingCalorieConfirm, setIsSubmittingCalorieConfirm] = useState(false);

  // 個別目標解除（リセット）確認ダイアログ状態
  const [isClearCalorieModalOpen, setIsClearCalorieModalOpen] = useState(false);
  const [isSubmittingClearCalorie, setIsSubmittingClearCalorie] = useState(false);
  const [clearCalorieError, setClearCalorieError] = useState<string | null>(null);

  // 個別確定目標カロリーの有効性チェック（4つの条件を全て満たす場合のみ確定扱い）
  // 1. patient.goal.calorieConfirmation.isConfirmed === true
  // 2. confirmedCalories が正の数値
  // 3. patient.goal.targetDailyCalories と一致
  // 4. confirmedByStaffName, reasonDetail が存在
  const calorieConf = patient.goal?.calorieConfirmation;
  const isIndividualTargetConfirmed = useMemo(() => {
    if (!calorieConf || !calorieConf.isConfirmed) return false;
    if (typeof calorieConf.confirmedCalories !== 'number' || isNaN(calorieConf.confirmedCalories) || calorieConf.confirmedCalories <= 0) return false;
    if (patient.goal?.targetDailyCalories === undefined || Math.round(calorieConf.confirmedCalories) !== Math.round(patient.goal.targetDailyCalories)) return false;
    if (!calorieConf.reasonDetail || !calorieConf.reasonDetail.trim()) return false;
    return true;
  }, [calorieConf, patient.goal?.targetDailyCalories]);

  // 数値とメタデータに不整合がある場合の警告フラグ
  const hasCalorieConfirmationMismatch = useMemo(() => {
    if (!calorieConf || !calorieConf.isConfirmed) return false;
    if (patient.goal?.targetDailyCalories === undefined) return true;
    return Math.round(calorieConf.confirmedCalories) !== Math.round(patient.goal.targetDailyCalories);
  }, [calorieConf, patient.goal?.targetDailyCalories]);

  // 目標摂取カロリー計算: 目標体重（kg）× 34（ロジカルダイエット方式）
  const calculatedTargetCalories = calculateLogicalTargetCalories(effectiveTargetWeight);

  // 有効な指導目標カロリー（個別確定値優先）
  const effectiveGuidanceCalories = isIndividualTargetConfirmed
    ? calorieConf!.confirmedCalories
    : calculatedTargetCalories;

  // 健康配慮事項の判定
  const patientMedicalHistory = useMemo(() => {
    return Array.isArray(patient.profile?.medicalHistory) ? patient.profile.medicalHistory : [];
  }, [patient.profile?.medicalHistory]);

  const matchedHealthConditions = useMemo(() => {
    return patientMedicalHistory.filter((item) =>
      (HEALTH_CONSIDERATION_OPTIONS as readonly string[]).includes(item)
    );
  }, [patientMedicalHistory]);

  const customMedicalHistory = useMemo(() => {
    return patientMedicalHistory.filter(
      (item) => !(HEALTH_CONSIDERATION_OPTIONS as readonly string[]).includes(item)
    );
  }, [patientMedicalHistory]);

  const hasHealthConditions = patientMedicalHistory.length > 0;
  const isHealthUnconfirmed = patientMedicalHistory.length === 0;

  // 本日の日付 (YYYY-MM-DD)
  const todayDateStr = new Date().toISOString().split('T')[0];

  // InBody実測基礎代謝量と推定基礎代謝量（Harris-Benedict式）の比較
  const inBodyBmrComparison = useMemo(() => {
    return compareInBodyWithEstimatedBmr(inBodyRecords, calculatedBmr);
  }, [inBodyRecords, calculatedBmr]);

  // 1日の目標カロリー・目標PFCと実際の食事記録の比較（今日の目標と実績）
  const dailyNutritionComparison = calculateDailyNutritionComparison(
    patient,
    calculatedTargetCalories,
    meals,
    nutritionComparisonDate,
    inBodyBmrComparison
  );

  // 本日のカロリー収支計算: 実際の摂取カロリー − TDEE
  // 当日の食事記録がない場合や、未確定（AI提案確認待ち等）の場合は「集計中」または「未計算」
  const todayCalorieBalance = calculateDailyCalorieBalance(
    meals,
    todayDateStr,
    calculatedTdee
  );

  // 直近の食事記録日（mealsタブ表示等での参照用）
  const latestMealDate =
    meals.length > 0
      ? [...meals].sort((a, b) => b.mealDate.localeCompare(a.mealDate))[0]?.mealDate
      : null;
  const latestDateCalorieBalance =
    latestMealDate && latestMealDate !== todayDateStr
      ? calculateDailyCalorieBalance(meals, latestMealDate, calculatedTdee)
      : null;

  // 本日のPFCバランス計算: 対象日の食事記録から P, F, C のグラム数とエネルギー比率を集計
  // 食事記録がない場合や、AI提案確認待ち、欠落・不正値がある場合は「集計中」または「未計算」
  const todayPfcBalance = calculateDailyPfcBalance(meals, todayDateStr);

  // 直近の食事記録日のPFCバランス（本日と異なる場合）
  const latestDatePfcBalance =
    latestMealDate && latestMealDate !== todayDateStr
      ? calculateDailyPfcBalance(meals, latestMealDate)
      : null;

  // 理論上の週間減量ペース計算: カロリー収支から 7,200 kcal/kg 基準で理論的ペースを推定
  // カロリー収支が未確定・集計中・未計算の場合は「減量ペース：未計算」
  // プラス収支の場合は「現在はエネルギー収支がプラスのため、減量ペースは算出対象外」
  const todayWeightLossPace = calculateWeightLossPace(todayCalorieBalance);

  // 直近の食事記録日の理論上の減量ペース（本日と異なる場合）
  const latestDateWeightLossPace = latestDateCalorieBalance
    ? calculateWeightLossPace(latestDateCalorieBalance)
    : null;

  // 目標体重までの理論期間（週）計算:
  // 現在の理論ペースが続いた場合に目標体重まで何週間かかるかを数学的に計算
  // currentWeight === targetWeight の場合は「現在、目標体重と同じです」
  // currentWeight < targetWeight の場合は「現在、目標体重を下回っています」
  // 未設定・異常値・ペース未計算等の場合は「目標到達期間：未計算」
  const todayWeightLossDuration = calculateWeightLossDuration(
    effectiveWeight,
    effectiveTargetWeight,
    todayWeightLossPace
  );

  // 直近の食事記録日の理論期間（本日と異なる場合）
  const latestDateWeightLossDuration = latestDateWeightLossPace
    ? calculateWeightLossDuration(
        effectiveWeight,
        effectiveTargetWeight,
        latestDateWeightLossPace
      )
    : null;

  // 4ヶ月（16週間）コース期間との数学的比較:
  // 当院のダイエットコース期間である16週間と理論到達期間（週）を数値比較（純粋な数学的比較のみ、医学的・AI評価なし）
  const todayCourseComparison = compareWeightLossDurationWithCourse(todayWeightLossDuration);

  // 直近食事記録日のコース期間比較（本日と異なる場合）
  const latestDateCourseComparison = latestDateWeightLossDuration
    ? compareWeightLossDurationWithCourse(latestDateWeightLossDuration)
    : null;

  // 16週間で目標体重に到達するために必要な週間減量量の逆算:
  // (currentWeight - targetWeight) / 16 (純粋な数学的逆算のみ、医学的・AI評価なし)
  const todayRequiredWeeklyLoss = calculateRequiredWeeklyWeightLoss(
    effectiveWeight,
    effectiveTargetWeight,
    todayWeightLossPace.status === 'calculable' ? todayWeightLossPace.weeklyWeightLossKg : null
  );

  // 直近食事記録日の必要減量ペース計算（直近の理論ペースと比較）
  const latestDateRequiredWeeklyLoss = calculateRequiredWeeklyWeightLoss(
    effectiveWeight,
    effectiveTargetWeight,
    latestDateWeightLossPace?.status === 'calculable' ? latestDateWeightLossPace.weeklyWeightLossKg : null
  );

  // 16週間後の理論上の到達体重シミュレーション:
  // 現在の理論減量ペースが16週間継続した場合の到達体重を数学的に算出（純粋な数学的シミュレーションのみ、医学的・AI評価なし）
  const todayProjectedWeight = calculateSixteenWeekProjectedWeight(
    effectiveWeight,
    todayWeightLossPace,
    effectiveTargetWeight
  );

  // 直近食事記録日の理論ペースに基づく16週間後の到達体重シミュレーション
  const latestDateProjectedWeight = calculateSixteenWeekProjectedWeight(
    effectiveWeight,
    latestDateWeightLossPace,
    effectiveTargetWeight
  );

  // 16週間の週別理論体重推移シミュレーション:
  // 現在の理論減量ペースが16週間一定で継続した場合の週ごとの到達体重（week 0〜16の全17点）を数学的に算出
  const todayWeeklyWeightProjection = calculateWeeklyWeightProjection(
    effectiveWeight,
    todayWeightLossPace,
    effectiveTargetWeight
  );

  // 直近食事記録日の理論ペースに基づく週別理論推移シミュレーション
  const latestDateWeeklyWeightProjection = calculateWeeklyWeightProjection(
    effectiveWeight,
    latestDateWeightLossPace,
    effectiveTargetWeight
  );

  // 16週間の理論推移とInBody実測体重の週別比較:
  // コース開始日(programStartDate)基準で各週の最新実測体重を対応付け（純粋な数値比較のみ、AI評価なし）
  const todayWeightComparison = calculateWeeklyWeightComparison(
    todayWeeklyWeightProjection,
    inBodyRecords,
    patient.programStartDate,
    patient.programEndDate
  );

  // 16週間ダイエット進捗サマリー（現在位置・体重変化・現在週の達成状況）
  const todayDietProgress = calculateSixteenWeekDietProgress(
    patient,
    effectiveWeight,
    effectiveTargetWeight,
    todayWeightComparison,
    todayProjectedWeight,
    todayDateStr
  );

  // 週別理論体重推移（全17週）の詳細アコーディオン開閉
  const [isWeeklyProjectionExpanded, setIsWeeklyProjectionExpanded] = useState(false);


  // 基本身体データ個別編集モーダル管理
  const [isBodyMetricsModalOpen, setIsBodyMetricsModalOpen] = useState(false);
  const [bodyMetricsFormData, setBodyMetricsFormData] = useState({
    height: '',
    initialWeight: '',
    currentWeight: '',
    targetWeight: '',
    bodyFatPercentage: '',
    targetBodyFat: '',
  });
  // フォームを開いた時点の初期値を保持（未変更＝undefined、空欄化＝null を正確に判定するため）
  const [initialBodyMetricsValues, setInitialBodyMetricsValues] = useState({
    height: '',
    initialWeight: '',
    currentWeight: '',
    targetWeight: '',
    bodyFatPercentage: '',
    targetBodyFat: '',
  });
  const [isBodyMetricsSubmitting, setIsBodyMetricsSubmitting] = useState(false);
  const [bodyMetricsErrorMessage, setBodyMetricsErrorMessage] = useState<string | null>(null);

  const openBodyMetricsModal = () => {
    const initVals = {
      height: patient.profile?.height != null ? String(patient.profile.height) : '',
      initialWeight: patient.profile?.initialWeight != null ? String(patient.profile.initialWeight) : '',
      currentWeight: effectiveWeight != null ? String(effectiveWeight) : '',
      targetWeight: patient.profile?.targetWeight != null ? String(patient.profile.targetWeight) : '',
      bodyFatPercentage: effectiveBodyFat != null ? String(effectiveBodyFat) : '',
      targetBodyFat: patient.profile?.targetBodyFat != null ? String(patient.profile.targetBodyFat) : '',
    };
    setBodyMetricsFormData(initVals);
    setInitialBodyMetricsValues(initVals);
    setBodyMetricsErrorMessage(null);
    setIsBodyMetricsModalOpen(true);
  };

  const handleSaveBodyMetrics = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsBodyMetricsSubmitting(true);
    setBodyMetricsErrorMessage(null);

    try {
      // フォーム各項目の状態を明確に判定：
      // - フォームを開いた時点と同じ（未変更） → undefined（既存値を維持）
      // - 値が入っていたが空欄にした（または意図的削除） → null（NULLに更新）
      // - 新しい数値が入っている → number（その値に更新）
      const resolveFieldValue = (currStr: string, initStr: string): number | null | undefined => {
        const currTrim = currStr.trim();
        const initTrim = initStr.trim();
        if (currTrim === initTrim) {
          return undefined; // 変更なし（フォームを開いた時点の値を維持）
        }
        if (currTrim === '') {
          return null; // 元々値があったが空欄にした → NULLに更新（未設定化）
        }
        return parseFloat(currTrim);
      };

      const parsedHeight = resolveFieldValue(bodyMetricsFormData.height, initialBodyMetricsValues.height);
      const parsedInitialWeight = resolveFieldValue(bodyMetricsFormData.initialWeight, initialBodyMetricsValues.initialWeight);
      const parsedCurrentWeight = resolveFieldValue(bodyMetricsFormData.currentWeight, initialBodyMetricsValues.currentWeight);
      const parsedTargetWeight = resolveFieldValue(bodyMetricsFormData.targetWeight, initialBodyMetricsValues.targetWeight);
      const parsedBodyFat = resolveFieldValue(bodyMetricsFormData.bodyFatPercentage, initialBodyMetricsValues.bodyFatPercentage);
      const parsedTargetBodyFat = resolveFieldValue(bodyMetricsFormData.targetBodyFat, initialBodyMetricsValues.targetBodyFat);

      // 全項目が未変更の場合（undefined）は早期判定して完了（DB負荷や無駄なupdated_at更新を防止）
      const hasAnyChanges = [
        parsedHeight,
        parsedInitialWeight,
        parsedCurrentWeight,
        parsedTargetWeight,
        parsedBodyFat,
        parsedTargetBodyFat,
      ].some((v) => v !== undefined);

      if (!hasAnyChanges) {
        setIsBodyMetricsModalOpen(false);
        setEditSuccessToast('変更はありません');
        setTimeout(() => setEditSuccessToast(null), 3000);
        return;
      }

      // 入力値バリデーション（数値の場合のみチェック。null=削除、undefined=維持は許容）
      if (typeof parsedHeight === 'number' && (isNaN(parsedHeight) || parsedHeight <= 0 || parsedHeight > 300)) {
        throw new Error('身長は正の数値（0cm超〜300cm以下）を入力してください。');
      }
      if (typeof parsedInitialWeight === 'number' && (isNaN(parsedInitialWeight) || parsedInitialWeight <= 0 || parsedInitialWeight > 500)) {
        throw new Error('開始時体重は正の数値（0kg超〜500kg以下）を入力してください。');
      }
      if (typeof parsedCurrentWeight === 'number' && (isNaN(parsedCurrentWeight) || parsedCurrentWeight <= 0 || parsedCurrentWeight > 500)) {
        throw new Error('現在体重は正の数値（0kg超〜500kg以下）を入力してください。');
      }
      if (typeof parsedTargetWeight === 'number' && (isNaN(parsedTargetWeight) || parsedTargetWeight <= 0 || parsedTargetWeight > 500)) {
        throw new Error('目標体重は正の数値（0kg超〜500kg以下）を入力してください。');
      }
      if (typeof parsedBodyFat === 'number' && (isNaN(parsedBodyFat) || parsedBodyFat < 0 || parsedBodyFat > 100)) {
        throw new Error('体脂肪率は 0% 〜 100% の範囲で入力してください。');
      }
      if (typeof parsedTargetBodyFat === 'number' && (isNaN(parsedTargetBodyFat) || parsedTargetBodyFat < 0 || parsedTargetBodyFat > 100)) {
        throw new Error('目標体脂肪率は 0% 〜 100% の範囲で入力してください。');
      }

      const res = await dataService.savePatientBodyMetrics({
        patientId: patient.id,
        height: parsedHeight,
        initialWeight: parsedInitialWeight,
        currentWeight: parsedCurrentWeight,
        targetWeight: parsedTargetWeight,
        bodyFatPercentage: parsedBodyFat,
        targetBodyFat: parsedTargetBodyFat,
      });

      const isCloud = dataService.isSupabaseConnected();
      const defaultMsg = isCloud
        ? '基本身体データをSupabaseへ保存しました'
        : '基本身体データを端末に保存しました（未同期）';
      const toastMessage = res.notice || defaultMsg;
      setEditSuccessToast(toastMessage);
      setTimeout(() => setEditSuccessToast(null), 5000);

      if (onPatientUpdated) {
        await onPatientUpdated(res.patient);
      }
    } catch (err: any) {
      console.error('[StaffPatientDetail] Save body metrics error:', err);
      setBodyMetricsErrorMessage(err.message || '基本身体データの保存に失敗しました。');
    } finally {
      setIsBodyMetricsSubmitting(false);
    }
  };

  // カルテ全体編集モーダル管理
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editFormData, setEditFormData] = useState({
    name: '',
    nameKana: '',
    gender: '' as '' | 'female' | 'male' | 'other',
    birthDate: '',
    registeredAge: '',
    height: '',
    initialWeight: '',
    targetWeight: '',
    targetBodyFat: '',
    notes: '',
    selectedHealthOptions: [] as string[],
    customMedicalHistory: [] as string[],
  });
  const [initialEditFormData, setInitialEditFormData] = useState({
    name: '',
    nameKana: '',
    gender: '' as '' | 'female' | 'male' | 'other',
    birthDate: '',
    registeredAge: '',
    height: '',
    initialWeight: '',
    targetWeight: '',
    targetBodyFat: '',
    notes: '',
    selectedHealthOptions: [] as string[],
    customMedicalHistory: [] as string[],
  });
  const [isEditSubmitting, setIsEditSubmitting] = useState(false);
  const [editErrorMessage, setEditErrorMessage] = useState<string | null>(null);
  const [editSuccessToast, setEditSuccessToast] = useState<string | null>(null);

  // カルテ編集モーダルを開く（未設定項目は空欄として読み込む）
  const openEditPatientModal = () => {
    const rawHistory = Array.isArray(patient.profile?.medicalHistory) ? patient.profile.medicalHistory : [];
    const initSelectedHealth = rawHistory.filter((item) => (HEALTH_CONSIDERATION_OPTIONS as readonly string[]).includes(item));
    const initCustomHistory = rawHistory.filter((item) => !(HEALTH_CONSIDERATION_OPTIONS as readonly string[]).includes(item));

    const initVals = {
      name: patient.name || '',
      nameKana: patient.nameKana || '',
      gender: (patient.gender as any) || '',
      birthDate: patient.birthDate && patient.birthDate !== '1900-01-01' ? patient.birthDate : '',
      registeredAge: patient.profile?.registeredAge != null ? String(patient.profile.registeredAge) : '',
      height: patient.profile?.height != null ? String(patient.profile.height) : '',
      initialWeight: patient.profile?.initialWeight != null ? String(patient.profile.initialWeight) : '',
      targetWeight: patient.profile?.targetWeight != null ? String(patient.profile.targetWeight) : '',
      targetBodyFat: patient.profile?.targetBodyFat != null ? String(patient.profile.targetBodyFat) : '',
      notes: patient.profile?.notes || '',
      selectedHealthOptions: initSelectedHealth,
      customMedicalHistory: initCustomHistory,
    };
    setEditFormData(initVals);
    setInitialEditFormData(initVals);
    setEditErrorMessage(null);
    setIsEditModalOpen(true);
  };

  // カルテ編集送信ハンドラー
  const handleSavePatientEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editFormData.name.trim()) {
      setEditErrorMessage('患者氏名を入力してください。');
      return;
    }

    setIsEditSubmitting(true);
    setEditErrorMessage(null);

    try {
      // 3状態解決（数値: 未変更=undefined, 空欄化=null, 数値入力=number）
      const resolveEditFieldValue = (currStr: string, initStr: string): number | null | undefined => {
        const currTrim = currStr.trim();
        const initTrim = initStr.trim();
        if (currTrim === initTrim) {
          return undefined; // 変更なし（フォームを開いた時点の値を維持）
        }
        if (currTrim === '') {
          return null; // 元々値があったが空欄にした → NULLに更新（未設定化）
        }
        return parseFloat(currTrim);
      };

      // 3状態解決（文字列: 未変更=undefined, 空欄化=null, 入力文字列=string）
      const resolveEditStringValue = (currStr: string, initStr: string): string | null | undefined => {
        const currTrim = currStr.trim();
        const initTrim = initStr.trim();
        if (currTrim === initTrim) {
          return undefined; // 変更なし（フォームを開いた時点の値を維持）
        }
        if (currTrim === '') {
          return null; // 元々値があったが空欄にした → 未設定化
        }
        return currTrim;
      };

      const parsedNameKana = resolveEditStringValue(editFormData.nameKana, initialEditFormData.nameKana);
      const parsedGender = editFormData.gender === initialEditFormData.gender ? undefined : (editFormData.gender || undefined);
      const parsedBirthDate = resolveEditStringValue(editFormData.birthDate, initialEditFormData.birthDate);
      const parsedRegisteredAge = resolveEditFieldValue(editFormData.registeredAge, initialEditFormData.registeredAge);
      const parsedNotes = resolveEditStringValue(editFormData.notes, initialEditFormData.notes);

      const parsedHeight = resolveEditFieldValue(editFormData.height, initialEditFormData.height);
      const parsedInitialWeight = resolveEditFieldValue(editFormData.initialWeight, initialEditFormData.initialWeight);
      const parsedTargetWeight = resolveEditFieldValue(editFormData.targetWeight, initialEditFormData.targetWeight);
      const parsedTargetBodyFat = resolveEditFieldValue(editFormData.targetBodyFat, initialEditFormData.targetBodyFat);

      // 健康配慮項目の選択変更判定
      const healthChanged =
        editFormData.selectedHealthOptions.length !== initialEditFormData.selectedHealthOptions.length ||
        editFormData.selectedHealthOptions.some((item) => !initialEditFormData.selectedHealthOptions.includes(item));

      // 全項目が未変更の場合（undefined）は早期判定して完了（DB負荷や無駄なupdated_at更新を防止）
      const hasAnyChanges = [
        editFormData.name.trim() !== initialEditFormData.name.trim(),
        parsedNameKana !== undefined,
        parsedGender !== undefined,
        parsedBirthDate !== undefined,
        parsedRegisteredAge !== undefined,
        parsedHeight !== undefined,
        parsedInitialWeight !== undefined,
        parsedTargetWeight !== undefined,
        parsedTargetBodyFat !== undefined,
        parsedNotes !== undefined,
        healthChanged,
      ].some(Boolean);

      if (!hasAnyChanges) {
        setIsEditModalOpen(false);
        setEditSuccessToast('変更はありません');
        setTimeout(() => setEditSuccessToast(null), 3000);
        return;
      }

      if (
        typeof parsedRegisteredAge === 'number' &&
        (isNaN(parsedRegisteredAge) || !Number.isInteger(parsedRegisteredAge) || parsedRegisteredAge < 1 || parsedRegisteredAge > 130)
      ) {
        throw new Error('年齢は 1〜130 の整数で入力してください。');
      }
      if (typeof parsedHeight === 'number' && (isNaN(parsedHeight) || parsedHeight <= 0 || parsedHeight > 300)) {
        throw new Error('身長は正の数値（0cm超〜300cm以下）を入力してください。');
      }
      if (typeof parsedInitialWeight === 'number' && (isNaN(parsedInitialWeight) || parsedInitialWeight <= 0 || parsedInitialWeight > 500)) {
        throw new Error('開始時体重は正の数値（0kg超〜500kg以下）を入力してください。');
      }
      if (typeof parsedTargetWeight === 'number' && (isNaN(parsedTargetWeight) || parsedTargetWeight <= 0 || parsedTargetWeight > 500)) {
        throw new Error('目標体重は正の数値（0kg超〜500kg以下）を入力してください。');
      }
      if (typeof parsedTargetBodyFat === 'number' && (isNaN(parsedTargetBodyFat) || parsedTargetBodyFat < 0 || parsedTargetBodyFat > 100)) {
        throw new Error('目標体脂肪率は 0% 〜 100% の範囲で入力してください。');
      }

      // 既存の非定型既往歴（customMedicalHistory）と選択肢（selectedHealthOptions）を安全にマージ
      const finalMedicalHistory = Array.from(
        new Set([...editFormData.customMedicalHistory, ...editFormData.selectedHealthOptions])
      );

      const updated = await dataService.updatePatient({
        id: patient.id,
        name: editFormData.name.trim(),
        nameKana: parsedNameKana,
        gender: parsedGender,
        birthDate: parsedBirthDate,
        registeredAge: parsedRegisteredAge,
        height: parsedHeight,
        initialWeight: parsedInitialWeight,
        targetWeight: parsedTargetWeight,
        targetBodyFat: parsedTargetBodyFat,
        notes: parsedNotes,
        medicalHistory: healthChanged ? finalMedicalHistory : undefined,
      });

      setIsEditModalOpen(false);
      const isCloud = dataService.isSupabaseConnected();
      setEditSuccessToast(
        isCloud
          ? '患者カルテ情報をSupabaseへ保存・更新しました'
          : '患者カルテ情報を端末に保存・更新しました（未同期）'
      );
      setTimeout(() => setEditSuccessToast(null), 4000);

      if (onPatientUpdated) {
        await onPatientUpdated(updated);
      }
    } catch (err: any) {
      console.error('[StaffPatientDetail] Update patient error:', err);
      setEditErrorMessage(err.message || '患者情報の更新に失敗しました。');
    } finally {
      setIsEditSubmitting(false);
    }
  };

  // InBodyモーダル管理
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'add' | 'edit'>('add');
  const [targetRecordId, setTargetRecordId] = useState<string | null>(null);
  const [inBodyErrorMessage, setInBodyErrorMessage] = useState<string | null>(null);

  // フォームステート
  const [formMeasuredAt, setFormMeasuredAt] = useState('');
  const [formRecordType, setFormRecordType] = useState<InBodyRecordType>('measured');
  const [formCondition, setFormCondition] = useState('来院時・施術前');
  const [formWeight, setFormWeight] = useState<string>('');
  const [formFatPct, setFormFatPct] = useState<string>('');
  const [formFatMass, setFormFatMass] = useState<string>('');
  const [formMuscle, setFormMuscle] = useState<string>('');
  const [formBmr, setFormBmr] = useState<string>('');
  const [formWater, setFormWater] = useState<string>('');
  const [formVisceral, setFormVisceral] = useState<string>('');
  const [formScore, setFormScore] = useState<string>('');
  const [formComment, setFormComment] = useState('');
  const [formEditReason, setFormEditReason] = useState('');

  // InBody用紙写真AI自動読み取り・仮反映ステート
  const [showInBodyPhotoReader, setShowInBodyPhotoReader] = useState(false);
  const [isAiProvisional, setIsAiProvisional] = useState(false);
  const [aiProvisionalWarnings, setAiProvisionalWarnings] = useState<string[]>([]);

  const handleApplyInBodyExtractedData = (data: InBodySheetAnalysisResult) => {
    const valResult = validateInBodyExtractedData(data);
    const sanitized = valResult.sanitizedData;

    if (sanitized.weight != null) setFormWeight(String(sanitized.weight));
    if (sanitized.skeletalMuscleMass != null) setFormMuscle(String(sanitized.skeletalMuscleMass));
    if (sanitized.bodyFatPercentage != null) setFormFatPct(String(sanitized.bodyFatPercentage));
    if (sanitized.bodyFatMass != null) setFormFatMass(String(sanitized.bodyFatMass));
    if (sanitized.bmr != null) setFormBmr(String(sanitized.bmr));
    if (sanitized.totalBodyWater != null) setFormWater(String(sanitized.totalBodyWater));
    if (sanitized.visceralFatLevel != null) setFormVisceral(String(sanitized.visceralFatLevel));
    if (sanitized.inBodyScore != null) setFormScore(String(sanitized.inBodyScore));
    if (sanitized.measuredAt && typeof sanitized.measuredAt === 'string') {
      let mAt = sanitized.measuredAt.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(mAt)) {
        const now = new Date();
        mAt += ` ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      }
      setFormMeasuredAt(mAt);
    }
    setFormRecordType('measured');
    setIsAiProvisional(true);
    setAiProvisionalWarnings(valResult.warnings.map((w) => `${w.label}: ${w.message}`));
  };

  // 相談チャットステート
  const [consultationInputText, setConsultationInputText] = useState('');
  const [isSendingConsultation, setIsSendingConsultation] = useState(false);
  const [consultationError, setConsultationError] = useState<string | null>(null);

  // 該当患者の未読メッセージ件数（sender === 'patient' かつ !isRead）
  const unreadConsultationCount = useMemo(() => {
    return consultations.filter((c) => c.patientId === patient.id && c.sender === 'patient' && !c.isRead).length;
  }, [consultations, patient.id]);

  // スタッフからの相談返信送信
  const handleSendStaffConsultation = async () => {
    if (!consultationInputText.trim()) return;
    setIsSendingConsultation(true);
    setConsultationError(null);
    try {
      await dataService.sendConsultation({
        patientId: patient.id,
        sender: 'staff',
        senderName: '院長 桜井',
        message: consultationInputText.trim(),
        category: 'meal',
      });
      setConsultationInputText('');
      if (onConsultationsUpdated) {
        await onConsultationsUpdated();
      }
    } catch (err: any) {
      console.error('[StaffPatientDetail] Failed to send staff consultation reply:', err);
      setConsultationError(err.message || 'メッセージの送信に失敗しました。');
    } finally {
      setIsSendingConsultation(false);
    }
  };

  // 患者からの未読メッセージをまとめて既読化
  const handleMarkConsultationsRead = async () => {
    try {
      await dataService.markConsultationsAsRead(patient.id);
      if (onConsultationsUpdated) {
        await onConsultationsUpdated();
      }
    } catch (err) {
      console.warn('[StaffPatientDetail] Failed to mark consultations read:', err);
    }
  };

  // 肥満遺伝子検査登録・編集モーダル管理
  const [isGeneticModalOpen, setIsGeneticModalOpen] = useState(false);
  const [geneticStatus, setGeneticStatus] = useState<'untested' | 'tested' | 'unknown'>(
    patient.profile?.geneticTest?.status || 'untested'
  );
  const [geneticType, setGeneticType] = useState<string>(
    patient.profile?.geneticTest?.type || 'apple'
  );
  const [geneticTestDate, setGeneticTestDate] = useState<string>(
    patient.profile?.geneticTest?.testDate || ''
  );
  const [geneticTestedGene, setGeneticTestedGene] = useState<string>(
    patient.profile?.geneticTest?.testedGene || ''
  );
  const [geneticNotes, setGeneticNotes] = useState<string>(
    patient.profile?.geneticTest?.notes || ''
  );
  const [isGeneticSubmitting, setIsGeneticSubmitting] = useState(false);
  const [geneticErrorMessage, setGeneticErrorMessage] = useState<string | null>(null);
  const [geneticSuccessToast, setGeneticSuccessToast] = useState<string | null>(null);

  const openGeneticModal = () => {
    const cur = patient.profile?.geneticTest;
    setGeneticStatus(cur?.status || 'untested');
    setGeneticType(cur?.type || 'apple');
    setGeneticTestDate(cur?.testDate || '');
    setGeneticTestedGene(cur?.testedGene || '');
    setGeneticNotes(cur?.notes || '');
    setGeneticErrorMessage(null);
    setIsGeneticModalOpen(true);
  };

  const handleSaveGeneticRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsGeneticSubmitting(true);
    setGeneticErrorMessage(null);

    try {
      const payload: GeneticTestMeta | null =
        geneticStatus === 'untested'
          ? null
          : {
              status: geneticStatus,
              type: (geneticType as any) || undefined,
              testDate: geneticTestDate.trim() || undefined,
              testedGene: geneticTestedGene.trim() || undefined,
              notes: geneticNotes.trim() || undefined,
            };

      const result = await dataService.saveGeneticTestRecord(patient.id, payload);
      setIsGeneticModalOpen(false);
      setGeneticSuccessToast(result.message || '肥満遺伝子検査情報をカルテに登録・保存しました');
      setTimeout(() => setGeneticSuccessToast(null), 4000);

      if (onPatientUpdated) {
        await onPatientUpdated(result.patient);
      }
    } catch (err: any) {
      console.error('[StaffPatientDetail] Failed to save genetic test record:', err);
      setGeneticErrorMessage(err.message || '遺伝子検査情報の保存に失敗しました。');
    } finally {
      setIsGeneticSubmitting(false);
    }
  };
  const [isSubmitting, setIsSubmitting] = useState(false);

  // InBody削除管理
  const [deletingRecordId, setDeletingRecordId] = useState<string | null>(null);
  const [deleteConfirmRecord, setDeleteConfirmRecord] = useState<InBodyRecord | null>(null);

  const handleDeleteInBodyRecord = async (rec: InBodyRecord) => {
    if (!onDeleteInBodyRecord) return;
    setDeletingRecordId(rec.id);
    setInBodyErrorMessage(null);
    try {
      await onDeleteInBodyRecord(rec.id);
      setDeleteConfirmRecord(null);
      const isCloud = dataService.isSupabaseConnected();
      setEditSuccessToast(
        isCloud
          ? 'InBody測定記録をSupabaseから削除しました'
          : 'InBody測定記録を端末内保存から削除しました'
      );
      setTimeout(() => setEditSuccessToast(null), 4000);
    } catch (err: any) {
      console.error('[StaffPatientDetail] Delete InBody error:', err);
      setInBodyErrorMessage(err.message || 'InBody測定記録の削除に失敗しました。認証状態または権限をご確認ください。');
    } finally {
      setDeletingRecordId(null);
    }
  };

  // 履歴表示アコーディオン
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  const openAddModal = () => {
    setModalMode('add');
    setTargetRecordId(null);
    setInBodyErrorMessage(null);
    const now = new Date();
    const formatted = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    setFormMeasuredAt(formatted);
    setFormRecordType('measured');
    setFormCondition('来院時・施術前');
    setFormWeight('');
    setFormFatPct('');
    setFormFatMass('');
    setFormMuscle('');
    setFormBmr('');
    setFormWater('');
    setFormVisceral('');
    setFormScore('');
    setFormComment('');
    setFormEditReason('');
    setShowInBodyPhotoReader(false);
    setIsAiProvisional(false);
    setAiProvisionalWarnings([]);
    setIsModalOpen(true);
  };

  const openEditModal = (rec: InBodyRecord) => {
    setModalMode('edit');
    setTargetRecordId(rec.id);
    setInBodyErrorMessage(null);
    setFormMeasuredAt(rec.measuredAt);
    setFormRecordType(rec.recordType || 'corrected');
    setFormCondition(rec.measurementCondition || '');
    setFormWeight(rec.weight !== undefined ? String(rec.weight) : '');
    setFormFatPct(rec.bodyFatPercentage !== undefined ? String(rec.bodyFatPercentage) : '');
    setFormFatMass(rec.bodyFatMass !== undefined ? String(rec.bodyFatMass) : '');
    setFormMuscle(rec.skeletalMuscleMass !== undefined ? String(rec.skeletalMuscleMass) : '');
    setFormBmr(rec.bmr !== undefined ? String(rec.bmr) : '');
    setFormWater(rec.totalBodyWater !== undefined ? String(rec.totalBodyWater) : '');
    setFormVisceral(rec.visceralFatLevel !== undefined ? String(rec.visceralFatLevel) : '');
    setFormScore(rec.inBodyScore !== undefined ? String(rec.inBodyScore) : '');
    setFormComment(rec.staffComment || '');
    setFormEditReason('');
    setShowInBodyPhotoReader(false);
    setIsAiProvisional(false);
    setAiProvisionalWarnings([]);
    setIsModalOpen(true);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modalMode === 'edit' && !formEditReason.trim()) {
      setInBodyErrorMessage('変更理由を入力してください（編集履歴として安全に保存されます）。');
      return;
    }

    setIsSubmitting(true);
    setInBodyErrorMessage(null);
    try {
      const payload: Partial<InBodyRecord> = {
        patientId: patient.id,
        measuredAt: formMeasuredAt,
        recordType: formRecordType,
        measurementCondition: formCondition || undefined,
        weight: formWeight ? parseFloat(formWeight) : undefined,
        bodyFatPercentage: formFatPct ? parseFloat(formFatPct) : undefined,
        bodyFatMass: formFatMass ? parseFloat(formFatMass) : undefined,
        skeletalMuscleMass: formMuscle ? parseFloat(formMuscle) : undefined,
        bmr: formBmr ? parseFloat(formBmr) : undefined,
        totalBodyWater: formWater ? parseFloat(formWater) : undefined,
        visceralFatLevel: formVisceral ? parseInt(formVisceral, 10) : undefined,
        inBodyScore: formScore ? parseInt(formScore, 10) : undefined,
        staffComment: formComment || undefined,
      };

      if (modalMode === 'add') {
        await onAddInBodyRecord(payload as Omit<InBodyRecord, 'id' | 'editHistory'>);
      } else if (targetRecordId) {
        await onUpdateInBodyRecord(targetRecordId, payload, formEditReason.trim());
      }

      setIsModalOpen(false);
      const isCloud = dataService.isSupabaseConnected();
      const actionText = modalMode === 'add' ? '保存' : '更新';
      const destText = isCloud ? 'Supabaseへ' : '端末に';
      const syncSuffix = isCloud ? '' : '（未同期）';
      setEditSuccessToast(`InBody測定記録を${destText}${actionText}しました${syncSuffix}`);
      setTimeout(() => setEditSuccessToast(null), 4000);
    } catch (err: any) {
      console.error('[StaffPatientDetail] InBody save error:', err);
      // 失敗時はモーダルを閉じず、入力内容を保持し、エラー理由を表示（成功表示は出さない）
      setInBodyErrorMessage(err.message || '保存に失敗しました。認証状態または権限をご確認ください。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirm = async (mealId: string) => {
    setConfirmingId(mealId);
    setMealFeedbackMessage(null);
    try {
      await onConfirmMeal(mealId);
      if (onMealsUpdated) {
        await onMealsUpdated();
      }
      setMealFeedbackMessage({
        type: 'success',
        text: '食事記録を確認・確定しました。1日の摂取カロリー集計および目標比較に反映されました。',
      });
    } catch (err: any) {
      console.error('[StaffPatientDetail] Confirm meal error:', err);
      setMealFeedbackMessage({
        type: 'error',
        text: err.message || '食事記録の確認確定に失敗しました。',
      });
    } finally {
      setConfirmingId(null);
    }
  };

  const handleOpenEditMeal = (meal: MealRecord) => {
    setEditingMeal(meal);
    setIsMealEditModalOpen(true);
    setMealFeedbackMessage(null);
  };

  const handleSaveMealCorrection = async (
    mealId: string,
    correctedData: Partial<MealRecord>,
    reason: string
  ) => {
    setMealFeedbackMessage(null);
    if (onCorrectMeal) {
      await onCorrectMeal(mealId, correctedData, reason);
    } else {
      await dataService.correctMealRecord(mealId, correctedData, reason, '院長 桜井');
    }
    if (onMealsUpdated) {
      await onMealsUpdated();
    }
    setMealFeedbackMessage({
      type: 'success',
      text: '食事記録を修正・確定しました。1日の摂取カロリー集計および目標比較に反映されました。',
    });
  };

  const handleOpenDeleteMeal = (meal: MealRecord) => {
    setMealToDelete(meal);
    setDeleteMealError(null);
    setMealFeedbackMessage(null);
  };

  const handleConfirmDeleteMeal = async () => {
    if (!mealToDelete) return;
    setIsDeletingMeal(true);
    setDeleteMealError(null);
    const deletedMealName = mealToDelete.mealName;
    try {
      if (onDeleteMeal) {
        await onDeleteMeal(mealToDelete.id);
      } else {
        await dataService.deleteMealRecord(mealToDelete.id);
        if (onMealsUpdated) {
          await onMealsUpdated();
        }
      }
      setMealToDelete(null);
      setMealFeedbackMessage({
        type: 'success',
        text: `食事記録「${deletedMealName}」を削除しました。摂取カロリー集計・記録件数から除外されました。`,
      });
    } catch (err: any) {
      console.error('[StaffPatientDetail] Delete meal error:', err);
      setDeleteMealError(err?.message || '食事記録の削除に失敗しました。');
    } finally {
      setIsDeletingMeal(false);
    }
  };

  const getMealTypeBadge = (type: MealRecord['mealType']) => {
    switch (type) {
      case 'breakfast':
        return {
          label: '朝食',
          className: 'bg-amber-50 text-amber-700 border-amber-200',
        };
      case 'lunch':
        return {
          label: '昼食',
          className: 'bg-blue-50 text-blue-700 border-blue-200',
        };
      case 'dinner':
        return {
          label: '夕食',
          className: 'bg-purple-50 text-purple-700 border-purple-200',
        };
      case 'snack':
        return {
          label: '間食',
          className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        };
      default:
        return {
          label: type,
          className: 'bg-slate-50 text-slate-700 border-slate-200',
        };
    }
  };

  const getMealStatusBadge = (
    status: MealRecord['status'],
    staffCorrection?: StaffCorrection
  ) => {
    switch (status) {
      case 'ai_proposed':
        return (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-300 flex items-center gap-1 shrink-0">
            <Bell className="w-3 h-3 text-amber-600" />
            スタッフ確認待ち
          </span>
        );
      case 'staff_confirmed':
        return (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1 shrink-0">
            <CheckCircle2 className="w-3 h-3 text-emerald-500" />
            スタッフ確認済み
          </span>
        );
      case 'staff_corrected':
        return (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 flex items-center gap-1 shrink-0">
            <Edit3 className="w-3 h-3 text-blue-500" />
            スタッフ修正済み
          </span>
        );
      default:
        return null;
    }
  };

  const getRecordTypeBadge = (type: string) => {
    switch (type) {
      case 'measured':
        return (
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800">
            測定値
          </span>
        );
      case 'estimated':
        return (
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
            推定値
          </span>
        );
      case 'corrected':
        return (
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-800">
            修正値
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-4 pb-20">
      {/* 編集完了通知トースト */}
      {editSuccessToast && (
        <div className="bg-emerald-500 text-white text-xs font-semibold px-4 py-3 rounded-xl shadow-md flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{editSuccessToast}</span>
        </div>
      )}

      {/* 健康配慮・医療安全警告エリア（消去ボタンなし・常時表示） */}
      {hasHealthConditions ? (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 shadow-xs space-y-2.5">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-5 h-5 text-amber-600" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-amber-950">
                  健康上の配慮事項が登録されています
                </h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 border border-amber-300">
                  個別確認必須
                </span>
              </div>
              <p className="text-xs text-amber-900 mt-1 leading-relaxed font-medium">
                健康配慮事項が登録されています。標準計算値を個別に確認された指導目標として扱わず、患者の状態や必要に応じた医療機関からの指示を確認してください。
              </p>

              {/* 登録されている配慮事項一覧 */}
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {matchedHealthConditions.map((item) => (
                  <span
                    key={item}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border ${
                      item.includes('糖尿病') || item.includes('腎疾患')
                        ? 'bg-rose-100 text-rose-900 border-rose-300'
                        : item.includes('授乳') || item.includes('産後') || item.includes('服薬')
                        ? 'bg-amber-100 text-amber-950 border-amber-300'
                        : 'bg-orange-100 text-orange-950 border-orange-300'
                    }`}
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{item}</span>
                  </span>
                ))}
                {customMedicalHistory.map((item, idx) => (
                  <span
                    key={`custom-history-${idx}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white text-slate-800 border border-slate-300"
                  >
                    <span>特記事項: {item}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : isHealthUnconfirmed ? (
        <div className="bg-slate-100 border border-slate-300 rounded-2xl p-3.5 shadow-2xs">
          <div className="flex items-start gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-slate-200 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-4 h-4 text-slate-500" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold text-slate-800">
                  健康情報（既往歴・配慮事項）：未確認
                </h3>
                <span className="text-[9px] font-medium px-1.5 py-0.2 rounded bg-slate-200 text-slate-700">
                  問診未登録
                </span>
              </div>
              <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                健康配慮事項がまだ確認・登録されていません。初回来院時の問診票を確認し、「カルテ編集」から授乳中・服薬・既往歴の有無を登録してください。問診完了まで標準計算値を正式な目標として確定しないでください。
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {/* コンパクト患者カルテヘッダー */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5">
            {onBackToPatients && (
              <button
                type="button"
                onClick={onBackToPatients}
                className="mt-0.5 flex items-center gap-1 bg-slate-100 hover:bg-slate-200 text-slate-700 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>患者一覧</span>
              </button>
            )}
            <div>
              <div className="text-[11px] text-slate-400 font-medium">
                {patient.nameKana || patient.name}
              </div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-rose-600" />
                {patient.name} 様 カルテ
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-full font-bold">
              第 {patient.currentWeek} 週
            </span>
            {patientPendingMeals.length > 0 ? (
              <button
                type="button"
                onClick={() => setActiveTab('meal_management')}
                className="text-[10px] bg-amber-50 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full font-bold flex items-center gap-1 cursor-pointer hover:bg-amber-100 transition-colors"
                title="食事管理へ移動"
              >
                <Bell className="w-3 h-3 text-amber-600" />
                確認待ち {patientPendingMeals.length}件
              </button>
            ) : (
              <span className="text-[10px] bg-slate-50 text-slate-500 border border-slate-200 px-2 py-0.5 rounded-full font-medium flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                確認待ちなし
              </span>
            )}
            {patient.id === 'patient-001' ? (
              <span className="flex items-center gap-1 bg-indigo-50 text-indigo-700 border border-indigo-200 px-2.5 py-1 rounded-xl text-xs font-semibold">
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                <span>基準カルテ (保護中)</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setIsDeleteModalOpen(true);
                  setDeletePatientError(null);
                }}
                className="flex items-center gap-1 bg-white hover:bg-rose-50 text-rose-600 border border-rose-300 hover:border-rose-400 px-2.5 py-1 rounded-xl text-xs font-bold transition-all shadow-2xs active:scale-95 cursor-pointer"
                title="この患者カルテを安全に削除"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                <span>カルテ削除</span>
              </button>
            )}
            <button
              type="button"
              onClick={openEditPatientModal}
              className="flex items-center gap-1 bg-white hover:bg-rose-50 hover:text-rose-600 text-slate-700 border border-slate-300 hover:border-rose-300 px-2.5 py-1 rounded-xl text-xs font-bold transition-all shadow-2xs active:scale-95 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5 text-rose-600" />
              <span>カルテ編集</span>
            </button>
            <button
              type="button"
              onClick={() => setIsPlanSheetModalOpen(true)}
              className="flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white px-3 py-1 rounded-xl text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
              title="ダイエット指導計画シートを印刷・PDF出力"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>計画シート印刷 (PDF)</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4画面カルテタブ切り替え */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-2xs">
        <button
          type="button"
          onClick={() => setActiveTab('basic_goal')}
          className={`py-2.5 px-2 text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'basic_goal'
              ? 'bg-rose-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <User className="w-3.5 h-3.5 shrink-0" />
          <span>① 基本情報・目標</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('meal_management')}
          className={`py-2.5 px-2 text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'meal_management'
              ? 'bg-rose-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Utensils className="w-3.5 h-3.5 shrink-0" />
          <span>② 食事管理</span>
          {patientPendingMeals.length > 0 && (
            <span
              className={`px-1.5 py-0.2 rounded-full text-[9px] font-bold ${
                activeTab === 'meal_management'
                  ? 'bg-white text-rose-700'
                  : 'bg-amber-100 text-amber-900 border border-amber-300'
              }`}
            >
              {patientPendingMeals.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('weight_body')}
          className={`py-2.5 px-2 text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'weight_body'
              ? 'bg-rose-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Scale className="w-3.5 h-3.5 shrink-0" />
          <span>③ 体重・身体管理</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('progress_guidance')}
          className={`py-2.5 px-2 text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'progress_guidance'
              ? 'bg-rose-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
          <span>④ 進捗・指導管理</span>
        </button>
      </div>

      {/* ① 基本情報・目標 タブ */}
      {activeTab === 'basic_goal' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                  <User className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">基本情報・目標</h3>
                  <p className="text-[10px] text-slate-400">患者の基本プロフィールと目標体重・目標カロリー</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openEditPatientModal}
                  className="flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 px-3 py-1.5 rounded-xl text-xs font-bold border border-slate-200 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 text-slate-500" />
                  <span>カルテ情報編集</span>
                </button>
                <button
                  type="button"
                  onClick={openBodyMetricsModal}
                  className="flex items-center gap-1 bg-rose-50 hover:bg-rose-100 text-rose-700 px-3 py-1.5 rounded-xl text-xs font-bold border border-rose-200 cursor-pointer"
                >
                  <Scale className="w-3.5 h-3.5 text-rose-600" />
                  <span>体重・目標編集</span>
                </button>
              </div>
            </div>

            {/* 7つの必須基本項目 */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {/* 1. 患者名 */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                <span className="text-[11px] font-semibold text-slate-500 block">患者名</span>
                <div className="mt-1 text-base font-bold text-slate-900">{patient.name} 様</div>
                <span className="text-[10px] text-slate-400 block mt-0.5">
                  {patient.nameKana || 'フリガナ未登録'}
                </span>
              </div>

              {/* 2. 年齢 */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                <span className="text-[11px] font-semibold text-slate-500 block">年齢</span>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className={`text-base font-bold ${effectiveDisplayAge !== null ? 'text-slate-900' : 'text-slate-400 font-normal'}`}>
                    {effectiveDisplayAge !== null ? effectiveDisplayAge : '未登録'}
                  </span>
                  {effectiveDisplayAge !== null && <span className="text-[10px] text-slate-500">歳</span>}
                </div>
                <span className="text-[10px] text-slate-400 block mt-0.5">
                  {patient.birthDate && patient.birthDate !== '1900-01-01'
                    ? `生年月日: ${patient.birthDate}`
                    : patient.profile?.registeredAge != null
                    ? '年齢登録済み（生年月日未登録）'
                    : '生年月日未登録'}
                </span>
              </div>

              {/* 3. 身長 */}
              <div
                onClick={openBodyMetricsModal}
                className="bg-slate-50 hover:bg-slate-100/80 p-3 rounded-xl border border-slate-100 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-500">身長</span>
                  <Edit3 className="w-3 h-3 text-slate-400 group-hover:text-rose-600" />
                </div>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className={`text-base font-bold ${patient.profile?.height ? 'text-slate-900' : 'text-slate-400 font-normal'}`}>
                    {patient.profile?.height ? patient.profile.height : '未設定'}
                  </span>
                  {patient.profile?.height && <span className="text-[10px] text-slate-500">cm</span>}
                </div>
                <span className="text-[10px] text-slate-400 block mt-0.5">クリックで編集</span>
              </div>

              {/* 4. ダイエット開始時の体重 */}
              <div
                onClick={openBodyMetricsModal}
                className="bg-slate-50 hover:bg-slate-100/80 p-3 rounded-xl border border-slate-100 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-500">開始時体重</span>
                  <Edit3 className="w-3 h-3 text-slate-400 group-hover:text-rose-600" />
                </div>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className={`text-base font-bold ${patient.profile?.initialWeight != null ? 'text-slate-900' : 'text-slate-400 font-normal'}`}>
                    {patient.profile?.initialWeight != null ? patient.profile.initialWeight : '未設定'}
                  </span>
                  {patient.profile?.initialWeight != null && <span className="text-[10px] text-slate-500">kg</span>}
                </div>
                <span className="text-[10px] text-slate-400 block mt-0.5">開始時基準値</span>
              </div>

              {/* 5. 現在の体重 */}
              <div
                onClick={openBodyMetricsModal}
                className="bg-slate-50 hover:bg-slate-100/80 p-3 rounded-xl border border-slate-100 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-500">現在の体重</span>
                  <Edit3 className="w-3 h-3 text-slate-400 group-hover:text-rose-600" />
                </div>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className={`text-base font-bold ${effectiveWeight != null ? 'text-slate-900' : 'text-slate-400 font-normal'}`}>
                    {effectiveWeight != null ? effectiveWeight : '未設定'}
                  </span>
                  {effectiveWeight != null && <span className="text-[10px] text-slate-500">kg</span>}
                </div>
                <span className="text-[10px] text-slate-400 block mt-0.5">
                  {effectiveWeight != null
                    ? (latestRecordWithWeight?.measuredAt
                        ? `${latestRecordWithWeight.measuredAt.split('T')[0] || latestRecordWithWeight.measuredAt.split(' ')[0]} 測定`
                        : patient.profile?.initialWeight != null
                        ? '開始時基準値'
                        : '最新値')
                    : '未設定'}
                </span>
              </div>

              {/* 6. 目標体重 */}
              <div
                onClick={openBodyMetricsModal}
                className="bg-rose-50/50 hover:bg-rose-50 p-3 rounded-xl border border-rose-100 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-rose-800">目標体重</span>
                  <Edit3 className="w-3 h-3 text-rose-400 group-hover:text-rose-700" />
                </div>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className={`text-base font-bold ${effectiveTargetWeight != null ? 'text-rose-700' : 'text-slate-400 font-normal'}`}>
                    {effectiveTargetWeight != null ? effectiveTargetWeight : '未設定'}
                  </span>
                  {effectiveTargetWeight != null && <span className="text-[10px] text-rose-600">kg</span>}
                </div>
                <span className="text-[10px] text-rose-500/80 block mt-0.5">
                  {patient.profile?.initialWeight != null && effectiveTargetWeight != null
                    ? `目標変化 ${(effectiveTargetWeight - patient.profile.initialWeight).toFixed(1)}kg`
                    : 'ゴール目標値'}
                </span>
              </div>

              {/* 7. 目標カロリー */}
              <div
                className={`col-span-2 p-3 rounded-xl border transition-all ${
                  hasCalorieConfirmationMismatch
                    ? 'bg-rose-50/80 border-rose-300 ring-1 ring-rose-300/50'
                    : isIndividualTargetConfirmed
                    ? 'bg-emerald-50/80 border-emerald-300 ring-1 ring-emerald-300/40'
                    : hasHealthConditions
                    ? 'bg-amber-50/70 border-amber-300 ring-1 ring-amber-300/40'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-bold text-slate-700">
                      {isIndividualTargetConfirmed
                        ? '目標カロリー（スタッフ確定済）'
                        : hasHealthConditions || isHealthUnconfirmed
                        ? '目標カロリー（標準計算値・参考）'
                        : '目標カロリー'}
                    </span>
                    {isIndividualTargetConfirmed ? (
                      <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-200 text-emerald-900 border border-emerald-300">
                        スタッフ確認済
                      </span>
                    ) : (hasHealthConditions || isHealthUnconfirmed) ? (
                      <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-200 text-amber-900">
                        参考値
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCalorieModalInput(
                        isIndividualTargetConfirmed && calorieConf?.confirmedCalories
                          ? String(calorieConf.confirmedCalories)
                          : calculatedTargetCalories != null
                          ? String(calculatedTargetCalories)
                          : '1500'
                      );
                      setCalorieModalReasonCat(calorieConf?.reasonCategory || (hasHealthConditions ? 'health_condition' : 'individual_plan'));
                      setCalorieModalReasonDetail(calorieConf?.reasonDetail || '');
                      setCalorieModalError(null);
                      setIsCalorieConfirmModalOpen(true);
                    }}
                    className="flex items-center gap-1 text-[10px] font-bold text-rose-700 hover:text-rose-800 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 px-2 py-0.5 rounded-lg shadow-2xs transition-all cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3 text-rose-600" />
                    <span>{isIndividualTargetConfirmed ? '目標変更' : '個別目標確定'}</span>
                  </button>
                </div>

                <div className="mt-1 flex items-baseline gap-2 flex-wrap">
                  <span
                    className={`text-base font-bold ${
                      effectiveGuidanceCalories != null
                        ? isIndividualTargetConfirmed
                          ? 'text-emerald-800'
                          : 'text-slate-900'
                        : 'text-slate-400 font-normal'
                    }`}
                  >
                    {effectiveGuidanceCalories != null
                      ? `${effectiveGuidanceCalories.toLocaleString()} kcal/日`
                      : '未計算'}
                  </span>
                  {isIndividualTargetConfirmed && !hasCalorieConfirmationMismatch && (
                    <button
                      type="button"
                      onClick={() => setIsClearCalorieModalOpen(true)}
                      className="text-[10px] text-slate-500 hover:text-rose-600 underline cursor-pointer"
                    >
                      確定解除
                    </button>
                  )}
                </div>

                {hasCalorieConfirmationMismatch && (
                  <p className="text-[10px] text-rose-700 mt-1">
                    DB数値目標（{patient.goal?.targetDailyCalories} kcal）と確定メタ情報（{calorieConf?.confirmedCalories} kcal）が一致していません。「目標変更」から再確定してください。
                  </p>
                )}

                {isIndividualTargetConfirmed && !hasCalorieConfirmationMismatch && calorieConf?.reasonDetail && (
                  <p className="text-[10px] text-emerald-900 mt-1">
                    確定理由: {calorieConf.reasonDetail}
                  </p>
                )}
              </div>
            </div>

            {/* プログラム期間 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs bg-slate-50 p-3 rounded-xl border border-slate-100">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">ダイエット開始日</span>
                <span className="font-bold text-slate-900">{patient.programStartDate || '未設定'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">目標終了予定日</span>
                <span className="font-bold text-slate-900">{patient.programEndDate || '未設定'}</span>
              </div>
            </div>

            {/* 健康上の配慮事項・メモ */}
            {Array.isArray(patient.profile?.medicalHistory) && patient.profile.medicalHistory.length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <span className="text-slate-500 block text-[11px] font-semibold mb-1">健康上の配慮事項・既往歴</span>
                <div className="flex flex-wrap gap-1.5">
                  {patient.profile.medicalHistory.map((item, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {patient.profile?.notes && (
              <div className="pt-2 border-t border-slate-100">
                <span className="text-slate-500 block text-[11px] font-semibold mb-1">カルテ・問診メモ</span>
                <p className="text-xs text-slate-700 bg-slate-50 p-2.5 rounded-xl border border-slate-100 whitespace-pre-wrap">
                  {patient.profile.notes}
                </p>
              </div>
            )}
          </div>

          {/* 参考身体・体質データ（既存計算値と遺伝子検査への導線維持） */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-slate-500" />
                参考身体指標・体質情報
              </span>
              <button
                type="button"
                onClick={openGeneticModal}
                className="flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:text-indigo-800 bg-indigo-50/70 hover:bg-indigo-100/70 border border-indigo-200 px-2.5 py-1 rounded-lg transition-all cursor-pointer"
              >
                <Dna className="w-3.5 h-3.5 text-indigo-600" />
                <span>{patient.profile?.geneticTest?.status === 'tested' ? '遺伝子情報変更' : '遺伝子検査登録'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-400 block">基礎代謝（推定）</span>
                <span className="font-bold text-slate-800">
                  {calculatedBmr != null ? `${calculatedBmr.toLocaleString()} kcal/日` : '未計算'}
                </span>
              </div>
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-400 block">1日の消費カロリー</span>
                <span className="font-bold text-slate-800">
                  {calculatedTdee != null ? `${calculatedTdee.toLocaleString()} kcal/日` : '未計算'}
                </span>
              </div>
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-400 block">体脂肪率</span>
                <span className="font-bold text-slate-800">
                  {effectiveBodyFat != null ? `${effectiveBodyFat}%` : '未設定'}
                </span>
              </div>
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-400 block">性別 / 活動量</span>
                <span className="font-semibold text-slate-700">
                  {patient.gender === 'female' ? '女性' : patient.gender === 'male' ? '男性' : '未設定'} / {getActivityLevelLabel(patient.profile?.activityLevel) || '未設定'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ② 食事管理 タブ */}
      {activeTab === 'meal_management' && (
        <div className="space-y-3">
          {mealFeedbackMessage && (
            <div
              className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs font-semibold ${
                mealFeedbackMessage.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border-rose-200'
              }`}
            >
              <div className="flex items-center gap-2">
                {mealFeedbackMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{mealFeedbackMessage.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setMealFeedbackMessage(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <DailyMealGuidanceSection
            patient={patient}
            meals={meals}
            calculatedTargetCalories={calculatedTargetCalories}
            effectiveCurrentWeight={effectiveWeight}
            inBodyRecords={inBodyRecords}
            todayDateStr={todayDateStr}
            selectedDateStr={nutritionComparisonDate}
            onSelectDate={setNutritionComparisonDate}
            onOpenEditMeal={handleOpenEditMeal}
            onConfirmMeal={handleConfirm}
            onRequestDeleteMeal={handleOpenDeleteMeal}
            confirmingId={confirmingId}
            onOpenTextMealModal={(slotType) => {
              if (slotType) {
                setTextModalDefaultMealType(slotType);
              }
              setIsMealTextModalOpen(true);
            }}
            onOpenPhotoMealModal={(slotType) => {
              if (slotType) {
                setPhotoModalDefaultMealType(slotType);
              }
              setIsMealPhotoModalOpen(true);
            }}
            onOpenCalorieReviewModal={() => {
              setCalorieModalInput(
                isIndividualTargetConfirmed && calorieConf?.confirmedCalories
                  ? String(calorieConf.confirmedCalories)
                  : calculatedTargetCalories != null
                  ? String(calculatedTargetCalories)
                  : '1500'
              );
              setCalorieModalReasonCat(
                calorieConf?.reasonCategory ||
                  (hasHealthConditions ? 'health_condition' : 'individual_plan')
              );
              setCalorieModalReasonDetail(calorieConf?.reasonDetail || '');
              setCalorieModalError(null);
              setIsCalorieConfirmModalOpen(true);
            }}
          />
        </div>
      )}

      {/* ③ 体重・身体管理 タブ */}
      {activeTab === 'weight_body' && (
        <div className="space-y-4">
          {/* 体重・目標進捗サマリー（3項目） */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-[11px] font-semibold text-slate-500 block">現在の体重</span>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="text-xl font-extrabold text-slate-900">
                  {effectiveWeight != null ? effectiveWeight.toFixed(1) : '未設定'}
                </span>
                {effectiveWeight != null && <span className="text-xs text-slate-500">kg</span>}
              </div>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                開始時: {patient.profile?.initialWeight != null ? `${patient.profile.initialWeight} kg` : '未設定'}
              </span>
            </div>

            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-[11px] font-semibold text-slate-500 block">開始時からの体重変化</span>
              <div className="mt-1 flex items-baseline gap-1">
                {effectiveWeight != null && patient.profile?.initialWeight != null ? (
                  <>
                    <span
                      className={`text-xl font-extrabold ${
                        effectiveWeight - patient.profile.initialWeight <= 0
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {effectiveWeight - patient.profile.initialWeight > 0 ? '+' : ''}
                      {(effectiveWeight - patient.profile.initialWeight).toFixed(1)}
                    </span>
                    <span className="text-xs text-slate-500">kg</span>
                  </>
                ) : (
                  <span className="text-sm text-slate-400">比較データ未登録</span>
                )}
              </div>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                開始日: {patient.programStartDate || '未設定'}
              </span>
            </div>

            <div className="bg-rose-50/60 p-3.5 rounded-2xl border border-rose-200 shadow-xs">
              <span className="text-[11px] font-semibold text-rose-800 block">目標体重までの残り</span>
              <div className="mt-1 flex items-baseline gap-1">
                {effectiveWeight != null && effectiveTargetWeight != null ? (
                  effectiveWeight <= effectiveTargetWeight ? (
                    <span className="text-base font-extrabold text-emerald-700">目標達成！</span>
                  ) : (
                    <>
                      <span className="text-xl font-extrabold text-rose-700">
                        あと {(effectiveWeight - effectiveTargetWeight).toFixed(1)}
                      </span>
                      <span className="text-xs text-rose-600">kg</span>
                    </>
                  )
                ) : (
                  <span className="text-sm text-slate-400">目標体重未設定</span>
                )}
              </div>
              <span className="text-[10px] text-rose-600 block mt-0.5">
                目標体重: {effectiveTargetWeight != null ? `${effectiveTargetWeight} kg` : '未設定'}
              </span>
            </div>
          </div>

          {/* 新規測定追加ボタン */}
          <div className="flex flex-wrap justify-between items-center gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">体重推移・InBody測定記録</h3>
              <p className="text-xs text-slate-500">
                ダイエット開始日から現在までの体重推移とInBody測定数値を管理します
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  openAddModal();
                  setShowInBodyPhotoReader(true);
                }}
                className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
                title="InBody測定用紙の写真からAIで自動読み取り"
              >
                <Sparkles className="w-3.5 h-3.5 text-rose-600" />
                用紙写真からAI読取
              </button>
              <button
                type="button"
                onClick={openAddModal}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs transition-all cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                InBody手動記録
              </button>
            </div>
          </div>

          {/* 測定記録サマリー & 推移グラフ */}
          {safeInBodyRecords.length > 0 ? (
            <>
              {/* 最新測定値と変化量サマリー */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
                      <Scale className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-slate-900">最新測定サマリー & 変化</span>
                      <span className="text-[10px] text-slate-400 block">
                        最新測定: {sortedInBody[0]?.measuredAt || '—'}（全{safeInBodyRecords.length}回）
                      </span>
                    </div>
                  </div>
                  {sortedInBody[0]?.recordType && getRecordTypeBadge(sortedInBody[0].recordType)}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                  {/* 最新体重 */}
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                    <span className="text-[10px] text-slate-500 block font-medium">最新体重</span>
                    <div className="font-extrabold text-base text-slate-900 mt-0.5">
                      {latestRecordWithWeight?.weight != null ? `${latestRecordWithWeight.weight}kg` : '未登録'}
                    </div>
                    {/* 開始時からの変化量 */}
                    {latestRecordWithWeight?.weight != null && patient.profile?.initialWeight != null && (
                      <div className="text-[10px] font-semibold mt-1 flex items-center justify-center gap-0.5">
                        <span className="text-slate-400 font-normal">開始比:</span>
                        <span className={latestRecordWithWeight.weight - patient.profile.initialWeight <= 0 ? 'text-emerald-700' : 'text-amber-700'}>
                          {latestRecordWithWeight.weight - patient.profile.initialWeight <= 0 ? '' : '+'}
                          {(latestRecordWithWeight.weight - patient.profile.initialWeight).toFixed(1)}kg
                        </span>
                      </div>
                    )}
                    {/* 目標体重との差 */}
                    {latestRecordWithWeight?.weight != null && patient.profile?.targetWeight != null && (
                      <div className="text-[9.5px] mt-0.5 text-rose-600 font-semibold">
                        {latestRecordWithWeight.weight <= patient.profile.targetWeight
                          ? '目標達成！'
                          : `目標まであと ${(latestRecordWithWeight.weight - patient.profile.targetWeight).toFixed(1)}kg`}
                      </div>
                    )}
                  </div>

                  {/* 最新体脂肪率 */}
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                    <span className="text-[10px] text-slate-500 block font-medium">最新体脂肪率</span>
                    <div className="font-extrabold text-base text-rose-600 mt-0.5">
                      {latestRecordWithFat?.bodyFatPercentage != null ? `${latestRecordWithFat.bodyFatPercentage}%` : '未登録'}
                    </div>
                    {/* 開始時体脂肪率との差 */}
                    {latestRecordWithFat?.bodyFatPercentage != null && (patient.goal?.initialBodyFat != null || patient.profile?.bodyFatPercentage != null) && (
                      <div className="text-[10px] font-semibold mt-1 flex items-center justify-center gap-0.5">
                        <span className="text-slate-400 font-normal">基準比:</span>
                        {(() => {
                          const baseFat = patient.goal?.initialBodyFat ?? patient.profile?.bodyFatPercentage;
                          if (baseFat == null) return null;
                          const diff = latestRecordWithFat.bodyFatPercentage - baseFat;
                          return (
                            <span className={diff <= 0 ? 'text-emerald-700' : 'text-amber-700'}>
                              {diff <= 0 ? '' : '+'}{diff.toFixed(1)}%
                            </span>
                          );
                        })()}
                      </div>
                    )}
                    {/* 目標体脂肪率との差 */}
                    {latestRecordWithFat?.bodyFatPercentage != null && patient.profile?.targetBodyFat != null && (
                      <div className="text-[9.5px] mt-0.5 text-amber-700 font-semibold">
                        {latestRecordWithFat.bodyFatPercentage <= patient.profile.targetBodyFat
                          ? '目標達成！'
                          : `目標まであと ${(latestRecordWithFat.bodyFatPercentage - patient.profile.targetBodyFat).toFixed(1)}%`}
                      </div>
                    )}
                  </div>

                  {/* 最新骨格筋量 */}
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                    <span className="text-[10px] text-slate-500 block font-medium">最新骨格筋量</span>
                    <div className="font-extrabold text-base text-emerald-700 mt-0.5">
                      {sortedInBody.find((r) => r.skeletalMuscleMass != null)?.skeletalMuscleMass != null
                        ? `${sortedInBody.find((r) => r.skeletalMuscleMass != null)!.skeletalMuscleMass}kg`
                        : '未登録'}
                    </div>
                    <span className="text-[9.5px] text-slate-400 block mt-1">
                      {sortedInBody.find((r) => r.skeletalMuscleMass != null)
                        ? '代謝維持の重要指標'
                        : '測定シート参照'}
                    </span>
                  </div>

                  {/* 基礎代謝量 */}
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                    <span className="text-[10px] text-slate-500 block font-medium">最新基礎代謝</span>
                    <div className="font-extrabold text-base text-indigo-700 mt-0.5">
                      {sortedInBody.find((r) => r.bmr != null)?.bmr != null
                        ? `${sortedInBody.find((r) => r.bmr != null)!.bmr}kcal`
                        : '未登録'}
                    </div>
                    <span className="text-[9.5px] text-slate-400 block mt-1">
                      {sortedInBody.find((r) => r.bmr != null)
                        ? 'InBody実測基礎代謝'
                        : '測定シート参照'}
                    </span>
                  </div>
                </div>
              </div>

              {/* InBody推移グラフ（体重・体脂肪率・骨格筋量・体脂肪量・基礎代謝量） */}
              <InBodyProgressChart
                records={safeInBodyRecords}
                targetWeight={patient.profile?.targetWeight ?? patient.goal?.targetWeight ?? undefined}
                targetBodyFat={patient.profile?.targetBodyFat ?? patient.goal?.targetBodyFat ?? undefined}
                initialWeight={patient.profile?.initialWeight ?? patient.goal?.initialWeight ?? undefined}
                initialBodyFat={patient.goal?.initialBodyFat ?? undefined}
                showRecordList={false}
              />
            </>
          ) : (
            <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-2.5 shadow-xs">
              <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center mx-auto">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-slate-800">InBody測定記録がまだ登録されていません</h4>
              <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                「InBody手動記録」または「用紙写真からAI読取」から、来院時のInBody測定数値を登録してください。登録された記録に基づき、体重・体脂肪率・骨格筋量の推移グラフや目標比較が自動表示されます。
              </p>
            </div>
          )}

          {/* 測定履歴カード一覧（測定日順・降順に厳格ソートして表示） */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5 pt-1">
              <Calendar className="w-3.5 h-3.5 text-rose-600" />
              InBody測定履歴一覧 ({safeInBodyRecords.length}件)
            </h4>

            {sortedInBody.map((rec) => {
            const isAuditExpanded = expandedAuditId === rec.id;
            return (
              <div
                key={rec.id}
                className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-rose-600 shrink-0" />
                    <div>
                      <span className="text-xs font-bold text-slate-900 block">
                        {rec.measuredAt}
                      </span>
                      {rec.measurementCondition && (
                        <span className="text-[10px] text-slate-400">
                          条件: {rec.measurementCondition}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {getRecordTypeBadge(rec.recordType)}
                    <button
                      type="button"
                      onClick={() => openEditModal(rec)}
                      className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      編集
                    </button>
                    {onDeleteInBodyRecord && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteConfirmRecord(rec);
                          setInBodyErrorMessage(null);
                        }}
                        disabled={deletingRecordId === rec.id}
                        className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all disabled:opacity-50 cursor-pointer"
                        title="このInBody測定記録を削除"
                      >
                        <Trash2 className="w-3 h-3 text-rose-600" />
                        削除
                      </button>
                    )}
                  </div>
                </div>

                {/* 主要指標グリッド */}
                <div className="grid grid-cols-4 gap-1.5 text-center text-xs">
                  <div className="bg-slate-50 p-2 rounded-xl">
                    <span className="text-[10px] text-slate-400 block">体重</span>
                    <span className="font-bold text-slate-900 mt-0.5">
                      {rec.weight !== undefined ? `${rec.weight}kg` : 'データ不足'}
                    </span>
                  </div>
                  <div className="bg-slate-50 p-2 rounded-xl">
                    <span className="text-[10px] text-slate-400 block">骨格筋量</span>
                    <span className="font-bold text-emerald-700 mt-0.5">
                      {rec.skeletalMuscleMass !== undefined ? `${rec.skeletalMuscleMass}kg` : 'データ不足'}
                    </span>
                  </div>
                  <div className="bg-slate-50 p-2 rounded-xl">
                    <span className="text-[10px] text-slate-400 block">体脂肪率</span>
                    <span className="font-bold text-rose-600 mt-0.5">
                      {rec.bodyFatPercentage !== undefined ? `${rec.bodyFatPercentage}%` : 'データ不足'}
                    </span>
                  </div>
                  <div className="bg-slate-50 p-2 rounded-xl">
                    <span className="text-[10px] text-slate-400 block">基礎代謝</span>
                    <span className="font-bold text-indigo-700 mt-0.5">
                      {rec.bmr !== undefined ? `${rec.bmr}kcal` : 'データ不足'}
                    </span>
                  </div>
                </div>

                {/* 補足指標行 */}
                <div className="flex items-center justify-between text-[11px] text-slate-600 px-1 pt-1 border-t border-slate-100">
                  <span>
                    体脂肪量: <strong>{rec.bodyFatMass !== undefined ? `${rec.bodyFatMass}kg` : '未入力'}</strong>
                  </span>
                  <span>
                    体水分量: <strong>{rec.totalBodyWater !== undefined ? `${rec.totalBodyWater}kg` : '未入力'}</strong>
                  </span>
                  <span>
                    内臓脂肪: <strong>Lv.{rec.visceralFatLevel ?? '未入力'}</strong>
                  </span>
                  {rec.inBodyScore && (
                    <span className="text-blue-800 bg-blue-50 font-bold px-1.5 py-0.5 rounded">
                      点数: {rec.inBodyScore}点
                    </span>
                  )}
                </div>

                {rec.staffComment && (
                  <div className="text-[11px] bg-slate-50 p-2.5 rounded-xl text-slate-700 leading-relaxed">
                    <strong className="text-slate-800">スタッフ評価・指示: </strong>
                    {rec.staffComment}
                  </div>
                )}

                {/* 変更監査ログ（アコーディオン） */}
                {rec.editHistory && rec.editHistory.length > 0 && (
                  <div className="pt-1 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedAuditId(isAuditExpanded ? null : rec.id)
                      }
                      className="text-[10px] text-purple-700 hover:text-purple-900 font-bold flex items-center justify-between w-full py-1"
                    >
                      <span className="flex items-center gap-1">
                        <History className="w-3 h-3" />
                        編集・修正履歴 ({rec.editHistory.length}件)
                      </span>
                      {isAuditExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {isAuditExpanded && (
                      <div className="mt-1.5 space-y-2 bg-purple-50/60 p-2.5 rounded-xl border border-purple-100 text-[10px]">
                        {rec.editHistory.map((audit, idx) => (
                          <div key={idx} className="border-b border-purple-200/50 pb-1.5 last:border-0 last:pb-0">
                            <div className="flex justify-between font-semibold text-purple-900">
                              <span>変更者: {audit.updatedBy}</span>
                              <span>{audit.updatedAt.split('T')[0]} {audit.updatedAt.split('T')[1]?.substring(0, 5)}</span>
                            </div>
                            <div className="text-purple-800 mt-0.5">
                              <strong>理由: </strong>{audit.updateReason}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          </div>
        </div>
      )}

      {/* ④ 進捗・指導管理 タブ */}
      {activeTab === 'progress_guidance' && (
        <div className="space-y-4">
          {/* ダイエット開始日・経過期間・現在進捗 */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-rose-600" />
                ダイエット経過・進捗概要
              </h3>
              <span className="text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 px-2.5 py-0.5 rounded-full">
                第 {patient.currentWeek} 週
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-500 block">ダイエット開始日</span>
                <span className="font-bold text-slate-900 mt-0.5 block">
                  {patient.programStartDate || '未設定'}
                </span>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-500 block">経過期間</span>
                <span className="font-bold text-slate-900 mt-0.5 block">
                  {patient.programStartDate
                    ? `${Math.max(
                        0,
                        Math.floor(
                          (new Date(todayDateStr).getTime() - new Date(patient.programStartDate).getTime()) /
                            (1000 * 60 * 60 * 24)
                        )
                      )}日経過（第 ${patient.currentWeek} 週）`
                    : `第 ${patient.currentWeek} 週`}
                </span>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-500 block">体重進捗</span>
                <span className="font-bold text-slate-900 mt-0.5 block">
                  {patient.profile?.initialWeight != null ? `${patient.profile.initialWeight}kg` : '—'} →{' '}
                  {effectiveWeight != null ? `${effectiveWeight}kg` : '—'}（目標:{' '}
                  {effectiveTargetWeight != null ? `${effectiveTargetWeight}kg` : '—'}）
                </span>
              </div>
            </div>
          </div>

          <SixteenWeekDietProgressCard progress={todayDietProgress} />

          <FourMonthDietOverviewDashboard
            patient={patient}
            inBodyRecords={inBodyRecords}
            meals={meals}
            calculatedTargetCalories={calculatedTargetCalories}
            todayDietProgress={todayDietProgress}
            todayWeightComparison={todayWeightComparison}
            effectiveTargetWeight={effectiveTargetWeight}
            effectiveWeight={effectiveWeight}
            todayDateStr={todayDateStr}
            onNavigateTab={(tab) => {
              if (tab === 'inbody') {
                setActiveTab('weight_body');
              } else if (tab === 'goals') {
                setActiveTab('basic_goal');
              } else {
                setActiveTab('meal_management');
              }
            }}
            onOpenPlanSheet={() => setIsPlanSheetModalOpen(true)}
          />

          {/* 次回の指導方針 */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div className="flex items-center gap-1.5">
                <Target className="w-4 h-4 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-900">次回の指導方針</h3>
              </div>
              {patient.profile?.nextGuidancePolicy?.updatedAt && (
                <span className="text-[10px] text-slate-400">
                  最終更新: {new Date(patient.profile.nextGuidancePolicy.updatedAt).toLocaleString('ja-JP')}
                  {patient.profile.nextGuidancePolicy.updatedBy ? `（${patient.profile.nextGuidancePolicy.updatedBy}）` : ''}
                </span>
              )}
            </div>

            {nextPolicyFeedback && (
              <div
                className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                  nextPolicyFeedback.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border-rose-200'
                }`}
              >
                {nextPolicyFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{nextPolicyFeedback.text}</span>
              </div>
            )}

            <textarea
              rows={3}
              value={nextPolicyInput}
              onChange={(e) => setNextPolicyInput(e.target.value)}
              placeholder="次回来院時の確認事項、目標カロリーや食事の調整方針などを記入してください..."
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-rose-500 leading-relaxed bg-slate-50/50 focus:bg-white"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={isSavingNextPolicy}
                onClick={async () => {
                  setIsSavingNextPolicy(true);
                  setNextPolicyFeedback(null);
                  try {
                    const res = await dataService.saveNextGuidancePolicy(patient.id, nextPolicyInput);
                    if (onPatientUpdated) {
                      await onPatientUpdated(res.patient);
                    }
                    setNextPolicyFeedback({ type: 'success', text: res.message });
                  } catch (err: any) {
                    setNextPolicyFeedback({
                      type: 'error',
                      text: err?.message || '次回の指導方針の保存に失敗しました。',
                    });
                  } finally {
                    setIsSavingNextPolicy(false);
                  }
                }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
              >
                {isSavingNextPolicy ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>保存中...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>次回の指導方針を保存</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* スタッフの指導記録（履歴追加・閲覧） */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4 text-rose-600" />
                スタッフの指導記録
              </h3>
              <span className="text-[11px] text-slate-500 font-semibold">
                {Array.isArray(patient.profile?.guidanceRecords) ? patient.profile.guidanceRecords.length : 0} 件
              </span>
            </div>

            {guidanceRecordFeedback && (
              <div
                className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                  guidanceRecordFeedback.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border-rose-200'
                }`}
              >
                {guidanceRecordFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{guidanceRecordFeedback.text}</span>
              </div>
            )}

            <div className="space-y-2">
              <textarea
                rows={3}
                value={guidanceContentInput}
                onChange={(e) => setGuidanceContentInput(e.target.value)}
                placeholder="本日の来院指導内容、患者様の反応、食事・体重に関する伝達事項などを入力してください..."
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-rose-500 leading-relaxed"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isSavingGuidanceRecord || !guidanceContentInput.trim()}
                  onClick={async () => {
                    if (!guidanceContentInput.trim()) return;
                    setIsSavingGuidanceRecord(true);
                    setGuidanceRecordFeedback(null);
                    try {
                      const res = await dataService.saveGuidanceRecord(patient.id, guidanceContentInput);
                      setGuidanceContentInput('');
                      if (onPatientUpdated) {
                        await onPatientUpdated(res.patient);
                      }
                      setGuidanceRecordFeedback({ type: 'success', text: res.message });
                    } catch (err: any) {
                      setGuidanceRecordFeedback({
                        type: 'error',
                        text: err?.message || '指導記録の保存に失敗しました。',
                      });
                    } finally {
                      setIsSavingGuidanceRecord(false);
                    }
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {isSavingGuidanceRecord ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>記録保存中...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>指導記録を追加保存</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* 指導記録履歴一覧 */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              {Array.isArray(patient.profile?.guidanceRecords) && patient.profile.guidanceRecords.length > 0 ? (
                patient.profile.guidanceRecords.map((rec) => (
                  <div
                    key={rec.id}
                    className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between text-[10px] text-slate-500">
                      <span className="font-bold text-slate-700">{rec.recordedBy}</span>
                      <span className="font-mono">
                        {new Date(rec.recordedAt).toLocaleString('ja-JP')}
                      </span>
                    </div>
                    <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                      {rec.content}
                    </p>
                  </div>
                ))
              ) : (
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 text-xs text-slate-400 text-center">
                  まだスタッフの指導記録はありません。上の入力欄から追加できます。
                </div>
              )}
            </div>
          </div>

          {/* カルテ・問診メモ（基本カルテ自由記述を保持・参照） */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-slate-500" />
                カルテ・問診メモ
              </h3>
              <button
                type="button"
                onClick={openEditPatientModal}
                className="flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 px-2.5 py-1 rounded-xl text-xs font-bold border border-slate-200 cursor-pointer"
              >
                <Edit3 className="w-3 h-3 text-slate-500" />
                <span>カルテメモ編集</span>
              </button>
            </div>
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 text-xs text-slate-700 whitespace-pre-wrap">
              {patient.profile?.notes ? patient.profile.notes : 'カルテ・問診メモはまだ登録されていません。'}
            </div>
          </div>
        </div>
      )}

      {/* InBody 入力・編集モーダル */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-3xl p-5 shadow-xl space-y-3.5 my-8">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4 text-rose-600" />
                {modalMode === 'add' ? 'InBody測定データの新規記録' : 'InBody測定データの修正・編集'}
                {isAiProvisional && (
                  <span className="text-[10px] px-1.5 py-0.5 bg-amber-100 text-amber-800 border border-amber-300 rounded font-bold">
                    AI仮入力中
                  </span>
                )}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* AI写真自動読み取り トグル / 読み取りエリア */}
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowInBodyPhotoReader(!showInBodyPhotoReader)}
                className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-between transition-all cursor-pointer border ${
                  showInBodyPhotoReader
                    ? 'bg-rose-100/70 border-rose-300 text-rose-800'
                    : 'bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-700'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-rose-600" />
                  用紙写真から数値を自動読取（AI）
                </span>
                <span className="text-[10px] text-rose-600 font-semibold">
                  {showInBodyPhotoReader ? '閉じる ▲' : '開く ▼'}
                </span>
              </button>

              {showInBodyPhotoReader && (
                <StaffInBodyPhotoReader
                  onApplyExtractedData={handleApplyInBodyExtractedData}
                  onCancel={() => setShowInBodyPhotoReader(false)}
                />
              )}
            </div>

            {/* AI仮入力バナー */}
            {isAiProvisional && (
              <div className="bg-amber-50 border border-amber-300 text-amber-900 p-2.5 rounded-xl text-[11px] space-y-1.5 animate-fade-in">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <div className="leading-relaxed">
                    <span className="font-bold">✨ AIから測定数値を仮反映しました</span>
                    <br />
                    各項目の数値をInBody測定用紙原本と目視で照合・修正してください。問題がなければ下部の「{modalMode === 'add' ? 'InBodyデータを記録する' : '変更を保存する'}」を押して正式保存します。
                  </div>
                </div>

                {aiProvisionalWarnings.length > 0 && (
                  <div className="bg-amber-100/70 border border-amber-300/80 rounded-lg p-2 text-[10.5px] text-amber-950 space-y-1">
                    <div className="font-bold flex items-center gap-1 text-amber-900">
                      <span>⚠️ 原本確認推奨の項目があります:</span>
                    </div>
                    <ul className="list-disc list-inside space-y-0.5 pl-0.5">
                      {aiProvisionalWarnings.map((warn, wIdx) => (
                        <li key={wIdx} className="leading-tight">{warn}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleFormSubmit} className="space-y-3 text-xs">
              {inBodyErrorMessage && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-xl flex items-start gap-2 animate-fade-in">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="text-[11px] leading-relaxed">{inBodyErrorMessage}</div>
                </div>
              )}

              {/* 測定日時 & 区分 */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    測定日時:
                  </label>
                  <input
                    type="text"
                    required
                    value={formMeasuredAt}
                    onChange={(e) => setFormMeasuredAt(e.target.value)}
                    placeholder="YYYY-MM-DD HH:mm"
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    データ区分:
                  </label>
                  <select
                    value={formRecordType}
                    onChange={(e) => setFormRecordType(e.target.value as InBodyRecordType)}
                    className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold"
                  >
                    <option value="measured">測定値 (実測)</option>
                    <option value="estimated">推定値</option>
                    <option value="corrected">修正値</option>
                  </select>
                </div>
              </div>

              {/* 測定条件 */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  測定条件・環境メモ:
                </label>
                <input
                  type="text"
                  value={formCondition}
                  onChange={(e) => setFormCondition(e.target.value)}
                  placeholder="例: 来院時・施術前、夕方空腹時"
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              {/* 測定数値グリッド */}
              <div className="grid grid-cols-2 gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">体重 (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="例: 61.8"
                    value={formWeight}
                    onChange={(e) => setFormWeight(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">骨格筋量 (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="例: 21.3"
                    value={formMuscle}
                    onChange={(e) => setFormMuscle(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">体脂肪率 (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="例: 30.1"
                    value={formFatPct}
                    onChange={(e) => setFormFatPct(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">体脂肪量 (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="例: 18.6"
                    value={formFatMass}
                    onChange={(e) => setFormFatMass(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">基礎代謝量 (kcal)</label>
                  <input
                    type="number"
                    step="1"
                    placeholder="例: 1222"
                    value={formBmr}
                    onChange={(e) => setFormBmr(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">体水分量 (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="例: 32.2"
                    value={formWater}
                    onChange={(e) => setFormWater(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">内臓脂肪レベル</label>
                  <input
                    type="number"
                    step="1"
                    placeholder="例: 7"
                    value={formVisceral}
                    onChange={(e) => setFormVisceral(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">InBody点数</label>
                  <input
                    type="number"
                    step="1"
                    placeholder="例: 74"
                    value={formScore}
                    onChange={(e) => setFormScore(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-bold"
                  />
                </div>
              </div>

              {/* スタッフフィードバック */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  スタッフ分析・指導コメント:
                </label>
                <textarea
                  rows={2}
                  value={formComment}
                  onChange={(e) => setFormComment(e.target.value)}
                  placeholder="例: 筋肉量を維持しながら体脂肪量のみ減少。水分量を引き続き1.5L確保してください。"
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              {/* 編集時のみ: 変更理由入力 */}
              {modalMode === 'edit' && (
                <div className="bg-amber-50 p-2.5 rounded-xl border border-amber-200">
                  <label className="block text-[11px] font-bold text-amber-950 mb-1">
                    変更理由（必須・履歴保存）:
                  </label>
                  <input
                    type="text"
                    required
                    value={formEditReason}
                    onChange={(e) => setFormEditReason(e.target.value)}
                    placeholder="例: シートからの転記ミス修正、測定条件の補正"
                    className="w-full px-2.5 py-1 bg-white border border-amber-300 rounded text-xs"
                  />
                  <span className="text-[10px] text-amber-700 block mt-1">
                    ※過去の記録は削除されず、変更前・後が監査ログとして保存されます。
                  </span>
                </div>
              )}

              {/* 送信ボタン */}
              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs shadow-xs transition-all"
                >
                  {isSubmitting
                    ? '保存中...'
                    : modalMode === 'add'
                    ? 'InBodyデータを記録する'
                    : '変更を保存する'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs"
                >
                  キャンセル
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* InBody 削除確認モーダル */}
      {deleteConfirmRecord && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-sm p-5 shadow-2xl space-y-4 animate-scale-in">
            <div className="flex items-center gap-2.5 text-rose-600">
              <div className="w-9 h-9 rounded-xl bg-rose-50 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">InBody測定記録の削除</h4>
                <p className="text-[11px] text-slate-500">この操作は元に戻せません</p>
              </div>
            </div>

            {inBodyErrorMessage && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-xl flex items-start gap-2 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{inBodyErrorMessage}</span>
              </div>
            )}

            <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 text-xs space-y-1">
              <div className="text-slate-600">
                測定日時: <strong className="text-slate-900">{deleteConfirmRecord.measuredAt}</strong>
              </div>
              <div className="text-slate-600">
                体重: <strong className="text-slate-900">{deleteConfirmRecord.weight !== undefined ? `${deleteConfirmRecord.weight}kg` : '未登録'}</strong>
                {deleteConfirmRecord.bodyFatPercentage !== undefined && (
                  <span className="ml-2">体脂肪率: <strong className="text-slate-900">{deleteConfirmRecord.bodyFatPercentage}%</strong></span>
                )}
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {dataService.isSupabaseConnected()
                ? '本当にこのInBody測定記録をSupabaseデータベースから削除しますか？（admin/staff権限が必要です）'
                : '本当にこのInBody測定記録を端末内保存から削除しますか？'}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setDeleteConfirmRecord(null);
                  setInBodyErrorMessage(null);
                }}
                disabled={deletingRecordId === deleteConfirmRecord.id}
                className="px-3 py-1.5 rounded-xl text-slate-600 bg-slate-100 hover:bg-slate-200 text-xs font-semibold cursor-pointer"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={() => handleDeleteInBodyRecord(deleteConfirmRecord)}
                disabled={deletingRecordId === deleteConfirmRecord.id}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
              >
                {deletingRecordId === deleteConfirmRecord.id ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>削除中...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>完全に削除する</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 新規カルテ編集モーダル（スマホ最適化） */}
      {isEditModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/40 backdrop-blur-xs animate-fade-in overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-xl border border-slate-200 overflow-hidden my-auto">
            {/* モーダルヘッダー */}
            <div className="flex items-center justify-between px-4 py-3 bg-slate-50 border-b border-slate-200">
              <div className="flex items-center gap-1.5">
                <Edit3 className="w-4 h-4 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-800">患者カルテ情報の編集</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 編集フォーム */}
            <form onSubmit={handleSavePatientEdit} className="p-4 space-y-3 text-xs">
              {editErrorMessage && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-xl flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="text-[11px] leading-relaxed">{editErrorMessage}</div>
                </div>
              )}

              {/* 氏名 (必須) */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  氏名 <span className="text-rose-500">*必須</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="例: 山田 花子"
                  value={editFormData.name}
                  onChange={(e) => setEditFormData({ ...editFormData, name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs"
                />
              </div>

              {/* カナ (任意) */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  カナ <span className="text-slate-400 font-normal">(任意)</span>
                </label>
                <input
                  type="text"
                  placeholder="例: ヤマダ ハナコ"
                  value={editFormData.nameKana}
                  onChange={(e) => setEditFormData({ ...editFormData, nameKana: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs"
                />
              </div>

              {/* 性別・生年月日・年齢 (任意) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    性別 <span className="text-slate-400 font-normal">(任意)</span>
                  </label>
                  <select
                    value={editFormData.gender}
                    onChange={(e) =>
                      setEditFormData({
                        ...editFormData,
                        gender: e.target.value as '' | 'female' | 'male' | 'other',
                      })
                    }
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-xl bg-white focus:outline-rose-500 text-xs text-slate-700"
                  >
                    <option value="">未選択</option>
                    <option value="female">女性</option>
                    <option value="male">男性</option>
                    <option value="other">その他</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    生年月日 <span className="text-slate-400 font-normal">(任意)</span>
                  </label>
                  <input
                    type="date"
                    value={editFormData.birthDate}
                    onChange={(e) => setEditFormData({ ...editFormData, birthDate: e.target.value })}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    年齢 <span className="text-slate-400 font-normal">(生年月日未登録時)</span>
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min="1"
                      max="130"
                      step="1"
                      placeholder="例: 38"
                      value={editFormData.registeredAge}
                      onChange={(e) => setEditFormData({ ...editFormData, registeredAge: e.target.value })}
                      className="w-full px-2.5 py-2 pr-7 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs text-center"
                    />
                    <span className="absolute right-2.5 top-2 text-[11px] text-slate-400">歳</span>
                  </div>
                </div>
              </div>

              {/* 身長・開始時体重・目標体重・目標体脂肪率 (任意) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                    身長 (cm)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="未入力可"
                    value={editFormData.height}
                    onChange={(e) => setEditFormData({ ...editFormData, height: e.target.value })}
                    className="w-full px-2 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs text-center"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                    開始時 (kg)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="未入力可"
                    value={editFormData.initialWeight}
                    onChange={(e) => setEditFormData({ ...editFormData, initialWeight: e.target.value })}
                    className="w-full px-2 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs text-center"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                    目標 (kg)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="未入力可"
                    value={editFormData.targetWeight}
                    onChange={(e) => setEditFormData({ ...editFormData, targetWeight: e.target.value })}
                    className="w-full px-2 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs text-center"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                    目標体脂肪 (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="未入力可"
                    value={editFormData.targetBodyFat}
                    onChange={(e) => setEditFormData({ ...editFormData, targetBodyFat: e.target.value })}
                    className="w-full px-2 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs text-center"
                  />
                </div>
              </div>

              {/* 健康上の配慮事項（任意・選択式） */}
              <div className="bg-amber-50/60 p-3 rounded-xl border border-amber-200/80 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block font-bold text-slate-800 text-xs">
                    健康上の配慮事項 <span className="text-slate-400 font-normal">(複数選択可)</span>
                  </label>
                  <span className="text-[10px] text-amber-700 font-medium">※指導方針・安全確認用</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {HEALTH_CONSIDERATION_OPTIONS.map((option) => {
                    const isChecked = editFormData.selectedHealthOptions.includes(option);
                    return (
                      <label
                        key={option}
                        className={`flex items-center gap-1.5 p-1.5 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                          isChecked
                            ? 'bg-amber-100/90 border-amber-400 font-semibold text-amber-950'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setEditFormData({
                                ...editFormData,
                                selectedHealthOptions: [...editFormData.selectedHealthOptions, option],
                              });
                            } else {
                              setEditFormData({
                                ...editFormData,
                                selectedHealthOptions: editFormData.selectedHealthOptions.filter((c) => c !== option),
                              });
                            }
                          }}
                          className="rounded text-rose-600 focus:ring-rose-500 w-3.5 h-3.5 cursor-pointer"
                        />
                        <span className="truncate">{option}</span>
                      </label>
                    );
                  })}
                </div>
                {editFormData.selectedHealthOptions.includes('その他') && (
                  <p className="text-[10px] text-amber-800 leading-tight">
                    ※「その他」の具体的な疾患名や配慮内容は、下のカルテ・問診メモにご記入ください。
                  </p>
                )}
                {editFormData.customMedicalHistory.length > 0 && (
                  <div className="pt-1.5 border-t border-amber-200/60 text-[10px] text-slate-600">
                    <span className="font-semibold text-slate-700">登録済みの特記事項（自動保持）:</span>{' '}
                    {editFormData.customMedicalHistory.join('、')}
                  </div>
                )}
              </div>

              {/* カルテ・問診メモ (任意) */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  カルテ・問診メモ <span className="text-slate-400 font-normal">(任意)</span>
                </label>
                <textarea
                  rows={3}
                  placeholder="主訴、体調変化、特記事項など（未入力可）"
                  value={editFormData.notes}
                  onChange={(e) => setEditFormData({ ...editFormData, notes: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs"
                />
              </div>

              {/* アクションボタン */}
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  disabled={isEditSubmitting}
                  className="px-3.5 py-2 rounded-xl text-slate-600 bg-slate-100 hover:bg-slate-200 text-xs font-semibold cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={isEditSubmitting}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {isEditSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>更新中...</span>
                    </>
                  ) : (
                    <span>{dataService.isSupabaseConnected() ? 'Supabaseへ保存' : '端末に保存（未同期）'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 基本身体データ 個別登録・編集モーダル */}
      {isBodyMetricsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl w-full max-w-lg p-6 shadow-2xl space-y-4 my-8 animate-scale-in">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                  <Scale className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    基本身体データの登録・編集
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {patient.name} 様 | 未入力項目はNULLとして安全に保持されます
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBodyMetricsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* エラー表示（失敗時は赤枠で具体的なエラーを表示し、画面を閉じない） */}
            {bodyMetricsErrorMessage && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 p-3 rounded-xl flex items-start gap-2 animate-fade-in">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="text-xs font-medium leading-relaxed">{bodyMetricsErrorMessage}</div>
              </div>
            )}

            <form onSubmit={handleSaveBodyMetrics} className="space-y-4">
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100">
                <span className="text-[11px] font-bold text-slate-700 block mb-2">
                  体格・体重基準値（個別入力・変更可能）
                </span>
                <div className="grid grid-cols-2 gap-3">
                  {/* 身長 */}
                  <div>
                    <label className="block font-bold text-slate-700 mb-1 text-xs">
                      身長 <span className="text-slate-400 font-normal">(cm)</span>
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="例: 160.0 (未入力可)"
                      value={bodyMetricsFormData.height}
                      onChange={(e) =>
                        setBodyMetricsFormData({ ...bodyMetricsFormData, height: e.target.value })
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs bg-white"
                    />
                    <span className="text-[10px] text-slate-400 block mt-0.5">問診基準値</span>
                  </div>

                  {/* 開始時体重 */}
                  <div>
                    <label className="block font-bold text-slate-700 mb-1 text-xs">
                      開始時体重 <span className="text-slate-400 font-normal">(kg)</span>
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="例: 64.5 (未入力可)"
                      value={bodyMetricsFormData.initialWeight}
                      onChange={(e) =>
                        setBodyMetricsFormData({ ...bodyMetricsFormData, initialWeight: e.target.value })
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs bg-white"
                    />
                    <span className="text-[10px] text-slate-400 block mt-0.5">プログラム開始基準値</span>
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100">
                <span className="text-[11px] font-bold text-slate-700 block mb-2">
                  最新測定値（現在値）
                </span>
                <div className="grid grid-cols-2 gap-3">
                  {/* 現在体重 */}
                  <div>
                    <label className="block font-bold text-slate-700 mb-1 text-xs">
                      現在体重 <span className="text-slate-400 font-normal">(kg)</span>
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="例: 61.2 (未入力可)"
                      value={bodyMetricsFormData.currentWeight}
                      onChange={(e) =>
                        setBodyMetricsFormData({ ...bodyMetricsFormData, currentWeight: e.target.value })
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs bg-white"
                    />
                    <span className="text-[10px] text-slate-400 block mt-0.5">現在の最新実測値</span>
                  </div>

                  {/* 体脂肪率 */}
                  <div>
                    <label className="block font-bold text-slate-700 mb-1 text-xs">
                      体脂肪率 <span className="text-slate-400 font-normal">(%)</span>
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="例: 28.5 (未入力可)"
                      value={bodyMetricsFormData.bodyFatPercentage}
                      onChange={(e) =>
                        setBodyMetricsFormData({ ...bodyMetricsFormData, bodyFatPercentage: e.target.value })
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs bg-white"
                    />
                    <span className="text-[10px] text-slate-400 block mt-0.5">0〜100%</span>
                  </div>
                </div>
              </div>

              <div className="bg-rose-50/50 p-3.5 rounded-2xl border border-rose-100">
                <span className="text-[11px] font-bold text-rose-800 block mb-2">
                  4ヶ月プログラム目標値
                </span>
                <div className="grid grid-cols-2 gap-3">
                  {/* 目標体重 */}
                  <div>
                    <label className="block font-bold text-rose-900 mb-1 text-xs">
                      目標体重 <span className="text-rose-400 font-normal">(kg)</span>
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="例: 54.0 (未入力可)"
                      value={bodyMetricsFormData.targetWeight}
                      onChange={(e) =>
                        setBodyMetricsFormData({ ...bodyMetricsFormData, targetWeight: e.target.value })
                      }
                      className="w-full px-3 py-2 border border-rose-200 rounded-xl focus:outline-rose-500 text-xs bg-white"
                    />
                    <span className="text-[10px] text-rose-500/80 block mt-0.5">最終目標体重</span>
                  </div>

                  {/* 目標体脂肪率 */}
                  <div>
                    <label className="block font-bold text-rose-900 mb-1 text-xs">
                      目標体脂肪率 <span className="text-rose-400 font-normal">(%)</span>
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="例: 22.0 (未入力可)"
                      value={bodyMetricsFormData.targetBodyFat}
                      onChange={(e) =>
                        setBodyMetricsFormData({ ...bodyMetricsFormData, targetBodyFat: e.target.value })
                      }
                      className="w-full px-3 py-2 border border-rose-200 rounded-xl focus:outline-rose-500 text-xs bg-white"
                    />
                    <span className="text-[10px] text-rose-500/80 block mt-0.5">0〜100%</span>
                  </div>
                </div>
              </div>

              {/* アクションボタン */}
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsBodyMetricsModalOpen(false)}
                  disabled={isBodyMetricsSubmitting}
                  className="px-3.5 py-2 rounded-xl text-slate-600 bg-slate-100 hover:bg-slate-200 text-xs font-semibold cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={isBodyMetricsSubmitting}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {isBodyMetricsSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>保存中...</span>
                    </>
                  ) : (
                    <span>{dataService.isSupabaseConnected() ? 'Supabaseへ保存' : '端末に保存（未同期）'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 個別目標カロリー設定・変更モーダル */}
      {isCalorieConfirmModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden animate-scale-in">
            <div className="flex items-center justify-between p-4 border-b border-slate-100 bg-rose-50/50">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center font-bold">
                  <Target className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {isIndividualTargetConfirmed ? '個別目標カロリーの変更' : '個別目標カロリーの確定'}
                  </h3>
                  <p className="text-[10px] text-slate-500">
                    健康配慮・問診情報に基づく指導用個別摂取カロリーの設定
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCalorieConfirmModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setCalorieModalError(null);
                const parsedCals = parseInt(calorieModalInput, 10);
                if (isNaN(parsedCals) || parsedCals <= 0 || parsedCals > 8000) {
                  setCalorieModalError('目標カロリーには 500〜8000 kcal の有効な数値を入力してください。');
                  return;
                }
                if (!calorieModalReasonDetail.trim()) {
                  setCalorieModalError('確定理由・留意事項を入力してください。（空欄での確定はできません）');
                  return;
                }

                setIsSubmittingCalorieConfirm(true);
                try {
                  const res = await dataService.confirmIndividualCalorieTarget({
                    patientId: patient.id,
                    targetCalories: parsedCals,
                    reasonCategory: calorieModalReasonCat,
                    reasonDetail: calorieModalReasonDetail.trim(),
                  });
                  if (onPatientUpdated) {
                    await onPatientUpdated(res.patient);
                  }
                  setIsCalorieConfirmModalOpen(false);
                } catch (err: any) {
                  setCalorieModalError(err.message || '個別目標の保存に失敗しました。');
                } finally {
                  setIsSubmittingCalorieConfirm(false);
                }
              }}
              className="p-5 space-y-4"
            >
              {calorieModalError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs p-3 rounded-xl flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{calorieModalError}</span>
                </div>
              )}

              {/* 参考情報表示 */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1">
                <div className="flex justify-between text-slate-500">
                  <span>標準計算値（目標体重 × 34）:</span>
                  <span className="font-bold text-slate-700">
                    {calculatedTargetCalories != null ? `${calculatedTargetCalories.toLocaleString()} kcal` : '未計算'}
                  </span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>基礎代謝 (BMR) / 消費カロリー (TDEE) 参考:</span>
                  <span className="font-bold text-slate-700">
                    {calculatedBmr != null ? `${calculatedBmr.toLocaleString()}` : '未計算'} / {calculatedTdee != null ? `${calculatedTdee.toLocaleString()}` : '未計算'} kcal
                  </span>
                </div>
                {hasHealthConditions && (
                  <p className="text-[10px] text-amber-700 font-medium pt-1 border-t border-slate-200">
                    ⚠️ 配慮事項: {patientMedicalHistory.join('、')}
                  </p>
                )}
              </div>

              {/* カロリー入力 */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  個別確定 目標摂取カロリー <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="10"
                    min="500"
                    max="8000"
                    required
                    value={calorieModalInput}
                    onChange={(e) => setCalorieModalInput(e.target.value)}
                    placeholder="例: 1750"
                    className="w-full px-3 py-2 pr-12 border border-slate-300 rounded-xl text-sm font-bold focus:outline-rose-500"
                  />
                  <span className="absolute right-3 top-2.5 text-xs text-slate-400 font-bold">kcal / 日</span>
                </div>
              </div>

              {/* 決定理由カテゴリ */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  目標決定の根拠カテゴリ <span className="text-rose-500">*</span>
                </label>
                <select
                  value={calorieModalReasonCat}
                  onChange={(e) => setCalorieModalReasonCat(e.target.value as any)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium focus:outline-rose-500 bg-white"
                >
                  {CALORIE_CONFIRMATION_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* 詳細理由・留意事項 */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  決定理由・医師指示内容・指導メモ <span className="text-rose-500">* (必須)</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={calorieModalReasonDetail}
                  onChange={(e) => setCalorieModalReasonDetail(e.target.value)}
                  placeholder="例: 産婦人科医より授乳期付加量（+350kcal）を考慮して1,750kcal設定の指示あり。水分多めに指導。"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-rose-500 leading-relaxed"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCalorieConfirmModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingCalorieConfirm}
                  className="flex items-center gap-1 px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-xs disabled:opacity-50"
                >
                  {isSubmittingCalorieConfirm ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>保存中...</span>
                    </>
                  ) : (
                    <span>スタッフ目標として確定</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 個別目標確定解除確認ダイアログ */}
      {isClearCalorieModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">個別目標の確定を解除しますか？</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  確定を解除すると、表示および下流の集計は標準計算値（参考値）に戻ります。確定理由や確定者情報はリセットされます。
                </p>
              </div>
            </div>

            {clearCalorieError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {clearCalorieError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setClearCalorieError(null);
                  setIsClearCalorieModalOpen(false);
                }}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={isSubmittingClearCalorie}
                onClick={async () => {
                  setIsSubmittingClearCalorie(true);
                  setClearCalorieError(null);
                  try {
                    const res = await dataService.clearIndividualCalorieTarget(patient.id);
                    if (onPatientUpdated) {
                      await onPatientUpdated(res.patient);
                    }
                    setIsClearCalorieModalOpen(false);
                  } catch (err: any) {
                    setClearCalorieError(err.message || '解除に失敗しました');
                  } finally {
                    setIsSubmittingClearCalorie(false);
                  }
                }}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-xs disabled:opacity-50"
              >
                {isSubmittingClearCalorie ? '解除中...' : '解除する'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 肥満遺伝子検査登録・編集モーダル */}
      {isGeneticModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-sm rounded-3xl p-5 shadow-xl space-y-4 my-8">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Dna className="w-4 h-4 text-indigo-600" />
                肥満遺伝子検査情報の登録・編集
              </h3>
              <button
                type="button"
                onClick={() => setIsGeneticModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveGeneticRecord} className="space-y-3.5 text-xs">
              {geneticErrorMessage && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-xl flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="text-[11px] leading-relaxed">{geneticErrorMessage}</div>
                </div>
              )}

              {/* 検査ステータス */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700 block">
                  検査状況 <span className="text-rose-500">*</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setGeneticStatus('untested')}
                    className={`py-2 px-2 text-center rounded-xl border font-bold text-[11px] transition-all cursor-pointer ${
                      geneticStatus === 'untested'
                        ? 'bg-slate-800 text-white border-slate-800 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    未検査
                  </button>
                  <button
                    type="button"
                    onClick={() => setGeneticStatus('tested')}
                    className={`py-2 px-2 text-center rounded-xl border font-bold text-[11px] transition-all cursor-pointer ${
                      geneticStatus === 'tested'
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    結果登録済
                  </button>
                  <button
                    type="button"
                    onClick={() => setGeneticStatus('unknown')}
                    className={`py-2 px-2 text-center rounded-xl border font-bold text-[11px] transition-all cursor-pointer ${
                      geneticStatus === 'unknown'
                        ? 'bg-slate-600 text-white border-slate-600 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    結果不明
                  </button>
                </div>
              </div>

              {geneticStatus === 'tested' && (
                <>
                  {/* 遺伝子タイプ選択 */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-700 block">
                      肥満遺伝子タイプ判定 <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={geneticType}
                      onChange={(e) => setGeneticType(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs text-slate-800"
                    >
                      {GENETIC_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <p className="text-[10px] text-slate-500 bg-slate-50 p-2 rounded-lg leading-relaxed">
                      {GENETIC_TYPE_OPTIONS.find((o) => o.value === geneticType)?.description}
                    </p>
                  </div>

                  {/* 検査日 & 対象遺伝子 */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-600 block">
                        検査確認日 (任意)
                      </label>
                      <input
                        type="date"
                        value={geneticTestDate}
                        onChange={(e) => setGeneticTestDate(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-600 block">
                        対象遺伝子名 (任意)
                      </label>
                      <input
                        type="text"
                        placeholder="例: β3AR / UCP1"
                        value={geneticTestedGene}
                        onChange={(e) => setGeneticTestedGene(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                      />
                    </div>
                  </div>

                  {/* 生活指導メモ */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-600 block">
                      指導所見・生活メモ (任意)
                    </label>
                    <textarea
                      rows={2}
                      placeholder="整骨院での食事指導方針や患者様へのアドバイスメモ..."
                      value={geneticNotes}
                      onChange={(e) => setGeneticNotes(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs resize-none"
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsGeneticModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={isGeneticSubmitting}
                  className="px-4 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {isGeneticSubmitting ? '保存中...' : 'カルテに保存'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 遺伝子検査保存トースト */}
      {geneticSuccessToast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 bg-indigo-900 text-white px-4 py-2 rounded-2xl shadow-lg text-xs font-bold flex items-center gap-2 animate-fade-in border border-indigo-700">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{geneticSuccessToast}</span>
        </div>
      )}

      {/* 食事記録の修正・確定モーダル */}
      {editingMeal && (
        <MealEditModal
          meal={editingMeal}
          isOpen={isMealEditModalOpen}
          onClose={() => {
            setIsMealEditModalOpen(false);
            setEditingMeal(null);
          }}
          onSaveCorrection={handleSaveMealCorrection}
          onConfirmAsIs={async (mealId) => {
            await handleConfirm(mealId);
          }}
        />
      )}
      {/* 食事記録の削除確認モーダル */}
      {mealToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/40 backdrop-blur-xs animate-fade-in overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-xl border border-slate-200 overflow-hidden my-auto">
            {/* モーダルヘッダー */}
            <div className="flex items-center justify-between px-4 py-3 bg-rose-50 border-b border-rose-100">
              <div className="flex items-center gap-1.5">
                <Trash2 className="w-4 h-4 text-rose-600" />
                <h3 className="text-sm font-bold text-rose-900">食事記録の削除確認</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isDeletingMeal) {
                    setMealToDelete(null);
                    setDeleteMealError(null);
                  }
                }}
                disabled={isDeletingMeal}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* モーダル本文 */}
            <div className="p-4 space-y-3 text-xs">
              {deleteMealError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-xl flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="text-[11px] leading-relaxed">{deleteMealError}</div>
                </div>
              )}

              <p className="text-slate-700 leading-relaxed">
                以下の食事記録を削除しますか？この操作は元に戻せません。
              </p>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 font-medium">患者名</span>
                  <span className="font-bold text-slate-900">{patient.name} 様</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 font-medium">日付</span>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                        getMealTypeBadge(mealToDelete.mealType).className
                      }`}
                    >
                      {getMealTypeBadge(mealToDelete.mealType).label}
                    </span>
                    <span className="font-semibold text-slate-800">
                      {mealToDelete.mealDate}
                      {mealToDelete.createdAt ? ` (${mealToDelete.createdAt})` : ''}
                    </span>
                  </div>
                </div>
                <div className="flex items-start justify-between gap-2 pt-1 border-t border-slate-200/70">
                  <span className="text-[11px] text-slate-500 font-medium shrink-0">食事名</span>
                  <span className="font-bold text-slate-900 text-right">{mealToDelete.mealName}</span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70">
                  <span className="text-[11px] text-slate-500 font-medium">記録状態 / 熱量</span>
                  <span className="text-[11px] font-semibold text-slate-700">
                    {mealToDelete.status === 'ai_proposed'
                      ? '未確定（AI提案・確認待ち）'
                      : '確定済み'}
                    {' / '}
                    {mealToDelete.calories} kcal
                  </span>
                </div>
              </div>

              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 space-y-1 text-amber-900 text-[11px]">
                <div className="font-bold flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  削除の影響について
                </div>
                <ul className="list-disc list-inside space-y-0.5 text-[10px] text-amber-800 ml-1">
                  <li>この食事記録のみが削除され、他の食事記録や患者カルテ情報には影響しません。</li>
                  <li>削除後は摂取カロリー集計・食事記録件数・確認待ち件数が再計算されます。</li>
                </ul>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setMealToDelete(null);
                    setDeleteMealError(null);
                  }}
                  disabled={isDeletingMeal}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteMeal}
                  disabled={isDeletingMeal}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  {isDeletingMeal ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>削除中...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>削除を実行</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 個別患者削除確認モーダル */}
      {isDeleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/40 backdrop-blur-xs animate-fade-in overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-xl border border-slate-200 overflow-hidden my-auto">
            {/* モーダルヘッダー */}
            <div className="flex items-center justify-between px-4 py-3 bg-rose-50 border-b border-rose-100">
              <div className="flex items-center gap-1.5">
                <Trash2 className="w-4 h-4 text-rose-600" />
                <h3 className="text-sm font-bold text-rose-900">患者カルテの個別削除</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isDeletingPatient) {
                    setIsDeleteModalOpen(false);
                    setDeletePatientError(null);
                  }
                }}
                disabled={isDeletingPatient}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* モーダル本文 */}
            <div className="p-4 space-y-3 text-xs">
              {deletePatientError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-xl flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="text-[11px] leading-relaxed">{deletePatientError}</div>
                </div>
              )}

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
                <div className="text-[11px] text-slate-500 font-medium">削除対象カルテ:</div>
                <div className="text-sm font-bold text-slate-900">
                  {patient.name} 様（ID: {patient.id}）
                </div>
              </div>

              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 space-y-1.5 text-amber-900 text-[11px]">
                <div className="font-bold flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  安全な個別削除の影響範囲
                </div>
                <ul className="list-disc list-inside space-y-0.5 text-[10px] text-amber-800 ml-1">
                  <li>当該患者（{patient.name} 様）のカルテ、食事記録、InBody記録、相談履歴、目標設定のみが安全に削除されます。</li>
                  <li>初期基準患者（佐藤 美咲 様 / patient-001）や他の患者のデータには一切影響しません。</li>
                  <li>一度削除したデータは復元できません。</li>
                </ul>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsDeleteModalOpen(false);
                    setDeletePatientError(null);
                  }}
                  disabled={isDeletingPatient}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeletePatient}
                  disabled={isDeletingPatient}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  {isDeletingPatient ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>削除中...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>カルテを完全に削除</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 16週ダイエット指導計画シート 印刷・PDF出力モーダル */}
      <SixteenWeekPlanSheetModal
        isOpen={isPlanSheetModalOpen}
        onClose={() => setIsPlanSheetModalOpen(false)}
        patient={patient}
        inBodyRecords={inBodyRecords}
        effectiveWeight={effectiveWeight}
        effectiveTargetWeight={effectiveTargetWeight}
        calculatedAge={effectiveDisplayAge}
        calculatedBmr={calculatedBmr}
        calculatedTdee={calculatedTdee}
        effectiveGuidanceCalories={effectiveGuidanceCalories}
        isIndividualTargetConfirmed={isIndividualTargetConfirmed}
        todayDietProgress={todayDietProgress}
        todayWeightComparison={todayWeightComparison}
        todayRequiredWeeklyLoss={todayRequiredWeeklyLoss}
      />

      {/* 食事テキスト手入力 & AI栄養推定モーダル */}
      <StaffMealTextModal
        patientId={patient.id}
        patientName={patient.name}
        isOpen={isMealTextModalOpen}
        onClose={() => setIsMealTextModalOpen(false)}
        defaultDate={nutritionComparisonDate}
        defaultMealType={textModalDefaultMealType}
        onMealCreated={async (newMeal) => {
          if (onMealsUpdated) {
            await onMealsUpdated();
          }
          if (newMeal.status === 'ai_proposed') {
            setMealFeedbackMessage({
              type: 'success',
              text: `食事「${newMeal.mealName}」を登録しました（スタッフ確認待ち）。内容を確認・確定するまで集計には含まれません。`,
            });
          } else {
            setMealFeedbackMessage({
              type: 'success',
              text: `食事「${newMeal.mealName}」を確定食事として登録しました（栄養集計に即時反映）。`,
            });
          }
        }}
      />

      {/* 食事写真AI解析モーダル */}
      {isMealPhotoModalOpen && (
        <StaffMealPhotoAnalyzer
          patientId={patient.id}
          defaultDate={nutritionComparisonDate}
          defaultMealType={photoModalDefaultMealType}
          isModal={true}
          onClose={() => setIsMealPhotoModalOpen(false)}
          onAnalysisSuccess={async (newMeal) => {
            setIsMealPhotoModalOpen(false);
            if (onMealsUpdated) {
              await onMealsUpdated();
            }
            if (newMeal.status === 'ai_proposed') {
              handleOpenEditMeal(newMeal);
              setMealFeedbackMessage({
                type: 'success',
                text: `食事写真から「${newMeal.mealName}」を登録しました（スタッフ確認待ち）。内容を確認・確定してください。`,
              });
            } else {
              setMealFeedbackMessage({
                type: 'success',
                text: `食事写真から「${newMeal.mealName}」を確定食事として登録しました（日次・週次カロリー集計に反映済み）。`,
              });
            }
          }}
        />
      )}
    </div>
  );
};
