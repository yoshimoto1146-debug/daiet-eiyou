import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Patient, MealRecord, InBodyRecord, StaffTab } from '../../types';
import {
  LayoutDashboard,
  Users,
  AlertCircle,
  AlertTriangle,
  TrendingDown,
  TrendingUp,
  ChevronRight,
  ShieldCheck,
  CheckCircle2,
  Bell,
  Scale,
  Calendar,
  Search,
  Filter,
  ArrowUpDown,
  RotateCw,
  Clock,
  UserCheck,
  FileText,
  Sparkles,
  Info,
  ExternalLink,
  Download,
} from 'lucide-react';
import { dataService } from '../../services/dataService';
import { DataBackupModal } from '../common/DataBackupModal';
import {
  calculatePatientOperationStatus,
  buildOperationalDashboardSummary,
  PatientOperationStatus,
  getTodayYmd,
} from '../../utils/staffOperationsCalculator';

interface StaffDashboardProps {
  patients: Patient[];
  pendingMeals: MealRecord[];
  onNavigateStaffTab: (tab: StaffTab) => void;
  onSelectPatient?: (patientId: string) => void;
  onRefreshData?: () => Promise<void>;
}

type FilterType =
  | 'all'
  | 'needs_action'
  | 'pending_meals'
  | 'no_meals_7days'
  | 'inbody_unmeasured'
  | 'missing_info'
  | 'no_action_needed';

type SortType = 'status_order' | 'week_desc' | 'week_asc' | 'pending_count' | 'name';

