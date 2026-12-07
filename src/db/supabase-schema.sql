-- ==============================================================================
-- サクラ整骨院 4ヶ月ダイエット指導アプリ Supabase PostgreSQL スキーマ定義
-- (本番運用基準 RLS 監査・セキュリティ強化版)
-- ==============================================================================

-- 拡張機能有効化
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ------------------------------------------------------------------------------
-- 1. スタッフユーザー (staff_users)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staff_users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  auth_user_id UUID UNIQUE, -- auth.users(id) と1対1紐付け
  name TEXT NOT NULL,
  email TEXT UNIQUE,
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff', 'view_only')),
  title TEXT, -- 例: 院長・柔道整復師, 管理栄養士
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_users_auth_user ON staff_users(auth_user_id);

-- ------------------------------------------------------------------------------
-- 2. 患者基本情報 (patients)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS patients (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  auth_user_id UUID UNIQUE, -- 患者自身の auth.users(id)
  patient_code TEXT UNIQUE, -- カルテID (例: P-2026-001)
  name TEXT NOT NULL,
  name_kana TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('male', 'female', 'other')),
  birth_date DATE NOT NULL,
  program_start_date DATE NOT NULL,
  program_end_date DATE NOT NULL,
  current_week INT NOT NULL DEFAULT 1 CHECK (current_week BETWEEN 1 AND 16),
  assigned_staff_id UUID REFERENCES staff_users(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'graduated', 'paused')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_patients_auth_user ON patients(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_patients_assigned_staff ON patients(assigned_staff_id);

-- ------------------------------------------------------------------------------
-- 3. 患者プロフィール・問診補足 (patient_profiles)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS patient_profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  height NUMERIC(5, 1) NOT NULL, -- cm
  initial_weight NUMERIC(5, 2) NOT NULL, -- kg
  target_weight NUMERIC(5, 2) NOT NULL, -- kg
  target_body_fat NUMERIC(4, 1) NOT NULL, -- %
  occupation TEXT,
  activity_level TEXT NOT NULL DEFAULT 'light' CHECK (activity_level IN ('sedentary', 'light', 'moderate', 'high')),
  allergies TEXT[] DEFAULT '{}',
  medical_history TEXT[] DEFAULT '{}',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_patient_profile UNIQUE (patient_id)
);

-- ------------------------------------------------------------------------------
-- 4. 患者設定・嗜好・通知設定 (patient_preferences)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS patient_preferences (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  preferred_meal_style TEXT,
  notification_enabled BOOLEAN NOT NULL DEFAULT true,
  water_target_ml INT NOT NULL DEFAULT 1500,
  sleep_target_hours NUMERIC(3, 1) NOT NULL DEFAULT 7.0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_patient_preferences UNIQUE (patient_id)
);

-- ------------------------------------------------------------------------------
-- 5. InBody測定データ (inbody_records)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inbody_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  measured_at TIMESTAMPTZ NOT NULL,
  record_type TEXT NOT NULL DEFAULT 'measured' CHECK (record_type IN ('measured', 'estimated', 'corrected')),
  measurement_condition TEXT,
  weight NUMERIC(5, 2), -- kg (欠損値・データ不足許容)
  skeletal_muscle_mass NUMERIC(5, 2), -- kg
  body_fat_mass NUMERIC(5, 2), -- kg
  body_fat_percentage NUMERIC(4, 1), -- %
  bmr INT, -- kcal
  total_body_water NUMERIC(5, 2), -- kg / L
  visceral_fat_level INT,
  inbody_score INT,
  staff_comment TEXT,
  edit_history JSONB NOT NULL DEFAULT '[]'::jsonb, -- 変更前後の履歴
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inbody_patient_date ON inbody_records(patient_id, measured_at);

-- ------------------------------------------------------------------------------
-- 6. 食事記録 (meal_records)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS meal_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  meal_date DATE NOT NULL,
  meal_time TEXT,
  meal_type TEXT NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')),
  meal_name TEXT NOT NULL,
  calories INT NOT NULL,
  protein NUMERIC(5, 1) NOT NULL,
  fat NUMERIC(5, 1) NOT NULL,
  carbs NUMERIC(5, 1) NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'ai_proposed' CHECK (status IN ('ai_proposed', 'staff_confirmed', 'staff_corrected')),
  ai_analysis_id UUID,
  staff_correction JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_meal_patient_date ON meal_records(patient_id, meal_date);
