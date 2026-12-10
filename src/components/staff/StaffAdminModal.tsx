import React, { useState, useEffect, useCallback } from 'react';
import { X, UserPlus, Shield, Users, AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import { authService, StaffUser, StaffUserRecord } from '../../services/authService';
import { isSupabaseConfigured } from '../../lib/supabase';

interface StaffAdminModalProps {
  currentUser: StaffUser;
  onClose: () => void;
}

const ROLE_LABELS: Record<'admin' | 'staff' | 'view_only', string> = {
  admin: '管理者 (admin)',
  staff: '指導スタッフ (staff)',
  view_only: '閲覧専用 (view_only)',
};

export const StaffAdminModal: React.FC<StaffAdminModalProps> = ({ currentUser, onClose }) => {
  const isConfigured = isSupabaseConfigured();
  const [staffList, setStaffList] = useState<StaffUserRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // 新規承認登録フォーム
  const [authUserId, setAuthUserId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [title, setTitle] = useState('');
  const [role, setRole] = useState<'admin' | 'staff' | 'view_only'>('staff');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadStaffUsers = useCallback(async () => {
    if (!isConfigured) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const list = await authService.listStaffUsers();
      setStaffList(list);
    } catch (err: any) {
      setErrorMsg(err?.message || 'スタッフ一覧の取得に失敗しました。');
    } finally {
      setIsLoading(false);
    }
  }, [isConfigured]);

  useEffect(() => {
    loadStaffUsers();
  }, [loadStaffUsers]);

  const handleApproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsSubmitting(true);

    try {
      await authService.approveStaffUser({
        authUserId,
        name,
        email,
        role,
        title,
      });
      setSuccessMsg(`${name.trim()} 様を ${ROLE_LABELS[role]} として承認登録しました。`);
      setAuthUserId('');
      setName('');
      setEmail('');
      setTitle('');
      setRole('staff');
      await loadStaffUsers();
    } catch (err: any) {
      setErrorMsg(err?.message || 'スタッフ承認登録に失敗しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRoleChange = async (
    record: StaffUserRecord,
    nextRole: 'admin' | 'staff' | 'view_only'
  ) => {
    if (record.role === nextRole) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await authService.updateStaffUserRole(record.id, nextRole);
      setSuccessMsg(`${record.name} 様の権限を ${ROLE_LABELS[nextRole]} に変更しました。`);
      await loadStaffUsers();
    } catch (err: any) {
      setErrorMsg(err?.message || '権限の更新に失敗しました。');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full max-w-md rounded-t-2xl sm:rounded-2xl shadow-xl border border-slate-200 max-h-[90vh] flex flex-col overflow-hidden">
        {/* ヘッダー */}
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">スタッフ承認・権限管理</h2>
              <p className="text-[11px] text-slate-500">管理者 (admin) 専用メニュー</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200/60 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* コンテンツ */}
        <div className="p-4 overflow-y-auto space-y-5">
          {!isConfigured && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
              スタッフ承認・一覧管理は Supabase 連携時に利用できます。
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-800">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2 text-xs text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{successMsg}</span>
            </div>
          )}

          {/* 新規スタッフ承認フォーム */}
          <form onSubmit={handleApproveSubmit} className="space-y-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <UserPlus className="w-4 h-4 text-rose-600" />
              初回登録スタッフの承認登録
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              スタッフのスマホ承認待ち画面に表示される「登録ユーザーID（UUID）」と氏名・メールアドレスを入力して承認してください。
            </p>

            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-700">
                登録ユーザーID（auth_user_id / UUID） *
              </label>
              <input
                type="text"
                required
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                value={authUserId}
                onChange={(e) => setAuthUserId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:border-rose-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-700">氏名 *</label>
                <input
                  type="text"
                  required
                  placeholder="山田 花子"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:border-rose-500 focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-700">権限 *</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as 'admin' | 'staff' | 'view_only')}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:border-rose-500 focus:outline-none"
                >
                  <option value="staff">指導スタッフ (staff)</option>
                  <option value="view_only">閲覧専用 (view_only)</option>
                  <option value="admin">管理者 (admin)</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-700">メールアドレス *</label>
              <input
                type="email"
                required
                placeholder="staff@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:border-rose-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-700">役職・担当（任意）</label>
              <input
                type="text"
                placeholder="管理栄養士 等"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:border-rose-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting || !isConfigured}
              className="w-full py-2 px-3 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold cursor-pointer"
            >
              {isSubmitting ? '登録中...' : 'スタッフを承認して登録'}
            </button>
          </form>

          {/* 登録済みスタッフ一覧 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Users className="w-4 h-4 text-slate-600" />
                承認済みスタッフ一覧 ({staffList.length}名)
              </div>
              <button
                type="button"
                onClick={loadStaffUsers}
                disabled={isLoading || !isConfigured}
                className="text-[11px] text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
                更新
              </button>
            </div>

            {staffList.length === 0 ? (
              <div className="text-xs text-slate-400 text-center py-4 bg-slate-50 rounded-xl border border-slate-100">
                {isLoading ? '読み込み中...' : '登録済みスタッフはありません'}
              </div>
            ) : (
              <div className="space-y-2">
                {staffList.map((item) => {
                  const isSelf = item.authUserId === currentUser.id;
                  return (
                    <div
                      key={item.id}
                      className="p-3 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5 truncate">
                          <span className="truncate">{item.name}</span>
                          {isSelf && (
                            <span className="text-[10px] bg-rose-50 text-rose-600 border border-rose-200 px-1.5 py-0.2 rounded-md shrink-0">
                              自分
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {item.email || 'メール未設定'}
                          {item.title ? ` ・ ${item.title}` : ''}
                        </div>
                      </div>
                      <select
                        value={item.role}
                        disabled={isSelf}
                        onChange={(e) =>
                          handleRoleChange(item, e.target.value as 'admin' | 'staff' | 'view_only')
                        }
                        className="text-[11px] bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-700 disabled:opacity-60 shrink-0"
                      >
                        <option value="admin">admin</option>
                        <option value="staff">staff</option>
                        <option value="view_only">view_only</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