export const StaffDashboard: React.FC<StaffDashboardProps> = ({
  patients,
  pendingMeals,
  onNavigateStaffTab,
  onSelectPatient,
  onRefreshData,
}) => {
  // 全患者の食事・InBodyデータ（運用ダッシュボード判定用）
  const [allMeals, setAllMeals] = useState<MealRecord[]>([]);
  const [allInBodies, setAllInBodies] = useState<InBodyRecord[]>([]);
  const [isLoadingRecords, setIsLoadingRecords] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);

  // フィルター・検索・ソートステート
  const [selectedFilter, setSelectedFilter] = useState<FilterType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOption, setSortOption] = useState<SortType>('status_order');

  // 本日の日付（表示用・計算用）
  const todayYmd = useMemo(() => getTodayYmd(), []);
  const todayFormatted = useMemo(() => {
    const d = new Date();
    const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 (${dayNames[d.getDay()]})`;
  }, []);

  // データ取得処理
  const loadDashboardData = useCallback(async () => {
    try {
      const [meals, inbodies] = await Promise.all([
        dataService.getAllMealRecords(),
        dataService.getAllInBodyRecords(),
      ]);
      setAllMeals(meals);
      setAllInBodies(inbodies);
    } catch (err) {
      console.error('[StaffDashboard] Failed to load operation records:', err);
    } finally {
      setIsLoadingRecords(false);
    }
  }, []);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData, patients.length, pendingMeals.length]);

  // 手動更新ハンドラー
  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (onRefreshData) {
        await onRefreshData();
      }
      await loadDashboardData();
    } catch (err) {
      console.error('[StaffDashboard] Refresh error:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  // 全患者の運用状況算出
  const patientStatuses: PatientOperationStatus[] = useMemo(() => {
    return patients.map((p) =>
      calculatePatientOperationStatus(p, allMeals, allInBodies, pendingMeals, todayYmd)
    );
  }, [patients, allMeals, allInBodies, pendingMeals, todayYmd]);

  // 全体KPIサマリー
  const summary = useMemo(() => {
    return buildOperationalDashboardSummary(patientStatuses);
  }, [patientStatuses]);

  // フィルタリング
  const filteredStatuses = useMemo(() => {
    return patientStatuses.filter((s) => {
      // 1. タブフィルター
      if (selectedFilter === 'needs_action' && !s.needsAction) return false;
      if (selectedFilter === 'pending_meals' && !s.hasPendingMeals) return false;
      if (selectedFilter === 'no_meals_7days' && !s.hasNoMealsInPast7Days) return false;
      if (selectedFilter === 'inbody_unmeasured' && !s.isInBodyUnmeasured) return false;
      if (selectedFilter === 'missing_info' && !s.isMissingBasicInfo) return false;
      if (selectedFilter === 'no_action_needed' && s.needsAction) return false;

      // 2. 検索クエリ
      if (searchQuery.trim()) {
        const query = searchQuery.trim().toLowerCase();
        const nameMatch = s.patient.name.toLowerCase().includes(query);
        const kanaMatch = (s.patient.nameKana || '').toLowerCase().includes(query);
        if (!nameMatch && !kanaMatch) return false;
      }

      return true;
    });
  }, [patientStatuses, selectedFilter, searchQuery]);

  // ソート処理（客観的状態順）
  const sortedStatuses = useMemo(() => {
    const list = [...filteredStatuses];
    list.sort((a, b) => {
      if (sortOption === 'status_order') {
        // 客観的状態優先順位（1: 食事確認待ち, 2: 基本情報不足, 3: InBody未測定, 4: 7日間未記録, 5: 要対応なし）
        if (a.statusSortOrder !== b.statusSortOrder) {
          return a.statusSortOrder - b.statusSortOrder;
        }
        return b.programWeek - a.programWeek;
      }
      if (sortOption === 'week_desc') {
        return b.programWeek - a.programWeek;
      }
      if (sortOption === 'week_asc') {
        return a.programWeek - b.programWeek;
      }
      if (sortOption === 'pending_count') {
        return b.pendingMealsCount - a.pendingMealsCount;
      }
      if (sortOption === 'name') {
        return a.patient.name.localeCompare(b.patient.name, 'ja');
      }
      return 0;
    });
    return list;
  }, [filteredStatuses, sortOption]);

  // 患者カルテへの移動ハンドラー
  const handleOpenPatientDetail = (patientId: string) => {
    if (onSelectPatient) {
      onSelectPatient(patientId);
    }
    onNavigateStaffTab('patient_detail');
  };

  // 食事確認への移動ハンドラー
  const handleOpenPendingReviews = (patientId?: string) => {
    if (patientId && onSelectPatient) {
      onSelectPatient(patientId);
    }
    onNavigateStaffTab('pending_reviews');
  };

  return (
    <div className="space-y-4 pb-20">
      {/* 画面トップヘッダー */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-rose-100 text-rose-700">
              <LayoutDashboard className="w-4 h-4" />
            </span>
            <h2 className="text-base font-black text-slate-900 tracking-tight">
              スタッフ運用ダッシュボード
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            本日の要対応患者・食事確認・InBody測定・記録状況の総合管理
          </p>
        </div>

        {/* アクションボタン群 ＆ 日付バッジ */}
        <div className="flex flex-col items-end gap-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsBackupModalOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-300 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 active:scale-95 transition-all shadow-xs"
              title="患者データの安全バックアップ (JSON保存)"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>バックアップ</span>
            </button>
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 active:scale-95 transition-all shadow-xs disabled:opacity-50"
              title="最新データを再取得"
            >
              <RotateCw className={`w-3.5 h-3.5 text-slate-500 ${isRefreshing ? 'animate-spin text-rose-600' : ''}`} />
              <span>{isRefreshing ? '同期中...' : '再同期'}</span>
            </button>
          </div>
          <span className="text-[10px] text-slate-400 font-medium">
            {todayFormatted}
          </span>
        </div>
      </div>

      {/* トップアラートバナー（要確認事項がある場合） */}
      {summary.pendingMealsTotalCount > 0 ? (
        <div
          onClick={() => handleOpenPendingReviews()}
          className="bg-amber-500/10 border-2 border-amber-500/30 p-3.5 rounded-2xl cursor-pointer hover:bg-amber-500/15 transition-all flex items-center justify-between shadow-xs"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Bell className="w-5 h-5 animate-bounce" />
            </div>
            <div>
              <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                <span>食事確認待ちが {summary.pendingMealsTotalCount} 件 あります</span>
                <span className="text-[10px] bg-amber-200 text-amber-900 px-1.5 py-0.5 rounded-full font-bold">
                  {summary.pendingMealsPatientsCount}名
                </span>
              </div>
              <p className="text-[11px] text-amber-800 mt-0.5">
                AI推定・患者記録を確認し、スタッフ算定・確定を行ってください。
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-amber-600 shrink-0" />
        </div>
      ) : summary.actionRequiredCount > 0 ? (
        <div className="bg-rose-50 border border-rose-200 p-3 rounded-2xl flex items-center gap-2.5 text-xs text-rose-900">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>
            本日要対応の患者が <strong>{summary.actionRequiredCount} 名</strong> います。記録停滞・InBody未測定・基本情報を確認してください。
          </span>
        </div>
      ) : (
        <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-2xl flex items-center gap-2 text-xs text-emerald-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>すべての患者の記録・測定状況が良好です。現在要対応の項目はありません。</span>
        </div>
      )}

      {/* 運用KPIグリッド（タップでクイックフィルター切り替え） */}
      <div className="grid grid-cols-3 gap-2 text-xs">
        {/* 1. 要対応患者数 */}
        <div
          onClick={() => setSelectedFilter(selectedFilter === 'needs_action' ? 'all' : 'needs_action')}
          className={`p-3 rounded-2xl border transition-all cursor-pointer ${
            selectedFilter === 'needs_action'
              ? 'bg-rose-50 border-rose-400 ring-2 ring-rose-200'
              : 'bg-white border-slate-200 hover:border-rose-300 shadow-xs'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold text-slate-700">要対応患者</span>
            <AlertCircle className={`w-3.5 h-3.5 ${summary.actionRequiredCount > 0 ? 'text-rose-600' : 'text-slate-400'}`} />
          </div>
          <div className="text-xl font-black text-rose-600">
            {summary.actionRequiredCount}
            <span className="text-xs font-normal text-slate-400 ml-1">/ {summary.totalPatients}名</span>
          </div>
          <div className="text-[10px] text-slate-400 mt-1 truncate">
            {summary.actionRequiredCount > 0 ? '確認・測定・設定が必要' : '要対応患者なし'}
          </div>
        </div>

        {/* 2. 食事確認待ち */}
        <div
          onClick={() => setSelectedFilter(selectedFilter === 'pending_meals' ? 'all' : 'pending_meals')}
          className={`p-3 rounded-2xl border transition-all cursor-pointer ${
            selectedFilter === 'pending_meals'
              ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-200'
              : 'bg-white border-slate-200 hover:border-amber-300 shadow-xs'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold text-slate-700">食事確認待ち</span>
            <Bell className={`w-3.5 h-3.5 ${summary.pendingMealsTotalCount > 0 ? 'text-amber-500' : 'text-slate-400'}`} />
          </div>
          <div className="text-xl font-black text-amber-600">
            {summary.pendingMealsTotalCount}
            <span className="text-xs font-normal text-slate-400 ml-1">件</span>
          </div>
          <div className="text-[10px] text-slate-400 mt-1 truncate">
            {summary.pendingMealsPatientsCount > 0 ? `${summary.pendingMealsPatientsCount}名の患者` : '未確定なし'}
          </div>
        </div>

        {/* 3. 7日間未記録 */}
        <div
          onClick={() => setSelectedFilter(selectedFilter === 'no_meals_7days' ? 'all' : 'no_meals_7days')}
          className={`p-3 rounded-2xl border transition-all cursor-pointer ${
            selectedFilter === 'no_meals_7days'
              ? 'bg-rose-50 border-rose-400 ring-2 ring-rose-200'
              : 'bg-white border-slate-200 hover:border-rose-300 shadow-xs'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold text-slate-700">7日未記録</span>
            <AlertTriangle className={`w-3.5 h-3.5 ${summary.noMealsPast7DaysCount > 0 ? 'text-rose-500' : 'text-slate-400'}`} />
          </div>
          <div className="text-xl font-black text-rose-600">
            {summary.noMealsPast7DaysCount}
            <span className="text-xs font-normal text-slate-400 ml-1">名</span>
          </div>
          <div className="text-[10px] text-slate-400 mt-1 truncate">
            {summary.noMealsPast7DaysCount > 0 ? '記録停滞・離脱防止' : '停滞なし'}
          </div>
        </div>

        {/* 4. InBody未測定 */}
        <div
          onClick={() => setSelectedFilter(selectedFilter === 'inbody_unmeasured' ? 'all' : 'inbody_unmeasured')}
          className={`p-3 rounded-2xl border transition-all cursor-pointer ${
            selectedFilter === 'inbody_unmeasured'
              ? 'bg-indigo-50 border-indigo-400 ring-2 ring-indigo-200'
              : 'bg-white border-slate-200 hover:border-indigo-300 shadow-xs'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold text-slate-700">InBody未測定</span>
            <Scale className={`w-3.5 h-3.5 ${summary.inBodyUnmeasuredCount > 0 ? 'text-indigo-600' : 'text-slate-400'}`} />
          </div>
          <div className="text-xl font-black text-indigo-700">
            {summary.inBodyUnmeasuredCount}
            <span className="text-xs font-normal text-slate-400 ml-1">名</span>
          </div>
          <div className="text-[10px] text-slate-400 mt-1 truncate">
            初回未測定
          </div>
        </div>

        {/* 5. 基本情報不足 */}
        <div
          onClick={() => setSelectedFilter(selectedFilter === 'missing_info' ? 'all' : 'missing_info')}
          className={`p-3 rounded-2xl border transition-all cursor-pointer ${
            selectedFilter === 'missing_info'
              ? 'bg-slate-100 border-slate-400 ring-2 ring-slate-300'
              : 'bg-white border-slate-200 hover:border-slate-300 shadow-xs'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold text-slate-700">基本情報不足</span>
            <Info className={`w-3.5 h-3.5 ${summary.missingInfoCount > 0 ? 'text-slate-600' : 'text-slate-400'}`} />
          </div>
          <div className="text-xl font-black text-slate-800">
            {summary.missingInfoCount}
            <span className="text-xs font-normal text-slate-400 ml-1">名</span>
          </div>
          <div className="text-[10px] text-slate-400 mt-1 truncate">
            身長・開始/目標体重未入力
          </div>
        </div>

        {/* 6. 要対応なし */}
        <div
          onClick={() => setSelectedFilter(selectedFilter === 'no_action_needed' ? 'all' : 'no_action_needed')}
          className={`p-3 rounded-2xl border transition-all cursor-pointer ${
            selectedFilter === 'no_action_needed'
              ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-200'
              : 'bg-white border-slate-200 hover:border-emerald-300 shadow-xs'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold text-slate-700">要対応なし</span>
            <CheckCircle2 className={`w-3.5 h-3.5 ${summary.healthyCount > 0 ? 'text-emerald-600' : 'text-slate-400'}`} />
          </div>
          <div className="text-xl font-black text-emerald-700">
            {summary.healthyCount}
            <span className="text-xs font-normal text-slate-400 ml-1">名</span>
          </div>
          <div className="text-[10px] text-slate-400 mt-1 truncate">
            記録・測定とも問題なし
          </div>
        </div>
      </div>

      {/* 検索・フィルター・ソートバー */}
      <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs space-y-2.5">
        {/* 検索入力 */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="患者名・フリガナで絞り込み..."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-rose-500 focus:bg-white transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs px-1"
            >
              クリア
            </button>
          )}
        </div>

        {/* フィルタースクロールタブ */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs no-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedFilter('all')}
            className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all ${
              selectedFilter === 'all'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            すべて ({summary.totalPatients})
          </button>

          <button
            type="button"
            onClick={() => setSelectedFilter('needs_action')}
            className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
              selectedFilter === 'needs_action'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-rose-400" />
            要対応のみ ({summary.actionRequiredCount})
          </button>

          <button
            type="button"
            onClick={() => setSelectedFilter('pending_meals')}
            className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
              selectedFilter === 'pending_meals'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
            }`}
          >
            食事確認待ち ({summary.pendingMealsPatientsCount})
          </button>

          <button
            type="button"
            onClick={() => setSelectedFilter('no_meals_7days')}
            className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
              selectedFilter === 'no_meals_7days'
                ? 'bg-rose-700 text-white shadow-xs'
                : 'bg-rose-50 text-rose-800 hover:bg-rose-100'
            }`}
          >
            7日未記録 ({summary.noMealsPast7DaysCount})
          </button>

          <button
            type="button"
            onClick={() => setSelectedFilter('inbody_unmeasured')}
            className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
              selectedFilter === 'inbody_unmeasured'
                ? 'bg-indigo-700 text-white shadow-xs'
                : 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
            }`}
          >
            InBody未測定 ({summary.inBodyUnmeasuredCount})
          </button>

          <button
            type="button"
            onClick={() => setSelectedFilter('missing_info')}
            className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
              selectedFilter === 'missing_info'
                ? 'bg-slate-700 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            基本情報不足 ({summary.missingInfoCount})
          </button>

          <button
            type="button"
            onClick={() => setSelectedFilter('no_action_needed')}
            className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
              selectedFilter === 'no_action_needed'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            要対応なし ({summary.healthyCount})
          </button>
        </div>

        {/* ソートセレクター */}
        <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[11px] text-slate-500">
          <span className="font-medium">
            表示中: <strong>{sortedStatuses.length}名</strong> / 全{summary.totalPatients}名
          </span>
          <div className="flex items-center gap-1.5">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={sortOption}
              onChange={(e) => setSortOption(e.target.value as SortType)}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-700 text-[11px] font-semibold focus:outline-hidden focus:ring-1 focus:ring-rose-500"
            >
              <option value="status_order">要対応状態順 (確認待ち・未入力優先)</option>
              <option value="pending_count">確認待ち件数順</option>
              <option value="week_desc">コース週数 (進んでいる順)</option>
              <option value="week_asc">コース週数 (開始直後順)</option>
              <option value="name">氏名順 (あいうえお順)</option>
            </select>
          </div>
        </div>
      </div>

      {/* 患者一覧リスト */}
      <div className="space-y-3">
        {isLoadingRecords ? (
          <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 space-y-2">
            <div className="w-6 h-6 border-2 border-rose-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-slate-500">運用ステータスを集計中...</p>
          </div>
        ) : sortedStatuses.length === 0 ? (
          <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
            <p className="text-xs font-bold text-slate-700">
              該当する患者はいません
            </p>
            <p className="text-[11px] text-slate-400">
              条件を変更するか「すべて」タブを選択してください。
            </p>
          </div>
        ) : (
          sortedStatuses.map((item) => {
            const { patient, issueTags, needsAction } = item;

            return (
              <div
                key={patient.id}
                className={`bg-white rounded-2xl border p-4 transition-all shadow-xs space-y-3 ${
                  needsAction
                    ? 'border-slate-200 hover:border-rose-300'
                    : 'border-slate-200 hover:border-emerald-300'
                }`}
              >
                {/* 患者カードヘッダー */}
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                        needsAction
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {patient.name.slice(0, 1)}
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400 font-medium">
                        {patient.nameKana || patient.name}
                      </div>
                      <div className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <span>{patient.name} 様</span>
                        {patient.birthDate && (
                          <span className="text-[10px] text-slate-400 font-normal">
                            ({patient.birthDate})
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        <span>
                          第 {item.programWeek} 週 / 16週 ({patient.programStartDate} 開始)
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 総合ステータスバッジ */}
                  <div className="flex flex-col items-end gap-1">
                    {needsAction ? (
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 text-rose-600" />
                        要対応 ({issueTags.length}件)
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        要対応なし
                      </span>
                    )}
                  </div>
                </div>

                {/* 4ヶ月コース進捗ゲージ */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-slate-500">
                    <span>4ヶ月コース進捗</span>
                    <span className="font-bold text-slate-700">
                      {item.courseProgressPercentage}% (第{item.programWeek}週 / 16週)
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-rose-500 rounded-full transition-all duration-300"
                      style={{ width: `${item.courseProgressPercentage}%` }}
                    />
                  </div>
                </div>

                {/* 対応課題アラートタグ群 */}
                {issueTags.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[10px] font-bold text-slate-500 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 text-rose-500" />
                      要対応項目:
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {issueTags.map((tag, idx) => (
                        <div
                          key={idx}
                          className={`text-[11px] font-bold px-2.5 py-1 rounded-xl border flex items-center gap-1.5 ${tag.colorClass}`}
                        >
                          {tag.type === 'pending_meals' && <Bell className="w-3.5 h-3.5" />}
                          {tag.type === 'no_meals_7days' && <AlertTriangle className="w-3.5 h-3.5" />}
                          {tag.type === 'inbody_overdue' && <Scale className="w-3.5 h-3.5" />}
                          {tag.type === 'missing_info' && <Info className="w-3.5 h-3.5" />}
                          <div>
                            <span>{tag.label}</span>
                            {tag.sublabel && (
                              <span className="text-[10px] opacity-80 block font-normal">
                                {tag.sublabel}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 体重・進捗ミニグリッド */}
                <div className="grid grid-cols-4 gap-1.5 bg-slate-50 p-2.5 rounded-xl text-center text-xs">
                  <div>
                    <span className="text-[10px] text-slate-400 block">開始体重</span>
                    <span className="font-bold text-slate-700">
                      {item.initialWeight != null ? `${item.initialWeight} kg` : '未登録'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">現在体重</span>
                    <span className="font-bold text-slate-900">
                      {item.currentWeight != null ? `${item.currentWeight} kg` : '未測定'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">減量実績</span>
                    <span
                      className={`font-bold flex items-center justify-center gap-0.5 ${
                        item.weightLossKg != null && item.weightLossKg > 0
                          ? 'text-emerald-700'
                          : item.weightLossKg != null && item.weightLossKg < 0
                          ? 'text-rose-600'
                          : 'text-slate-600'
                      }`}
                    >
                      {item.weightLossKg != null ? (
                        item.weightLossKg > 0 ? (
                          <>
                            <TrendingDown className="w-3 h-3 text-emerald-600" />
                            -{item.weightLossKg} kg
                          </>
                        ) : item.weightLossKg < 0 ? (
                          <>
                            <TrendingUp className="w-3 h-3 text-rose-500" />
                            +{Math.abs(item.weightLossKg)} kg
                          </>
                        ) : (
                          '±0.0 kg'
                        )
                      ) : (
                        '—'
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">目標体重</span>
                    <span className="font-bold text-rose-600">
                      {item.targetWeight != null ? `${item.targetWeight} kg` : '未設定'}
                    </span>
                  </div>
                </div>

                {/* 直近アクティビティ状況 */}
                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                  <div className="flex items-center gap-3">
                    <span title="最新食事記録">
                      食事: <strong>{item.latestMeal ? item.latestMeal.mealDate : '未記録'}</strong>
                      {item.daysSinceLastMeal != null && (
                        <span className="text-[10px] text-slate-400 ml-1">
                          ({item.daysSinceLastMeal}日前)
                        </span>
                      )}
                    </span>
                    <span title="最新InBody測定">
                      InBody: <strong>{item.latestInBody ? item.latestInBody.measuredAt.split(' ')[0] : '未測定'}</strong>
                      {item.daysSinceLastInBody != null && (
                        <span className="text-[10px] text-slate-400 ml-1">
                          ({item.daysSinceLastInBody}日前)
                        </span>
                      )}
                    </span>
                  </div>
                </div>

                {/* 操作アクションボタン */}
                <div className="flex items-center justify-end gap-2 pt-1">
                  {item.hasPendingMeals && (
                    <button
                      type="button"
                      onClick={() => handleOpenPendingReviews(patient.id)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-xs font-bold transition-all"
                    >
                      <Bell className="w-3.5 h-3.5 text-amber-600" />
                      <span>食事確認 ({item.pendingMealsCount}件)</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleOpenPatientDetail(patient.id)}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all shadow-xs"
                  >
                    <span>カルテを開く</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 運用ガイドライン・チェックリスト */}
      <div className="bg-slate-900 text-slate-300 p-4 rounded-2xl text-xs space-y-2">
        <div className="text-rose-400 font-bold flex items-center gap-1.5 text-xs">
          <ShieldCheck className="w-4 h-4 text-rose-400" />
          当院スタッフ運用チェックリスト
        </div>
        <div className="space-y-1.5 text-[11px] leading-relaxed text-slate-300">
          <div className="flex items-start gap-2">
            <span className="font-bold text-amber-400">1. 朝の確認:</span>
            <span>「食事確認待ち」がある患者のAI推定データを確認し、確定または修正を行ってください。</span>
          </div>
          <div className="flex items-start gap-2">
            <span className="font-bold text-indigo-400">2. 来院時の測定:</span>
            <span>「InBody測定要」の患者が来院した際は、施術前にInBody測定を実施してください。</span>
          </div>
          <div className="flex items-start gap-2">
            <span className="font-bold text-rose-400">3. 7日未記録対応:</span>
            <span>食事記録が7日以上停滞している患者には、来院時やお声がけで習慣化をサポートしてください。</span>
          </div>
        </div>
      </div>

      {/* 既存患者データ保全・JSONバックアップカード（完全読み取り専用） */}
      <div className="bg-white border border-emerald-200 p-4 rounded-2xl text-xs space-y-2.5 shadow-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <div className="font-bold text-slate-900 text-xs">
                患者データ安全バックアップ (JSON保存)
              </div>
              <div className="text-[10px] text-slate-500">
                LocalStorage保存データ保護 · 完全読み取り専用
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsBackupModalOpen(true)}
            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>JSON保存を開く</span>
          </button>
        </div>
        <p className="text-[11px] text-slate-500 leading-relaxed bg-slate-50 p-2.5 rounded-xl border border-slate-100">
          全登録患者カルテ（佐藤 美咲 様ほか）・食事記録・InBody測定・目標・身体測定データを、完全読み取り専用で抽出しJSONファイルとして保存できます。既存データは一切消去・変更されません。
        </p>
      </div>

      {/* バックアップモーダル */}
      <DataBackupModal
        isOpen={isBackupModalOpen}
        onClose={() => setIsBackupModalOpen(false)}
      />
    </div>
  );
};