CREATE INDEX IF NOT EXISTS idx_meal_status ON meal_records(status);

-- ------------------------------------------------------------------------------
-- 7. 4ヶ月目標設定 (goals)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS goals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  initial_weight NUMERIC(5, 2) NOT NULL,
  initial_body_fat NUMERIC(4, 1) NOT NULL,
  target_weight NUMERIC(5, 2) NOT NULL,
  target_body_fat NUMERIC(4, 1) NOT NULL,
  target_daily_calories INT NOT NULL,
  target_protein NUMERIC(5, 1) NOT NULL,
  target_fat NUMERIC(5, 1) NOT NULL,
  target_carbs NUMERIC(5, 1) NOT NULL,
  main_motivation TEXT NOT NULL,
  confirmed_by_staff_id UUID REFERENCES staff_users(id),
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_patient_goal UNIQUE (patient_id)
);

-- ------------------------------------------------------------------------------
-- 8. 週間目標 (weekly_goals)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS weekly_goals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  week_number INT NOT NULL CHECK (week_number BETWEEN 1 AND 16),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  action_goals TEXT[] NOT NULL DEFAULT '{}',
  target_weight_for_week NUMERIC(5, 2) NOT NULL,
  staff_comment TEXT,
  achieved BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_weekly_goals_patient_week ON weekly_goals(patient_id, week_number);

-- ------------------------------------------------------------------------------
-- 9. 相談・チャット (consultations)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS consultations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  sender TEXT NOT NULL CHECK (sender IN ('patient', 'staff')),
  sender_id UUID,
  sender_name TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'meal' CHECK (category IN ('meal', 'condition', 'schedule', 'other')),
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_consultations_patient ON consultations(patient_id, created_at);

-- ------------------------------------------------------------------------------
-- 10. AI分析・提案記録 (ai_analyses)
-- ※患者正式データと物理分離
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_analyses (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  analysis_type TEXT NOT NULL CHECK (analysis_type IN ('meal', 'weekly_summary', 'trend')),
  raw_input TEXT NOT NULL,
  proposed_data JSONB NOT NULL,
  ai_recommendation TEXT,
  status TEXT NOT NULL DEFAULT 'pending_staff_review' CHECK (status IN ('pending_staff_review', 'approved', 'rejected', 'modified')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_analyses_status ON ai_analyses(status);

-- ------------------------------------------------------------------------------
-- 11. スタッフによる確認・確定・修正 (staff_corrections)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staff_corrections (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ai_analysis_id UUID REFERENCES ai_analyses(id) ON DELETE SET NULL,
  target_table TEXT NOT NULL, -- 'meal_records', 'inbody_records' 等
  target_record_id TEXT NOT NULL,
  staff_id UUID REFERENCES staff_users(id),
  staff_name TEXT NOT NULL,
  original_value JSONB,
  corrected_value JSONB,
  correction_reason TEXT NOT NULL,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------------------
-- 12. 監査ログ (audit_logs)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  target_table TEXT NOT NULL,
  target_record_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  changed_by_user_id UUID,
  changed_by_name TEXT NOT NULL,
  previous_data JSONB,
  new_data JSONB,
  change_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON audit_logs(target_table, target_record_id);

-- ------------------------------------------------------------------------------
-- 13. アクセスログ (access_logs)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS access_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  patient_id UUID REFERENCES patients(id) ON DELETE SET NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ==============================================================================
-- Row Level Security (RLS) ポリシー定義（本番強化版）
-- ==============================================================================

-- 0. 今回対象となる13テーブルに限定した既存ポリシーのクリーンアップ
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN (
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'staff_users',
        'patients',
        'patient_profiles',
        'patient_preferences',
        'inbody_records',
        'meal_records',
        'goals',
        'weekly_goals',
        'consultations',
        'ai_analyses',
        'staff_corrections',
        'audit_logs',
        'access_logs'
      )
  ) LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', pol.policyname, pol.tablename);
  END LOOP;
END $$;

-- 1. 全13テーブルでRLS強制有効化
ALTER TABLE staff_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE inbody_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE weekly_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_logs ENABLE ROW LEVEL SECURITY;

-- 2. 認証ヘルパー関数（SECURITY DEFINER & search_path空化による完全保護）
CREATE OR REPLACE FUNCTION auth_is_staff()
RETURNS BOOLEAN AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.staff_users
    WHERE auth_user_id = auth.uid()
      AND role IN ('admin', 'staff', 'view_only')
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

CREATE OR REPLACE FUNCTION auth_is_staff_editor()
RETURNS BOOLEAN AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.staff_users
    WHERE auth_user_id = auth.uid()
      AND role IN ('admin', 'staff')
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

CREATE OR REPLACE FUNCTION auth_is_admin()
RETURNS BOOLEAN AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.staff_users
    WHERE auth_user_id = auth.uid()
      AND role = 'admin'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

-- ------------------------------------------------------------------------------
-- 3. スタッフユーザー (staff_users) ポリシー
-- ------------------------------------------------------------------------------
-- 閲覧: 認証済みスタッフ、または自身のプロファイルのみ
CREATE POLICY "Staff users viewable by staff or self" ON staff_users
  FOR SELECT TO authenticated
  USING (auth_is_staff() OR auth_user_id = auth.uid());

-- 登録・更新・削除: admin（管理者）のみ可能
CREATE POLICY "Admins manage staff users" ON staff_users
  FOR ALL TO authenticated
  USING (auth_is_admin())
  WITH CHECK (auth_is_admin());

-- ------------------------------------------------------------------------------
-- 4. 患者基本情報 (patients) ポリシー
-- ------------------------------------------------------------------------------
-- 閲覧: 自身に紐付く患者、または認証済みスタッフ（view_only含む）
CREATE POLICY "Patients view own record" ON patients
  FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid() OR auth_is_staff());

-- 変更・管理: 指導スタッフ（admin / staff）のみ可能 (view_onlyは不可)
CREATE POLICY "Staff editors manage patients" ON patients
  FOR ALL TO authenticated
  USING (auth_is_staff_editor())
  WITH CHECK (auth_is_staff_editor());

-- ------------------------------------------------------------------------------
-- 5. 患者プロフィール (patient_profiles) ポリシー
-- ------------------------------------------------------------------------------
CREATE POLICY "Patients view own profile data" ON patient_profiles
  FOR SELECT TO authenticated
  USING (
    patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid())
    OR auth_is_staff()
  );

