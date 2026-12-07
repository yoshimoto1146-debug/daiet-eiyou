import React, { useMemo, useState } from 'react';
import { Patient, StaffTab, MealRecord, HEALTH_CONSIDERATION_OPTIONS } from '../../types';
import {
  Users,
  ChevronRight,
  Calendar,
  User,
  TrendingDown,
  UserPlus,
  X,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Bell,
  ShieldCheck,
  Trash2,
  Download,
  Search,
  Database,
  Flame,
  Clock,
} from 'lucide-react';
import { dataService } from '../../services/dataService';
import { DataBackupModal } from '../common/DataBackupModal';
import { SupabaseSettingsModal } from '../common/SupabaseSettingsModal';
import { calculateLogicalTargetCalories } from '../../utils/calorieTargetCalculator';
import { calculateAgeFromBirthDate } from '../../utils/bmrCalculator';

interface StaffPatientsProps {
  patients: Patient[];
  pendingMeals?: MealRecord[];
  onSelectPatient: (patientId: string) => void;
  onNavigateStaffTab: (tab: StaffTab) => void;
  onRefreshPatients?: () => Promise<void>;
  onDeletePatient?: (patientId: string) => Promise<void>;
}

type PatientStatusFilter = 'active' | 'paused' | 'graduated';

function getLocalTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysToYmd(ymd: string, days: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  if (isNaN(dt.getTime())) return null;
  const ry = dt.getFullYear();
  const rm = String(dt.getMonth() + 1).padStart(2, '0');
  const rd = String(dt.getDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

function getCourseWeeksLabel(startYmd?: string, endYmd?: string): number {
  if (!startYmd || !endYmd) return 16;
  const [sy, sm, sd] = startYmd.split('-').map(Number);
  const [ey, em, ed] = endYmd.split('-').map(Number);
  if ([sy, sm, sd, ey, em, ed].some((n) => isNaN(n))) return 16;
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  const diffDays = Math.round((endUtc - startUtc) / (1000 * 60 * 60 * 24));
  return diffDays > 0 && diffDays <= 91 ? 12 : 16;
}

function getStatusBadge(status: Patient['status'] | undefined): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'graduated':
      return {
        label: '終了済み',
        className: 'bg-slate-100 text-slate-700 border-slate-300',
      };
    case 'paused':
      return {
        label: '休止中',
        className: 'bg-amber-50 text-amber-800 border-amber-300',
      };
    case 'active':
    default:
      return {
        label: '継続中',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
  }
}

export const StaffPatients: React.FC<StaffPatientsProps> = ({
  patients,
  pendingMeals = [],
  onSelectPatient,
  onNavigateStaffTab,
  onRefreshPatients,
  onDeletePatient,
}) => {
  // 氏名検索・ステータス分類
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<PatientStatusFilter>('active');
  const [updatingStatusPatientId, setUpdatingStatusPatientId] = useState<string | null>(null);

  // モーダル開閉
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [isSupabaseModalOpen, setIsSupabaseModalOpen] = useState(false);
  const [, setConnectionTick] = useState(0);

  // 個別患者削除モーダルのステート
  const [deleteTargetPatient, setDeleteTargetPatient] = useState<Patient | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // 新規登録フォームステート
  const [formData, setFormData] = useState({
    name: '',
    age: '',
    height: '',
    initialWeight: '',
    targetWeight: '',
    targetCalories: '',
    programStartDate: getLocalTodayDateStr(),
    notes: '',
    healthConsiderations: [] as string[],
  });
  const [isTargetCaloriesManuallyEdited, setIsTargetCaloriesManuallyEdited] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [statusErrorToast, setStatusErrorToast] = useState<string | null>(null);

  // ステータス別の件数カウント
  const statusCounts = useMemo(() => {
    const counts = { active: 0, paused: 0, graduated: 0 };
    for (const p of patients) {
      const s = p.status || 'active';
      if (s === 'graduated') counts.graduated += 1;
      else if (s === 'paused') counts.paused += 1;
      else counts.active += 1;
    }
    return counts;
  }, [patients]);

  // ステータス絞り込み + 氏名検索 + 開始日の新しい順ソート
  const filteredAndSortedPatients = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return [...patients]
      .filter((p) => {
        const currentStatus = p.status || 'active';
        if (currentStatus !== statusFilter) return false;
        if (!normalizedQuery) return true;
        const nameMatch = (p.name || '').toLowerCase().includes(normalizedQuery);
        const kanaMatch = (p.nameKana || '').toLowerCase().includes(normalizedQuery);
        return nameMatch || kanaMatch;
      })
      .sort((a, b) => {
        const startA = a.programStartDate || '';
        const startB = b.programStartDate || '';
        const diff = startB.localeCompare(startA);
        if (diff !== 0) return diff;
        return (a.name || '').localeCompare(b.name || '', 'ja');
      });
  }, [patients, statusFilter, searchQuery]);

  // 目標体重から目標カロリー（目標体重 × 34）のリアルタイムプレビュー算出
  const previewTargetCalories = useMemo(() => {
    const parsed = parseFloat(formData.targetWeight);
    if (isNaN(parsed) || parsed <= 0 || parsed > 500) return null;
    return calculateLogicalTargetCalories(parsed);
  }, [formData.targetWeight]);

  // 開始日から3ヶ月（12週間・84日後）の終了予定日を自動算出
  const previewEndDate = useMemo(() => {
    return addDaysToYmd(formData.programStartDate, 84);
  }, [formData.programStartDate]);

  // ステータス変更ハンドラー（データ削除なし）
  const handleChangeStatus = async (
    patient: Patient,
    nextStatus: 'active' | 'paused' | 'graduated'
  ) => {
    const currentStatus = patient.status || 'active';
    if (currentStatus === nextStatus) return;

    setUpdatingStatusPatientId(patient.id);
    setStatusErrorToast(null);
    try {
      await dataService.updatePatientStatus(patient.id, nextStatus);
      if (onRefreshPatients) {
        await onRefreshPatients();
      }
      const nextLabel = getStatusBadge(nextStatus).label;
      setSuccessToast(
        `${patient.name} 様のステータスを「${nextLabel}」に変更しました（記録データは保持されます）。`
      );
      setTimeout(() => setSuccessToast(null), 4000);
    } catch (err: any) {
      console.error('[StaffPatients] Status update error:', err);
      setStatusErrorToast(err?.message || 'ステータスの更新に失敗しました。');
      setTimeout(() => setStatusErrorToast(null), 5000);
    } finally {
      setUpdatingStatusPatientId(null);
    }
  };

  // 患者個別削除ハンドラー（patient-001保護・関連データのみ削除）
  const handleConfirmDelete = async () => {
    if (!deleteTargetPatient) return;
    if (deleteTargetPatient.id === 'patient-001') {
      setDeleteError('初期基準患者（佐藤 美咲 様 / patient-001）は保護対象のため削除できません。');
      return;
    }

    setIsDeleting(true);
    setDeleteError(null);
    try {
      if (onDeletePatient) {
        await onDeletePatient(deleteTargetPatient.id);
      } else {
        await dataService.deletePatient(deleteTargetPatient.id);
        if (onRefreshPatients) {
          await onRefreshPatients();
        }
      }
      setSuccessToast(`患者「${deleteTargetPatient.name} 様」のカルテおよび関連データを安全に削除しました。`);
      setDeleteTargetPatient(null);
    } catch (err: any) {
      console.error('Failed to delete patient:', err);
      setDeleteError(err?.message || '患者カルテの削除に失敗しました。');
    } finally {
      setIsDeleting(false);
    }
  };

  // 新規患者登録ハンドラー
  const handleCreatePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setErrorMessage('患者名を入力してください。');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(formData.programStartDate.trim())) {
      setErrorMessage('開始日を正しく選択してください。');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const parsedHeight = formData.height.trim() !== '' ? parseFloat(formData.height) : undefined;
      const parsedInitialWeight =
        formData.initialWeight.trim() !== '' ? parseFloat(formData.initialWeight) : undefined;
      const parsedTargetWeight =
        formData.targetWeight.trim() !== '' ? parseFloat(formData.targetWeight) : undefined;
      const parsedAge = formData.age.trim() !== '' ? Number(formData.age.trim()) : undefined;
      const parsedTargetCalories =
        formData.targetCalories.trim() !== '' ? Number(formData.targetCalories.trim()) : undefined;

      if (
        parsedAge !== undefined &&
        (isNaN(parsedAge) || !Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 130)
      ) {
        throw new Error('年齢は 1〜130 の整数で入力してください。');
      }
      if (typeof parsedHeight === 'number' && (isNaN(parsedHeight) || parsedHeight <= 0 || parsedHeight > 300)) {
        throw new Error('身長は正の数値（0cm超〜300cm以下）を入力してください。');
      }
      if (
        typeof parsedInitialWeight === 'number' &&
        (isNaN(parsedInitialWeight) || parsedInitialWeight <= 0 || parsedInitialWeight > 500)
      ) {
        throw new Error('開始時体重は正の数値（0kg超〜500kg以下）を入力してください。');
      }
      if (
        typeof parsedTargetWeight === 'number' &&
        (isNaN(parsedTargetWeight) || parsedTargetWeight <= 0 || parsedTargetWeight > 500)
      ) {
        throw new Error('目標体重は正の数値（0kg超〜500kg以下）を入力してください。');
      }
      if (
        parsedTargetCalories !== undefined &&
        (isNaN(parsedTargetCalories) || !isFinite(parsedTargetCalories) || parsedTargetCalories < 500 || parsedTargetCalories > 8000)
      ) {
        throw new Error('目標摂取カロリーは 500〜8000 kcal の範囲で入力してください。');
      }

      const newPatient = await dataService.createPatient({
        name: formData.name.trim(),
        registeredAge: parsedAge ?? null,
        programStartDate: formData.programStartDate.trim(),
        height: parsedHeight,
        initialWeight: parsedInitialWeight,
        targetWeight: parsedTargetWeight,
        targetDailyCalories: parsedTargetCalories ?? null,
        notes: formData.notes.trim() || undefined,
        medicalHistory: formData.healthConsiderations,
      });

      setIsModalOpen(false);
      setFormData({
        name: '',
        age: '',
        height: '',
        initialWeight: '',
        targetWeight: '',
        targetCalories: '',
        programStartDate: getLocalTodayDateStr(),
        notes: '',
        healthConsiderations: [],
      });
      setIsTargetCaloriesManuallyEdited(false);

      if (onRefreshPatients) {
        await onRefreshPatients();
      }

      if (newPatient && newPatient.id) {
        onSelectPatient(newPatient.id);
      }

      const isCloud = dataService.isSupabaseConnected() && newPatient.storageSource === 'supabase';
      setSuccessToast(
        isCloud
          ? `${newPatient.name} 様のカルテ（3ヶ月・12週間コース）をSupabaseへ登録しました`
          : `${newPatient.name} 様のカルテ（3ヶ月・12週間コース）を端末に保存しました（未同期）`
      );
      setTimeout(() => setSuccessToast(null), 4000);
    } catch (err: any) {
      console.error('[StaffPatients] Registration error:', err);
      setErrorMessage(err.message || '患者の登録に失敗しました。接続状態をご確認ください。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isSupabaseConnected = dataService.isSupabaseConnected();

  return (
    <div className="space-y-4 pb-20">
      {/* 成功トースト */}
      {successToast && (
        <div className="bg-emerald-500 text-white text-xs font-semibold px-4 py-3 rounded-xl shadow-md flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successToast}</span>
        </div>
      )}

      {/* エラートースト */}
      {statusErrorToast && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold px-4 py-3 rounded-xl shadow-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{statusErrorToast}</span>
        </div>
      )}

      {/* ヘッダーエリア */}
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-rose-600" />
              ダイエット指導 患者一覧
            </h2>
            <p className="text-xs text-slate-500">
              登録患者 {patients.length}名（開始日の新しい順）
            </p>
          </div>

          {/* 新規患者登録ボタン */}
          <button
            type="button"
            onClick={() => {
              setErrorMessage(null);
              setFormData((prev) => ({
                ...prev,
                programStartDate: prev.programStartDate || getLocalTodayDateStr(),
              }));
              setIsModalOpen(true);
            }}
            className="flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white px-3.5 py-2 rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            <span>新規患者登録</span>
          </button>
        </div>

        {/* 補助ツールボタン: DB接続設定 & バックアップ */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsSupabaseModalOpen(true)}
            className="flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 px-3 py-1.5 rounded-xl text-xs font-semibold shadow-2xs transition-all cursor-pointer"
            title="Supabase接続確認・設定"
          >
            <Database className="w-3.5 h-3.5 text-slate-500" />
            <span>DB接続設定</span>
            <span
              className={`w-2 h-2 rounded-full ${
                isSupabaseConnected ? 'bg-emerald-500' : 'bg-slate-400'
              }`}
            />
          </button>
          <button
            type="button"
            onClick={() => setIsBackupModalOpen(true)}
            className="flex items-center gap-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 px-3 py-1.5 rounded-xl text-xs font-bold shadow-2xs transition-all cursor-pointer"
            title="患者データの安全バックアップ (JSON保存)"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600" />
            <span>バックアップ</span>
          </button>
        </div>
      </div>

      {/* 氏名検索 + ステータス分類タブ */}
      <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs space-y-2.5">
        {/* 氏名検索 */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="患者名で検索（部分一致）"
            className="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-rose-400 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
              aria-label="検索をクリア"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* 継続中 / 休止中 / 終了済み 分類タブ */}
        <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
          {(
            [
              { key: 'active', label: '継続中', count: statusCounts.active },
              { key: 'paused', label: '休止中', count: statusCounts.paused },
              { key: 'graduated', label: '終了済み', count: statusCounts.graduated },
            ] as const
          ).map((tab) => {
            const isActive = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer ${
                  isActive
                    ? 'bg-white text-rose-600 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                    isActive
                      ? 'bg-rose-50 text-rose-700'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 患者一覧リスト */}
      <div className="space-y-3">
        {filteredAndSortedPatients.length === 0 ? (
          <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center space-y-2 shadow-2xs">
            <Users className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-xs font-bold text-slate-700">
              {searchQuery.trim()
                ? `「${searchQuery.trim()}」に一致する${getStatusBadge(statusFilter).label}の患者が見つかりません`
                : `${getStatusBadge(statusFilter).label}の患者は登録されていません`}
            </p>
            {searchQuery.trim() && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
              >
                検索条件をクリア
              </button>
            )}
          </div>
        ) : (
          filteredAndSortedPatients.map((p) => {
            const hasInitialWeight = p.profile?.initialWeight != null;
            const hasTargetWeight = p.profile?.targetWeight != null;
            const currentDisplayWeight =
              p.profile?.currentWeight != null
                ? p.profile.currentWeight
                : p.profile?.currentWeight === null
                ? null
                : hasInitialWeight
                ? p.profile!.initialWeight!
                : null;
            const weightDiff =
              currentDisplayWeight != null && hasTargetWeight
                ? currentDisplayWeight - p.profile!.targetWeight!
                : null;

            const calConf = p.goal?.calorieConfirmation;
            const isIndividualConfirmed =
              calConf?.isConfirmed === true &&
              typeof calConf.confirmedCalories === 'number' &&
              isFinite(calConf.confirmedCalories) &&
              calConf.confirmedCalories > 0 &&
              p.goal?.targetDailyCalories !== undefined &&
              Math.round(calConf.confirmedCalories) === Math.round(p.goal.targetDailyCalories);
            const logicalTargetCalories = isIndividualConfirmed
              ? Math.round(calConf!.confirmedCalories)
              : calculateLogicalTargetCalories(p.profile?.targetWeight);
            const birthDateAge = calculateAgeFromBirthDate(p.birthDate);
            const displayAge = birthDateAge !== null ? birthDateAge : (p.profile?.registeredAge ?? null);
            const courseWeeks = getCourseWeeksLabel(p.programStartDate, p.programEndDate);
            const statusBadge = getStatusBadge(p.status);

            const patientMedicalHistory = Array.isArray(p.profile?.medicalHistory)
              ? p.profile.medicalHistory
              : [];
            const matchedConditions = patientMedicalHistory.filter((item) =>
              (HEALTH_CONSIDERATION_OPTIONS as readonly string[]).includes(item)
            );
            const customConditions = patientMedicalHistory.filter(
              (item) => !(HEALTH_CONSIDERATION_OPTIONS as readonly string[]).includes(item)
            );
            const isHealthUnconfirmed = patientMedicalHistory.length === 0;
            const pendingCount = pendingMeals.filter(
              (m) => m.patientId === p.id && m.status === 'ai_proposed'
            ).length;

            return (
              <div
                key={p.id}
                onClick={() => {
                  onSelectPatient(p.id);
                  onNavigateStaffTab('patient_detail');
                }}
                className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-rose-300 transition-all cursor-pointer space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center font-bold shrink-0">
                      <User className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      {p.nameKana && p.nameKana !== p.name && (
                        <div className="text-[10px] text-slate-400 font-medium truncate">
                          {p.nameKana}
                        </div>
                      )}
                      <div className="text-sm font-bold text-slate-900 truncate flex items-center gap-1.5">
                        <span>{p.name} 様</span>
                        {displayAge !== null && (
                          <span className="text-[11px] font-medium text-slate-500">
                            ({displayAge}歳)
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5 flex-wrap">
                        <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>開始日: {p.programStartDate}</span>
                        <span className="text-slate-300">|</span>
                        <span>
                          第 {p.currentWeek} 週 / {courseWeeks}週
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <div className="flex items-center gap-1">
                      {p.storageSource === 'supabase' ? (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                          Supabase DB
                        </span>
                      ) : (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                          端末内保存 (未同期)
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusBadge.className}`}
                      >
                        {statusBadge.label}
                      </span>
                    </div>
                    {pendingCount > 0 && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                        <Bell className="w-3 h-3 text-amber-600" />
                        確認待ち {pendingCount}件
                      </span>
                    )}
                    <ChevronRight className="w-4 h-4 text-slate-400 mt-0.5" />
                  </div>
                </div>

                {/* 健康配慮事項バッジ */}
                <div className="flex flex-wrap items-center gap-1">
                  {isHealthUnconfirmed ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                      <AlertTriangle className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                      <span>健康情報未確認</span>
                    </span>
                  ) : (
                    <>
                      {matchedConditions.map((cond) => (
                        <span
                          key={cond}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                            cond.includes('糖尿病') || cond.includes('腎疾患')
                              ? 'bg-rose-50 text-rose-800 border-rose-300'
                              : cond.includes('授乳') || cond.includes('産後') || cond.includes('服薬')
                              ? 'bg-amber-50 text-amber-900 border-amber-300'
                              : 'bg-orange-50 text-orange-800 border-orange-300'
                          }`}
                        >
                          <AlertCircle className="w-2.5 h-2.5 shrink-0" />
                          <span>{cond}</span>
                        </span>
                      ))}
                      {customConditions.map((cust, idx) => (
                        <span
                          key={`custom-${idx}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-50 text-slate-700 border border-slate-300"
                        >
                          <span>特記事項: {cust}</span>
                        </span>
                      ))}
                    </>
                  )}
                </div>

                {/* 現在体重・目標体重・目標カロリー（目標体重 × 34） */}
                <div className="grid grid-cols-3 gap-2 bg-slate-50 p-2.5 rounded-xl text-center text-xs">
                  <div>
                    <span className="text-[10px] text-slate-400 block">現在の体重</span>
                    <span
                      className={`font-bold ${
                        currentDisplayWeight != null
                          ? 'text-slate-900'
                          : 'text-slate-400 font-normal'
                      }`}
                    >
                      {currentDisplayWeight != null
                        ? `${currentDisplayWeight} kg`
                        : p.profile?.currentWeight === null
                        ? '未設定'
                        : '未測定'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">目標体重</span>
                    <span
                      className={`font-bold ${
                        hasTargetWeight ? 'text-rose-600' : 'text-slate-400 font-normal'
                      }`}
                    >
                      {hasTargetWeight ? `${p.profile!.targetWeight} kg` : '未設定'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">目標カロリー</span>
                    <span
                      className={`font-bold ${
                        logicalTargetCalories != null
                          ? 'text-slate-800'
                          : 'text-slate-400 font-normal'
                      }`}
                    >
                      {logicalTargetCalories != null
                        ? `${logicalTargetCalories.toLocaleString()} kcal`
                        : '未計算'}
                    </span>
                  </div>
                </div>

                {/* 進捗状況・ステータス切替 */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                  {weightDiff != null ? (
                    weightDiff > 0 ? (
                      <span className="flex items-center gap-1 text-emerald-700 font-semibold">
                        <TrendingDown className="w-3.5 h-3.5" />
                        目標まであと -{weightDiff.toFixed(1)}kg
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-emerald-700 font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        目標体重達成
                      </span>
                    )
                  ) : (
                    <span className="text-slate-400">初回測定・目標設定待ち</span>
                  )}

                  {/* ステータス変更（データ削除なし） */}
                  <div
                    className="flex items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <label
                      htmlFor={`status-${p.id}`}
                      className="text-[10px] text-slate-400 font-medium"
                    >
                      状態:
                    </label>
                    <select
                      id={`status-${p.id}`}
                      value={p.status || 'active'}
                      disabled={updatingStatusPatientId === p.id}
                      onChange={(e) =>
                        handleChangeStatus(
                          p,
                          e.target.value as 'active' | 'paused' | 'graduated'
                        )
                      }
                      className="text-[11px] font-semibold bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg px-2 py-0.5 text-slate-700 focus:outline-none focus:border-rose-400 cursor-pointer disabled:opacity-50"
                    >
                      <option value="active">継続中</option>
                      <option value="paused">休止中</option>
                      <option value="graduated">終了済み</option>
                    </select>
                  </div>
                </div>

                {/* カルテ保護・個別安全削除 */}
                <div className="flex items-center justify-between text-[10px] pt-1.5 border-t border-slate-100">
                  {p.id === 'patient-001' ? (
                    <span className="inline-flex items-center gap-1 text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md font-bold">
                      <ShieldCheck className="w-3 h-3 text-indigo-600" />
                      初期基準カルテ (保護中・削除不可)
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTargetPatient(p);
                        setDeleteError(null);
                      }}
                      className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-0.5 rounded-md font-bold transition-colors cursor-pointer"
                      title="この患者カルテを安全に削除"
                    >
                      <Trash2 className="w-3 h-3 text-rose-500" />
                      <span>カルテ削除</span>
                    </button>
                  )}
                  <span className="text-slate-400 font-mono">
                    期間: {p.programStartDate} 〜 {p.programEndDate}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 新規患者登録モーダル */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/40 backdrop-blur-xs animate-fade-in overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-xl border border-slate-200 overflow-hidden my-auto">
            <div className="flex items-center justify-between px-4 py-3 bg-slate-50 border-b border-slate-200">
              <div className="flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-800">新規患者登録（3ヶ月・12週間コース）</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreatePatient} className="p-4 space-y-3 text-xs">
              {errorMessage && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-xl flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="text-[11px] leading-relaxed">{errorMessage}</div>
                </div>
              )}

              {/* 患者名 (必須) & 年齢 (任意) */}
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    患者名 <span className="text-rose-500">*必須</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="例: 山田 花子"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 focus:ring-1 focus:ring-rose-500 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    年齢 <span className="text-slate-400 font-normal">(任意)</span>
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min="1"
                      max="130"
                      step="1"
                      placeholder="例: 38"
                      value={formData.age}
                      onChange={(e) => setFormData({ ...formData, age: e.target.value })}
                      className="w-full px-2.5 py-2 pr-7 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs text-center"
                    />
                    <span className="absolute right-2.5 top-2 text-[11px] text-slate-400">歳</span>
                  </div>
                </div>
              </div>

              {/* 開始日（3ヶ月・12週間コース自動算出） */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  ダイエット開始日
                </label>
                <input
                  type="date"
                  value={formData.programStartDate}
                  onChange={(e) =>
                    setFormData({ ...formData, programStartDate: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs"
                />
                {previewEndDate && (
                  <p className="mt-1 text-[11px] text-slate-500 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-slate-400" />
                    <span>
                      標準コース期間: 3ヶ月（12週間 / 84日間） → 終了予定日{' '}
                      <strong className="text-slate-700">{previewEndDate}</strong>
                    </span>
                  </p>
                )}
              </div>

              {/* 身長・開始時体重・目標体重 */}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                    身長 (cm)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="未入力可"
                    value={formData.height}
                    onChange={(e) => setFormData({ ...formData, height: e.target.value })}
                    className="w-full px-2 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs text-center"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                    開始時体重 (kg)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="未入力可"
                    value={formData.initialWeight}
                    onChange={(e) => setFormData({ ...formData, initialWeight: e.target.value })}
                    className="w-full px-2 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs text-center"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                    目標体重 (kg)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="未入力可"
                    value={formData.targetWeight}
                    onChange={(e) => {
                      const nextTargetWeight = e.target.value;
                      const parsed = parseFloat(nextTargetWeight);
                      const autoCals =
                        !isNaN(parsed) && parsed > 0 && parsed <= 500
                          ? calculateLogicalTargetCalories(parsed)
                          : null;
                      setFormData((prev) => ({
                        ...prev,
                        targetWeight: nextTargetWeight,
                        targetCalories: isTargetCaloriesManuallyEdited
                          ? prev.targetCalories
                          : autoCals != null
                          ? String(autoCals)
                          : '',
                      }));
                    }}
                    className="w-full px-2 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs text-center"
                  />
                </div>
              </div>

              {/* 目標摂取カロリー（目標体重 × 34 を初期値として編集・確認可能） */}
              <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-bold text-rose-900 flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-rose-600" />
                    目標摂取カロリー（kcal/日）
                  </label>
                  {isTargetCaloriesManuallyEdited && previewTargetCalories != null && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsTargetCaloriesManuallyEdited(false);
                        setFormData((prev) => ({
                          ...prev,
                          targetCalories: String(previewTargetCalories),
                        }));
                      }}
                      className="text-[10px] font-bold text-rose-700 hover:underline cursor-pointer"
                    >
                      自動計算値（{previewTargetCalories.toLocaleString()} kcal）に戻す
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type="number"
                      min="500"
                      max="8000"
                      step="10"
                      placeholder={
                        previewTargetCalories != null
                          ? String(previewTargetCalories)
                          : '目標体重を入力すると自動計算'
                      }
                      value={formData.targetCalories}
                      onChange={(e) => {
                        setIsTargetCaloriesManuallyEdited(true);
                        setFormData((prev) => ({
                          ...prev,
                          targetCalories: e.target.value,
                        }));
                      }}
                      className="w-full px-3 py-1.5 pr-14 bg-white border border-rose-300 rounded-xl text-sm font-bold text-rose-700 focus:outline-rose-500"
                    />
                    <span className="absolute right-3 top-2 text-[11px] font-bold text-rose-500">
                      kcal / 日
                    </span>
                  </div>
                </div>
                <p className="text-[10px] text-rose-800/80 leading-relaxed">
                  標準計算式: 目標体重（kg）× 34（必要に応じて編集してそのまま登録できます）
                </p>
              </div>

              {/* 健康上の配慮事項（任意・選択式） */}
              <div className="bg-amber-50/60 p-3 rounded-xl border border-amber-200/80 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block font-bold text-slate-800 text-xs">
                    健康上の配慮事項 <span className="text-slate-400 font-normal">(任意・複数選択可)</span>
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {HEALTH_CONSIDERATION_OPTIONS.map((option) => {
                    const isChecked = formData.healthConsiderations.includes(option);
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
                              setFormData({
                                ...formData,
                                healthConsiderations: [...formData.healthConsiderations, option],
                              });
                            } else {
                              setFormData({
                                ...formData,
                                healthConsiderations: formData.healthConsiderations.filter(
                                  (c) => c !== option
                                ),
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
              </div>

              {/* カルテ・問診メモ (任意) */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  カルテ・問診メモ <span className="text-slate-400 font-normal">(任意)</span>
                </label>
                <textarea
                  rows={2}
                  placeholder="主訴、要望、特記事項など（未入力可）"
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-rose-500 text-xs"
                />
              </div>

              {/* アクションボタン */}
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSubmitting}
                  className="px-3.5 py-2 rounded-xl text-slate-600 bg-slate-100 hover:bg-slate-200 text-xs font-semibold cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>保存中...</span>
                    </>
                  ) : (
                    <span>
                      {isSupabaseConnected ? 'Supabaseへ登録' : '端末に保存（未同期）'}
                    </span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 個別患者削除確認モーダル */}
      {deleteTargetPatient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/40 backdrop-blur-xs animate-fade-in overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-xl border border-slate-200 overflow-hidden my-auto">
            <div className="flex items-center justify-between px-4 py-3 bg-rose-50 border-b border-rose-100">
              <div className="flex items-center gap-1.5">
                <Trash2 className="w-4 h-4 text-rose-600" />
                <h3 className="text-sm font-bold text-rose-900">患者カルテの個別削除</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isDeleting) {
                    setDeleteTargetPatient(null);
                    setDeleteError(null);
                  }
                }}
                disabled={isDeleting}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              {deleteError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-xl flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="text-[11px] leading-relaxed">{deleteError}</div>
                </div>
              )}

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
                <div className="text-[11px] text-slate-500 font-medium">削除対象患者:</div>
                <div className="text-sm font-bold text-slate-900">
                  {deleteTargetPatient.name} 様（ID: {deleteTargetPatient.id}）
                </div>
              </div>

              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 space-y-1.5 text-amber-900 text-[11px]">
                <div className="font-bold flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  安全な個別削除の影響範囲
                </div>
                <ul className="list-disc list-inside space-y-0.5 text-[10px] text-amber-800 ml-1">
                  <li>当該患者の食事記録、InBody記録、相談履歴、目標設定のみが安全に削除されます。</li>
                  <li>初期基準患者（佐藤 美咲 様 / patient-001）や他の患者のデータには一切影響しません。</li>
                  <li>一度削除したデータは復元できません。</li>
                </ul>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setDeleteTargetPatient(null);
                    setDeleteError(null);
                  }}
                  disabled={isDeleting}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={isDeleting}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  {isDeleting ? (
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

      {/* Supabase接続設定・確認モーダル */}
      <SupabaseSettingsModal
        isOpen={isSupabaseModalOpen}
        onClose={() => setIsSupabaseModalOpen(false)}
        onConnectionUpdated={() => setConnectionTick((t) => t + 1)}
      />

      {/* バックアップモーダル */}
      <DataBackupModal
        isOpen={isBackupModalOpen}
        onClose={() => setIsBackupModalOpen(false)}
      />
    </div>
  );
};
