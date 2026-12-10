import { useState, useEffect, useCallback, useRef } from 'react';
import {
  UserRole,
  PatientTab,
  StaffTab,
  Patient,
  MealRecord,
  InBodyRecord,
  WeeklyGoal,
  BodyMeasurement,
  Consultation,
} from './src/types';
import { dataService } from './src/services/dataService';
import { Header } from './src/components/layout/Header';
import { BottomNav } from './src/components/layout/BottomNav';
import { PatientHome } from './src/components/patient/PatientHome';
import { PatientMeal } from './src/components/patient/PatientMeal';
import { PatientGoal } from './src/components/patient/PatientGoal';
import { PatientConsultation } from './src/components/patient/PatientConsultation';
import { PatientSettings } from './src/components/patient/PatientSettings';
import { StaffDashboard } from './src/components/staff/StaffDashboard';
import { StaffPatients } from './src/components/staff/StaffPatients';
import { StaffPatientDetail } from './src/components/staff/StaffPatientDetail';
import { StaffPendingReviews } from './src/components/staff/StaffPendingReviews';
import { StaffLogin } from './src/components/staff/StaffLogin';
import { StaffAdminModal } from './src/components/staff/StaffAdminModal';
import { authService, StaffUser } from './src/services/authService';
import { User } from 'lucide-react';

