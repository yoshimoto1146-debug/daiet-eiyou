import React, { useState } from 'react';
import { Consultation } from '../../types';
import { dataService } from '../../services/dataService';
import { MessageSquare, Send, ShieldCheck, User } from 'lucide-react';

interface PatientConsultationProps {
  patientId: string;
  patientName?: string;
  consultations: Consultation[];
  onConsultationsUpdated: () => void;
}

export const PatientConsultation: React.FC<PatientConsultationProps> = ({
  patientId,
  patientName,
  consultations,
  onConsultationsUpdated,
}) => {
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const handleSend = async () => {
    if (!inputText.trim()) return;

    setIsSending(true);
    setSendError(null);
    try {
      await dataService.sendConsultation({
        patientId,
        sender: 'patient',
        senderName: patientName || '患者',
        message: inputText.trim(),
        category: 'meal',
      });
      setInputText('');
      onConsultationsUpdated();
    } catch (err: any) {
      console.error(err);
      setSendError(err?.message || 'メッセージの送信に失敗しました。');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-4 pb-20">
      <div>
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
          <MessageSquare className="w-4 h-4 text-rose-600" />
          サクラ整骨院 専属指導スタッフ相談
        </h2>
        <p className="text-xs text-slate-500">
          外食の調整、停滞期の不安、姿勢や運動についていつでも相談できます。
        </p>
      </div>

      {/* チャットメッセージ履歴 */}
      <div className="space-y-3 min-h-[280px]">
        {consultations.length === 0 ? (
          <div className="text-center py-10 bg-white rounded-2xl border border-dashed border-slate-200 text-xs text-slate-400">
            メッセージのやり取りはまだありません。
          </div>
        ) : (
          consultations.map((msg) => {
            const isPatient = msg.sender === 'patient';
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isPatient ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-1 text-[10px] text-slate-400 mb-1 px-1">
                  {isPatient ? (
                    <>
                      <span>{msg.createdAt}</span>
                      <span className="font-semibold text-slate-600">{msg.senderName}</span>
                      <User className="w-3 h-3" />
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-3 h-3 text-rose-600" />
                      <span className="font-semibold text-rose-700">{msg.senderName}</span>
                      <span>{msg.createdAt}</span>
                    </>
                  )}
                </div>

                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs ${
                    isPatient
                      ? 'bg-rose-600 text-white rounded-tr-xs'
                      : 'bg-white border border-slate-200 text-slate-800 rounded-tl-xs'
                  }`}
                >
                  {msg.message}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* エラー表示 */}
      {sendError && (
        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
          {sendError}
        </div>
      )}

      {/* 送信フォーム */}
      <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-2">
        <input
          type="text"
          placeholder="食事や体調について質問する..."
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500 focus:bg-white"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !isSending) handleSend();
          }}
        />
        <button
          type="button"
          onClick={handleSend}
          disabled={isSending || !inputText.trim()}
          className="p-2.5 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white rounded-xl transition-all shadow-xs"
        >
          <Send className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