CREATE POLICY "Staff editors manage patient profiles" ON patient_profiles
  FOR ALL TO authenticated
  USING (auth_is_staff_editor())
  WITH CHECK (auth_is_staff_editor());

-- ------------------------------------------------------------------------------
-- 6. 患者設定・嗜好 (patient_preferences) ポリシー
-- ------------------------------------------------------------------------------
-- 閲覧: 自身またはスタッフ
CREATE POLICY "Preferences readable by patient or staff" ON patient_preferences
  FOR SELECT TO authenticated
  USING (
    patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid())
    OR auth_is_staff()
  );

-- 自身の嗜好設定は患者自身が更新可能
CREATE POLICY "Patients update own preferences" ON patient_preferences
  FOR UPDATE TO authenticated
  USING (patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid()))
  WITH CHECK (patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid()));

-- 指導スタッフによる管理 (view_onlyは不可)
CREATE POLICY "Staff editors manage patient preferences" ON patient_preferences
  FOR ALL TO authenticated
  USING (auth_is_staff_editor())
  WITH CHECK (auth_is_staff_editor());

-- ------------------------------------------------------------------------------
-- 7. InBody測定データ (inbody_records) ポリシー
-- ------------------------------------------------------------------------------
-- 閲覧: 自身またはスタッフ (view_only含む)
CREATE POLICY "InBody viewable by patient or staff" ON inbody_records
  FOR SELECT TO authenticated
  USING (
    patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid())
    OR auth_is_staff()
  );

-- 登録・修正・削除: 指導スタッフ（admin / staff）のみ可能 (view_onlyは不可)
CREATE POLICY "Staff editors manage InBody records" ON inbody_records
  FOR ALL TO authenticated
  USING (auth_is_staff_editor())
  WITH CHECK (auth_is_staff_editor());

-- ------------------------------------------------------------------------------
-- 8. 食事記録 (meal_records) ポリシー
-- ------------------------------------------------------------------------------
-- 閲覧: 自身またはスタッフ (view_only含む)
CREATE POLICY "Meals viewable by patient or staff" ON meal_records
  FOR SELECT TO authenticated
  USING (
    patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid())
    OR auth_is_staff()
  );

-- 患者本人の食事登録・編集
CREATE POLICY "Patients insert own meals" ON meal_records
  FOR INSERT TO authenticated
  WITH CHECK (patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid()));

