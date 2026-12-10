import React from 'react';
import { UserRole } from '../../types';
import { Activity, ShieldCheck, LogOut, Lock, Users } from 'lucide-react';
import { StaffUser } from '../../services/authService';

interface HeaderProps {
  currentRole: UserRole;
  onRoleChange: (role: UserRole) => void;
  patientName?: string;
  pendingCount?: number;
  staffUser?: StaffUser | null;
  onSignOut?: () => void;
  onOpenStaffAdmin?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  staffUser = null,
  onSignOut,
  onOpenStaffAdmin,
}) => {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-rose-100 shadow-xs">
      <div className="max-w-md mx-auto px-4 py-2.5 flex items-center justify-between">
        {/* クリニックロゴ & アプリタイトル */}
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-full bg-rose-500 flex items-center justify-center text-white shadow-xs">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[11px] font-bold text-rose-600 leading-tight">
              サクラ整骨院
            </div>
            <div className="text-xs font-semibold text-slate-800 leading-tight">
              ダイエット指導（スタッフ専用）
            </div>
          </div>
        </div>
      </div>

      {/* サブバー: スタッフ認証ステータス */}
      {staffUser ? (
        <div className="bg-slate-900 text-white px-4 py-1.5 text-xs flex justify-between items-center max-w-md mx-auto border-t border-slate-800 gap-2">
          <span className="font-medium text-slate-200 flex items-center gap-1.5 truncate min-w-0">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="truncate">{staffUser.name || staffUser.email}</span>
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {staffUser.role === 'admin' && onOpenStaffAdmin && (
              <button
                type="button"
                onClick={onOpenStaffAdmin}
                className="text-[11px] bg-slate-800 hover:bg-slate-700 text-emerald-300 hover:text-white px-2 py-0.5 rounded-lg border border-slate-700 font-medium flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Users className="w-3 h-3" />
                スタッフ承認
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="text-[11px] bg-slate-800 hover:bg-slate-700 active:bg-slate-950 text-rose-300 hover:text-white px-2.5 py-0.5 rounded-lg border border-slate-700 font-medium flex items-center gap-1 transition-colors cursor-pointer"
            >
              <LogOut className="w-3 h-3" />
              ログアウト
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-slate-900 text-white px-4 py-1.5 text-xs flex justify-between items-center max-w-md mx-auto border-t border-slate-800">
          <span className="font-medium text-slate-300 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            スタッフ認証（ログインが必要です）
          </span>
          <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.2 rounded-full font-medium">
            未ログイン
          </span>
        </div>
      )}
    </header>
  );
};
