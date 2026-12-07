import React from 'react';
import { UserRole, PatientTab, StaffTab } from '../../types';
import {
  Home,
  UtensilsCrossed,
  Target,
  MessageSquare,
  Settings,
  LayoutDashboard,
  Users,
  UserCheck,
  AlertCircle,
} from 'lucide-react';

interface BottomNavProps {
  currentRole: UserRole;
  isStaffAuthenticated?: boolean;
  patientTab: PatientTab;
  onPatientTabChange: (tab: PatientTab) => void;
  staffTab: StaffTab;
  onStaffTabChange: (tab: StaffTab) => void;
  pendingCount?: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  currentRole,
  isStaffAuthenticated = false,
  patientTab,
  onPatientTabChange,
  staffTab,
  onStaffTabChange,
  pendingCount = 0,
}) => {
  if (!isStaffAuthenticated || currentRole === 'patient') {
    return null;
  }

  // スタッフ側メインメニュー（「患者一覧」のみ）
  const isPatientsActive = staffTab === 'patients' || staffTab === 'patient_detail';

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-30 bg-slate-900 text-slate-300 border-t border-slate-800">
      <div className="max-w-md mx-auto grid grid-cols-1 h-14">
        <button
          type="button"
          onClick={() => onStaffTabChange('patients')}
          className={`flex flex-col items-center justify-center py-1 relative transition-colors cursor-pointer ${
            isPatientsActive ? 'text-rose-400 font-bold' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Users className={`w-5 h-5 mb-0.5 ${isPatientsActive ? 'stroke-[2.3]' : 'stroke-2'}`} />
          <span className="text-[10px] leading-none">患者一覧</span>
        </button>
      </div>
    </nav>
  );
};