export default function App() {
  // ロール（スタッフ専用アプリのため 'staff' を初期値とし、認証完了後のみ操作可能）
  const [currentRole, setCurrentRole] = useState<UserRole>('staff');

  // スタッフ認証ステート
  const [staffUser, setStaffUser] = useState<StaffUser | null>(null);
  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showStaffAdminModal, setShowStaffAdminModal] = useState<boolean>(false);

  // 認証初期化完了Ref・現在のユーザーRef（二重実行・遅延レースコンディション防止）
  const authInitializedRef = useRef<boolean>(false);
  const currentStaffUserRef = useRef<StaffUser | null>(null);
  currentStaffUserRef.current = staffUser;

  // タブステート（メインメニューは「患者一覧」のみ）
  const [patientTab, setPatientTab] = useState<PatientTab>('home');
  const [staffTab, setStaffTab] = useState<StaffTab>('patients');

  // データステート
  const [patients, setPatients] = useState<Patient[]>([]);
  const [activePatient, setActivePatient] = useState<Patient | null>(null);
  const activePatientRef = useRef<Patient | null>(null);
  activePatientRef.current = activePatient;
  const selectionSequenceRef = useRef<number>(0);

  const [meals, setMeals] = useState<MealRecord[]>([]);
  const [inBodyRecords, setInBodyRecords] = useState<InBodyRecord[]>([]);
  const [weeklyGoals, setWeeklyGoals] = useState<WeeklyGoal[]>([]);
  const [bodyMeasurements, setBodyMeasurements] = useState<BodyMeasurement[]>([]);
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [pendingMeals, setPendingMeals] = useState<MealRecord[]>([]);
  const [unreadConsultations, setUnreadConsultations] = useState<Consultation[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isPatientRecordsLoading, setIsPatientRecordsLoading] = useState(false);

  // 全患者関連Stateの完全初期化（未認証時・ログアウト時用）
  const clearAllPatientStates = useCallback(() => {
    // 進行中のすべての非同期処理を即座に破棄（シーケンス加算）
    selectionSequenceRef.current += 1;
    setActivePatient(null);
    activePatientRef.current = null;
    setPatients([]);
    setMeals([]);
    setInBodyRecords([]);
    setWeeklyGoals([]);
    setBodyMeasurements([]);
    setConsultations([]);
    setPendingMeals([]);
    setUnreadConsultations([]);
    setIsLoading(false);
    setIsPatientRecordsLoading(false);
  }, []);

  // 全体データ読み込み（認証・権限確認済みスタッフのみ実行可能）
  const loadData = useCallback(async (forcedStaff?: StaffUser | null) => {
    const effectiveStaff = forcedStaff !== undefined ? forcedStaff : currentStaffUserRef.current;

    // 認証確認ができていない場合は患者データを一切取得せずクリア
    if (!effectiveStaff || !effectiveStaff.id) {
      clearAllPatientStates();
      return;
    }

    // 読み込みシーケンス番号を進め、古い非同期レスポンスの反映を防止
    selectionSequenceRef.current += 1;
    const currentSeq = selectionSequenceRef.current;
    setIsLoading(true);

    try {
      const patientList = await dataService.getPatients();

      // 取得中にログアウトまたはユーザー変更があった場合は破棄
      if (
        !currentStaffUserRef.current ||
        currentStaffUserRef.current.id !== effectiveStaff.id ||
        currentSeq !== selectionSequenceRef.current
      ) {
        console.warn('[loadData] 破棄: レスポンス到着前にセッション変更または再選択が行われました');
        return;
      }

      setPatients(patientList);

      if (patientList.length === 0) {
        setActivePatient(null);
        activePatientRef.current = null;
        setMeals([]);
        setInBodyRecords([]);
        setWeeklyGoals([]);
        setBodyMeasurements([]);
        setConsultations([]);
        setPendingMeals([]);
        setUnreadConsultations([]);
        return;
      }

      // 現在選択中の患者IDを維持。見つからなければ先頭患者を同期的に算出
      const currentSelectedId = activePatientRef.current?.id;
      const targetPatient =
        (currentSelectedId ? patientList.find((p) => p.id === currentSelectedId) : undefined) ||
        patientList[0];

      // 前患者と異なる場合は即座にレコードをクリア
      if (!activePatientRef.current || activePatientRef.current.id !== targetPatient.id) {
        setMeals([]);
        setInBodyRecords([]);
        setWeeklyGoals([]);
        setBodyMeasurements([]);
        setConsultations([]);
      }

      setActivePatient(targetPatient);
      activePatientRef.current = targetPatient;

      if (targetPatient) {
        selectionSequenceRef.current += 1;
        const recordSeq = selectionSequenceRef.current;
        setIsPatientRecordsLoading(true);

        const [
          mealList,
          inbodyList,
          wGoals,
          measurements,
          chatList,
          pending,
        ] = await Promise.all([
          dataService.getMealRecords(targetPatient.id),
          dataService.getInBodyRecords(targetPatient.id),
          dataService.getWeeklyGoals(targetPatient.id),
          dataService.getBodyMeasurements(targetPatient.id),
          dataService.getConsultations(targetPatient.id),
          dataService.getPendingReviews(),
        ]);

        if (
          currentStaffUserRef.current?.id === effectiveStaff.id &&
          recordSeq === selectionSequenceRef.current &&
          activePatientRef.current?.id === targetPatient.id
        ) {
          setMeals(mealList.filter((m) => m.patientId === targetPatient.id));
          setInBodyRecords(inbodyList.filter((r) => r.patientId === targetPatient.id));
          setWeeklyGoals(wGoals.filter((g) => g.patientId === targetPatient.id));
          setBodyMeasurements(measurements.filter((b) => b.patientId === targetPatient.id));
          setConsultations(chatList.filter((c) => c.patientId === targetPatient.id));
          setPendingMeals(pending.pendingMeals);
          setUnreadConsultations(pending.unreadConsultations || []);
        }
      }
    } catch (err) {
      console.error('Failed to load diet app data:', err);
    } finally {
      setIsLoading(false);
      setIsPatientRecordsLoading(false);
    }
  }, [clearAllPatientStates]);

  // スタッフ認証の初期化および監視（二重実行防止・認証先行フロー）
  useEffect(() => {
    let isMounted = true;

    const initAuthAndData = async () => {
      try {
        const user = await authService.getCurrentStaffUser();
        if (!isMounted) return;

        setStaffUser(user);
        currentStaffUserRef.current = user;

        if (user) {
          // 有効なスタッフ権限（admin, staff, view_only）が確認できた場合のみ読み込み
          await loadData(user);
        } else {
          // 未認証または権限なしの場合は患者データをクリア
          clearAllPatientStates();
        }
      } catch (err: any) {
        console.error('[initAuth] スタッフ認証確認エラー:', err);
        if (isMounted) setAuthError(err?.message || '認証情報の確認中にエラーが発生しました。');
      } finally {
        if (isMounted) {
          setIsAuthChecking(false);
          authInitializedRef.current = true;
        }
      }
    };

    // タイムアウト保護（ネットワーク遅延時でも最大3秒で認証確認中画面を解除）
    const safetyTimeout = setTimeout(() => {
      if (isMounted && !authInitializedRef.current) {
        console.warn('[initAuth] 認証初期化タイムアウト（安全フォールバック発動）');
        setIsAuthChecking(false);
        authInitializedRef.current = true;
      }
    }, 3000);

    initAuthAndData();

    // 認証状態の変更リスナー
    const unsubscribe = authService.onAuthStateChange(async (user) => {
      if (!isMounted) return;

      // 初期化実行中のイベントによる二重実行を防止
      if (!authInitializedRef.current) {
        return;
      }

      const prevUser = currentStaffUserRef.current;
      setStaffUser(user);
      currentStaffUserRef.current = user;

      if (user) {
        // ユーザーまたはロールが切り替わった場合のみ再読み込み
        if (!prevUser || prevUser.id !== user.id || prevUser.role !== user.role) {
          await loadData(user);
        }
      } else {
        // ログアウト時は即座に患者データを破棄
        clearAllPatientStates();
      }
    });

    return () => {
      isMounted = false;
      clearTimeout(safetyTimeout);
      unsubscribe();
    };
  }, [loadData, clearAllPatientStates]);

  // スタッフログアウト（セッション終了・State完全消去・進行中非同期処理の確実な遮断）
  const handleStaffSignOut = async () => {
    setShowStaffAdminModal(false);
    await authService.signOut();
    currentStaffUserRef.current = null;
    setStaffUser(null);
    setCurrentRole('staff');
    clearAllPatientStates();
  };

  // 患者個別削除ハンドラー（patient-001保護・関連データのみ安全削除）
  const handleDeletePatient = async (patientId: string) => {
    await dataService.deletePatient(patientId);
    setStaffTab('patients');
    await loadData();
  };

  // 患者選択ハンドラー（選択患者の各種レコードも即時非同期読み込み・データ取り違え完全防止）
  const handleSelectPatient = async (patientId: string) => {
    const found = patients.find((p) => p.id === patientId);
    if (!found) return;

    // 1. 同期的に選択シーケンス番号を進め、過去の遅延レスポンスによる上書き（レースコンディション）を防止
    selectionSequenceRef.current += 1;
    const currentSeq = selectionSequenceRef.current;

    // 2. 前患者のレコードStateを即座にリセット（前患者データの画面残留・取り違えを完全防止）
    setMeals([]);
    setInBodyRecords([]);
    setWeeklyGoals([]);
    setBodyMeasurements([]);
    setConsultations([]);
    setIsPatientRecordsLoading(true);

    // 3. activePatient を更新
    setActivePatient(found);
    activePatientRef.current = found;

    try {
      const [mealList, inbodyList, wGoals, measurements, chatList] = await Promise.all([
        dataService.getMealRecords(found.id),
        dataService.getInBodyRecords(found.id),
        dataService.getWeeklyGoals(found.id),
        dataService.getBodyMeasurements(found.id),
        dataService.getConsultations(found.id),
      ]);

      // 4. レースコンディション検証: リクエスト完了時に別の患者が選択されていないか厳密検証
      if (currentSeq !== selectionSequenceRef.current || activePatientRef.current?.id !== found.id) {
        console.warn(`[handleSelectPatient] 破棄: 患者 ${found.id} のレスポンス受信前に別の患者選択が行われました`);
        return;
      }

      // 5. 防御的フィルタリング（万一データに別患者IDが含まれていた場合の防波堤）
      setMeals(mealList.filter((m) => m.patientId === found.id));
      setInBodyRecords(inbodyList.filter((r) => r.patientId === found.id));
      setWeeklyGoals(wGoals.filter((g) => g.patientId === found.id));
      setBodyMeasurements(measurements.filter((b) => b.patientId === found.id));
      setConsultations(chatList.filter((c) => c.patientId === found.id));
    } catch (err) {
      console.error('Failed to load patient records on select:', err);
      // エラー発生時も前患者データ残留を許さず、安全な空状態を維持
      if (currentSeq === selectionSequenceRef.current) {
        setMeals([]);
        setInBodyRecords([]);
        setWeeklyGoals([]);
        setBodyMeasurements([]);
        setConsultations([]);
      }
    } finally {
      if (currentSeq === selectionSequenceRef.current) {
        setIsPatientRecordsLoading(false);
      }
    }
  };

  // 食事リスト更新
  const handleMealsUpdated = async () => {
    const currentId = activePatientRef.current?.id;
    if (!currentId) return;
    try {
      const [mealList, pending] = await Promise.all([
        dataService.getMealRecords(currentId),
        dataService.getPendingReviews(),
      ]);
      if (activePatientRef.current?.id === currentId) {
        setMeals(mealList.filter((m) => m.patientId === currentId));
        setPendingMeals(pending.pendingMeals);
        setUnreadConsultations(pending.unreadConsultations || []);
      }
    } catch (err) {
      console.error('Failed to update meals:', err);
    }
  };

  // InBodyリスト更新
  const handleInBodyRecordsUpdated = async () => {
    const currentId = activePatientRef.current?.id;
    if (!currentId) return;
    try {
      const [inbodyList, freshPatient] = await Promise.all([
        dataService.getInBodyRecords(currentId),
        dataService.getPatientById(currentId),
      ]);
      if (activePatientRef.current?.id === currentId) {
        setInBodyRecords(inbodyList.filter((r) => r.patientId === currentId));
        if (freshPatient) {
          setActivePatient(freshPatient);
          activePatientRef.current = freshPatient;
        }
      }
    } catch (err) {
      console.error('Failed to update InBody records:', err);
    }
  };

  // スタッフによるInBody新規追加
  const handleAddInBodyRecord = async (
    record: Omit<InBodyRecord, 'id' | 'editHistory'>
  ) => {
    await dataService.addInBodyRecord(record);
    await handleInBodyRecordsUpdated();
  };

  // スタッフによるInBody修正更新
  const handleUpdateInBodyRecord = async (
    id: string,
    updatedFields: Partial<InBodyRecord>,
    reason: string
  ) => {
    await dataService.updateInBodyRecord(id, updatedFields, '院長 桜井', reason);
    await handleInBodyRecordsUpdated();
  };

  // スタッフによるInBody削除
  const handleDeleteInBodyRecord = async (id: string) => {
    await dataService.deleteInBodyRecord(id);
    await handleInBodyRecordsUpdated();
  };

  // チャット更新
  const handleConsultationsUpdated = async () => {
    const currentId = activePatientRef.current?.id;
    if (!currentId) return;
    try {
      const [chatList, pending] = await Promise.all([
        dataService.getConsultations(currentId),
        dataService.getPendingReviews(),
      ]);
      if (activePatientRef.current?.id === currentId) {
        setConsultations(chatList.filter((c) => c.patientId === currentId));
        setUnreadConsultations(pending.unreadConsultations || []);
      }
    } catch (err) {
      console.error('Failed to update consultations:', err);
    }
  };

  // スタッフによる食事確定
  const handleConfirmMeal = async (mealId: string) => {
    await dataService.confirmMealRecord(mealId, '院長 桜井');
    await handleMealsUpdated();
  };

  // スタッフによる食事修正確定
  const handleCorrectMeal = async (
    mealId: string,
    correctedData: Partial<MealRecord>,
    reason: string
  ) => {
    await dataService.correctMealRecord(mealId, correctedData, reason, '院長 桜井');
    await handleMealsUpdated();
  };

  // スタッフによる食事記録削除
  const handleDeleteMeal = async (mealId: string) => {
    await dataService.deleteMealRecord(mealId);
    await handleMealsUpdated();
  };

  // 1. 認証確認中（患者情報は一切取得・表示せず安全な認証確認中シェルを表示）
  if (isAuthChecking) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="w-9 h-9 border-3 border-rose-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-bold text-slate-700">
            サクラ整骨院 4ヶ月ダイエット指導アプリ
          </p>
          <p className="text-[11px] text-slate-500">
            スタッフ認証状態を確認中...
          </p>
        </div>
      </div>
    );
  }

  // 2. 未ログイン・権限未確認・認証エラー時
  // 患者情報は一切読み込まず、未ログイン用スタッフ認証画面を表示（情報露出ゼロ保証）
  if (!staffUser) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col text-slate-900 font-sans selection:bg-rose-200">
        <div className="max-w-md w-full mx-auto min-h-screen bg-slate-50 flex flex-col relative shadow-md">
          {/* 未ログイン用ヘッダー（患者情報・患者切り替えボタンなし） */}
          <header className="bg-white border-b border-slate-200 sticky top-0 z-40 shadow-2xs">
            <div className="px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-500 to-rose-600 flex items-center justify-center text-white shadow-xs">
                  <User className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-[11px] font-bold text-rose-600 leading-tight">
                    サクラ整骨院
                  </div>
                  <div className="text-xs font-semibold text-slate-800 leading-tight">
                    4ヶ月ダイエット指導（スタッフ専用）
                  </div>
                </div>
              </div>
            </div>
          </header>

          <main className="flex-1 px-4 pt-4">
            {authError && (
              <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2">
                <span>{authError}</span>
              </div>
            )}
            <StaffLogin
              onLoginSuccess={async (user) => {
                setAuthError(null);
                setStaffUser(user);
                currentStaffUserRef.current = user;
                await loadData(user);
              }}
              onCancel={() => {
                // スタッフ専用のため未ログイン時はログイン画面にとどまる
                setAuthError(null);
              }}
            />
          </main>
        </div>
      </div>
    );
  }

  // 3. 認証済みスタッフのデータ読み込み中
  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-3 border-rose-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-semibold text-slate-700">
            サクラ整骨院 4ヶ月ダイエット指導アプリを起動中...
          </p>
          <p className="text-[11px] text-slate-400">
            患者カルテおよび記録データを準備しています
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => setIsLoading(false)}
              className="text-[11px] text-slate-500 hover:text-slate-800 underline px-3 py-1 rounded-lg bg-white border border-slate-200 shadow-2xs cursor-pointer"
            >
              読み込みを完了して画面を表示
            </button>
          </div>
        </div>
      </div>
    );
  }

  // データ取り違え防止の多重防御（アクティブ患者IDと一致するデータのみを厳密抽出）
  const currentPatientMeals = activePatient
    ? meals.filter((m) => m.patientId === activePatient.id)
    : [];
  const currentPatientInBody = activePatient
    ? inBodyRecords.filter((r) => r.patientId === activePatient.id)
    : [];
  const currentPatientWeeklyGoals = activePatient
    ? weeklyGoals.filter((g) => g.patientId === activePatient.id)
    : [];
  const currentPatientMeasurements = activePatient
    ? bodyMeasurements.filter((b) => b.patientId === activePatient.id)
    : [];
  const currentPatientConsultations = activePatient
    ? consultations.filter((c) => c.patientId === activePatient.id)
    : [];
  const latestMeasurement =
    currentPatientMeasurements[currentPatientMeasurements.length - 1];

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col text-slate-900 font-sans selection:bg-rose-200">
      {/* モバイル中央シェル */}
      <div className="max-w-md w-full mx-auto min-h-screen bg-slate-50 flex flex-col relative shadow-md">
        {/* ヘッダー（スタッフ専用・ロール切替非表示） */}
        <Header
          currentRole="staff"
          onRoleChange={() => {
            setCurrentRole('staff');
          }}
          patientName={activePatient ? `${activePatient.name} 様` : 'カルテ未選択'}
          pendingCount={pendingMeals.length + unreadConsultations.length}
          staffUser={staffUser}
          onSignOut={handleStaffSignOut}
          onOpenStaffAdmin={
            staffUser.role === 'admin' ? () => setShowStaffAdminModal(true) : undefined
          }
        />

        {/* メインコンテンツ領域（スタッフ専用画面のみ表示。患者画面・ダッシュボード・確認待ちは非表示で既存コード・データは保持） */}
        <main className="flex-1 px-4 pt-4">
          {staffTab === 'patient_detail' ? (
            activePatient ? (
              isPatientRecordsLoading ? (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-3 mt-6 shadow-xs animate-pulse">
                  <div className="w-8 h-8 border-3 border-rose-500 border-t-transparent rounded-full animate-spin mx-auto" />
                  <h3 className="text-sm font-bold text-slate-800">
                    {activePatient.name} 様のカルテデータを照合・読み込み中...
                  </h3>
                  <p className="text-xs text-slate-400">
                    食事・InBody・目標データの取り違え防止チェックを実施しています
                  </p>
                </div>
              ) : (
                <StaffPatientDetail
                  patient={activePatient}
                  inBodyRecords={currentPatientInBody}
                  meals={currentPatientMeals}
                  weeklyGoals={currentPatientWeeklyGoals}
                  onConfirmMeal={handleConfirmMeal}
                  onCorrectMeal={handleCorrectMeal}
                  onDeleteMeal={handleDeleteMeal}
                  onAddInBodyRecord={handleAddInBodyRecord}
                  onUpdateInBodyRecord={handleUpdateInBodyRecord}
                  onDeleteInBodyRecord={handleDeleteInBodyRecord}
                  onDeletePatient={handleDeletePatient}
                  onBackToPatients={() => setStaffTab('patients')}
                  onPatientUpdated={async (updatedPatient) => {
                    setActivePatient(updatedPatient);
                    activePatientRef.current = updatedPatient;
                    await loadData();
                  }}
                  onMealsUpdated={handleMealsUpdated}
                  consultations={currentPatientConsultations}
                  onConsultationsUpdated={handleConsultationsUpdated}
                />
              )
            ) : (
              <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center space-y-3 mt-6 shadow-xs">
                <div className="w-12 h-12 bg-slate-100 text-slate-500 rounded-full flex items-center justify-center mx-auto font-bold text-lg">
                  <User className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold text-slate-800">
                  患者カルテが選択されていません
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  カルテ詳細を表示するには、患者一覧から患者を選択してください。
                </p>
                <button
                  type="button"
                  onClick={() => setStaffTab('patients')}
                  className="mt-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
                >
                  患者一覧を開く
                </button>
              </div>
            )
          ) : (
            <StaffPatients
              patients={patients}
              pendingMeals={pendingMeals}
              onSelectPatient={handleSelectPatient}
              onNavigateStaffTab={(tab) => setStaffTab(tab)}
              onRefreshPatients={loadData}
              onDeletePatient={handleDeletePatient}
            />
          )}
        </main>

        {/* ボトムナビゲーション */}
        <BottomNav
          currentRole={currentRole}
          isStaffAuthenticated={Boolean(staffUser)}
          patientTab={patientTab}
          onPatientTabChange={(tab) => setPatientTab(tab)}
          staffTab={staffTab}
          onStaffTabChange={(tab) => setStaffTab(tab)}
          pendingCount={pendingMeals.length}
        />

        {showStaffAdminModal && staffUser.role === 'admin' && (
          <StaffAdminModal
            currentUser={staffUser}
            onClose={() => setShowStaffAdminModal(false)}
          />
        )}
      </div>
    </div>
  );
}