CREATE POLICY "Patients update own meals" ON meal_records
  FOR UPDATE TO authenticated
  USING (patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid()))
  WITH CHECK (patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid()));

CREATE POLICY "Patients delete own meals" ON meal_records
  FOR DELETE TO authenticated
  USING (patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid()));

-- 指導スタッフ（admin / staff）による食事確認・修正・管理 (view_onlyは不可)
CREATE POLICY "Staff editors manage meal records" ON meal_records
  FOR ALL TO authenticated
  USING (auth_is_staff_editor())
  WITH CHECK (auth_is_staff_editor());

-- ------------------------------------------------------------------------------
-- 9. 4ヶ月目標・週間目標 (goals / weekly_goals) ポリシー
-- ------------------------------------------------------------------------------
CREATE POLICY "Goals viewable by patient or staff" ON goals
  FOR SELECT TO authenticated
  USING (
    patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid())
    OR auth_is_staff()
  );

CREATE POLICY "Staff editors manage goals" ON goals
  FOR ALL TO authenticated
  USING (auth_is_staff_editor())
  WITH CHECK (auth_is_staff_editor());

CREATE POLICY "Weekly goals viewable by patient or staff" ON weekly_goals
  FOR SELECT TO authenticated
  USING (
    patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid())
    OR auth_is_staff()
  );

CREATE POLICY "Staff editors manage weekly goals" ON weekly_goals
  FOR ALL TO authenticated
  USING (auth_is_staff_editor())
  WITH CHECK (auth_is_staff_editor());

-- ------------------------------------------------------------------------------
-- 10. 相談チャット (consultations) ポリシー
-- ------------------------------------------------------------------------------
CREATE POLICY "Consultations viewable by patient or staff" ON consultations
  FOR SELECT TO authenticated
  USING (
    patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid())
    OR auth_is_staff()
  );

CREATE POLICY "Patients send own consultation" ON consultations
  FOR INSERT TO authenticated
  WITH CHECK (
    patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid())
    AND sender = 'patient'
  );

CREATE POLICY "Staff editors send consultation replies" ON consultations
  FOR INSERT TO authenticated
  WITH CHECK (auth_is_staff_editor() AND sender = 'staff');

CREATE POLICY "Staff editors update consultation read status" ON consultations
  FOR UPDATE TO authenticated
  USING (auth_is_staff_editor())
  WITH CHECK (auth_is_staff_editor());

-- ------------------------------------------------------------------------------
-- 11. AI分析・修正ログ (ai_analyses / staff_corrections) ポリシー
-- ------------------------------------------------------------------------------
CREATE POLICY "AI analyses viewable by patient or staff" ON ai_analyses
  FOR SELECT TO authenticated
  USING (
    patient_id IN (SELECT id FROM patients WHERE auth_user_id = auth.uid())
    OR auth_is_staff()
  );

CREATE POLICY "Staff editors manage AI analyses" ON ai_analyses
  FOR ALL TO authenticated
  USING (auth_is_staff_editor())
  WITH CHECK (auth_is_staff_editor());

CREATE POLICY "Staff corrections viewable by staff" ON staff_corrections
  FOR SELECT TO authenticated
  USING (auth_is_staff());

CREATE POLICY "Staff editors record staff corrections" ON staff_corrections
  FOR INSERT TO authenticated
  WITH CHECK (auth_is_staff_editor());

-- ------------------------------------------------------------------------------
-- 12. 監査ログ (audit_logs) ポリシー
-- ※改ざん防止のため、UPDATE / DELETE は全面禁止（ポリシー非設定）
-- ------------------------------------------------------------------------------
CREATE POLICY "Staff view audit logs" ON audit_logs
  FOR SELECT TO authenticated
  USING (auth_is_staff());

CREATE POLICY "Staff editors record audit logs" ON audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (auth_is_staff_editor());

-- ------------------------------------------------------------------------------
-- 13. アクセスログ (access_logs) ポリシー
-- ※閲覧は管理者（admin）のみ。UPDATE / DELETE は全面禁止
-- ------------------------------------------------------------------------------
CREATE POLICY "Admin view access logs" ON access_logs
  FOR SELECT TO authenticated
  USING (auth_is_admin());

CREATE POLICY "Staff editors record access logs" ON access_logs
  FOR INSERT TO authenticated
  WITH CHECK (auth_is_staff_editor());
