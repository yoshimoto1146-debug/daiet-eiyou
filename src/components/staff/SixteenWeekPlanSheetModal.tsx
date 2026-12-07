import React, { useState, useMemo } from 'react';
import type {
  Patient,
  InBodyRecord,
  WeeklyGoal,
} from '../../types';
import type { SixteenWeekDietProgress } from '../../utils/dietProgressCalculator';
import type { WeeklyWeightComparisonResult } from '../../utils/weightComparisonCalculator';
import { GENETIC_TYPE_OPTIONS } from '../../types';
import {
  Printer,
  X,
  FileText,
  Calendar,
  Scale,
  Target,
  Activity,
  Flame,
  CheckCircle2,
  AlertCircle,
  Dna,
  Edit3,
  RotateCcw,
  UserCheck,
  ExternalLink,
  Download,
} from 'lucide-react';
import { calculateTargetPfc } from '../../utils/bmrCalculator';

interface SixteenWeekPlanSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  patient: Patient;
  inBodyRecords?: InBodyRecord[];
  effectiveWeight: number | null | undefined;
  effectiveTargetWeight: number | null | undefined;
  calculatedAge: number | null;
  calculatedBmr: number | null | undefined;
  calculatedTdee: number | null | undefined;
  effectiveGuidanceCalories: number | null | undefined;
  isIndividualTargetConfirmed: boolean;
  todayDietProgress: SixteenWeekDietProgress;
  todayWeightComparison: WeeklyWeightComparisonResult;
  todayRequiredWeeklyLoss?: any;
}

export const SixteenWeekPlanSheetModal: React.FC<SixteenWeekPlanSheetModalProps> = ({
  isOpen,
  onClose,
  patient,
  inBodyRecords = [],
  effectiveWeight,
  effectiveTargetWeight,
  calculatedAge,
  calculatedBmr,
  calculatedTdee,
  effectiveGuidanceCalories,
  isIndividualTargetConfirmed,
  todayDietProgress,
  todayWeightComparison,
  todayRequiredWeeklyLoss,
}) => {
  // 発行日（本日の日付）
  const today = new Date();
  const todayFormatted = `${today.getFullYear()}年${today.getMonth() + 1}月${today.getDate()}日`;

  // 担当スタッフ名（編集可能、初期値は患者担当スタッフ名）
  const [staffName, setStaffName] = useState<string>(
    patient.assignedStaffName || 'サクラ整骨院 担当スタッフ'
  );

  // 次回測定・カウンセリング予定日
  const [nextAppointment, setNextAppointment] = useState<string>('次回ご来院時に測定');

  // カスタム指導メモ・強化ポイント（編集可能）
  const defaultGuidanceNote = useMemo(() => {
    const genetic = patient.profile?.geneticTest;
    let note = '・毎食タンパク質を意識し、よく噛んでゆっくりお召し上がりください。\n・1日1.5L〜2.0Lの良質な水分補給と、入浴による代謝維持を心がけましょう。';
    if (genetic?.type === 'apple') {
      note = '【糖代謝配慮】主食（炭水化物）は適量を守り、野菜・海藻・タンパク質から先に食べる「ベジファースト」を徹底しましょう。\n' + note;
    } else if (genetic?.type === 'pear') {
      note = '【脂質代謝配慮】脂っこい料理や洋菓子を控え、良質なオメガ3脂肪酸や赤身魚・鶏肉を中心としたメニューを選択しましょう。\n' + note;
    } else if (genetic?.type === 'banana') {
      note = '【筋分解防止】食事を抜かずに3食しっかりタンパク質を補給し、骨盤・体幹を意識した軽負荷運動を併用しましょう。\n' + note;
    }
    return note;
  }, [patient.profile?.geneticTest]);

  const [guidanceNotes, setGuidanceNotes] = useState<string>(defaultGuidanceNote);
  const [isEditingCustomFields, setIsEditingCustomFields] = useState<boolean>(false);

  // PFC計算（calculateTargetPfc による統一計算: 標準比率 P 30% / F 20% / C 50%）
  const targetCalories = effectiveGuidanceCalories ?? null;
  const targetPfc = useMemo(() => {
    const res = calculateTargetPfc(targetCalories, patient.goal?.targetPfc);
    if (res) {
      return {
        pGrams: Math.round(res.protein),
        fGrams: Math.round(res.fat),
        cGrams: Math.round(res.carbs),
        pKcal: res.proteinKcal,
        fKcal: res.fatKcal,
        cKcal: res.carbsKcal,
        pRatio: res.pRatio,
        fRatio: res.fRatio,
        cRatio: res.cRatio,
        isCustom: res.isCustom,
      };
    }
    return null;
  }, [patient.goal?.targetPfc, targetCalories]);

  // 理論上の1日エネルギー赤字（TDEE - 目標摂取カロリー）
  const calorieDeficit = useMemo(() => {
    if (calculatedTdee && targetCalories) {
      return calculatedTdee - targetCalories;
    }
    return null;
  }, [calculatedTdee, targetCalories]);

  // 16週間マイルストーン（Week 0, 4, 8, 12, 16）のデータ整理
  const milestones = useMemo(() => {
    const initW = patient.profile?.initialWeight ?? effectiveWeight ?? null;
    const tgtW = effectiveTargetWeight ?? null;
    const reqLoss =
      initW != null && tgtW != null
        ? Math.round((initW - tgtW) * 10) / 10
        : null;

    // 各マイルストーンの理論体重計算（等分減量モデル）
    const getWeekTheory = (week: number): number | null => {
      if (initW == null || tgtW == null) return null;
      const lossAtWeek = ((initW - tgtW) / 16) * week;
      return Math.round((initW - lossAtWeek) * 10) / 10;
    };

    // 実際のInBody測定値があるか確認
    const findActualAtWeek = (week: number) => {
      const pt = todayWeightComparison?.points?.find((p) => p.week === week);
      return pt?.actualWeightKg ?? null;
    };

    const definitions = [
      {
        week: 0,
        title: '開始時 (Week 0)',
        sub: '現状把握・骨格バランス調整',
        theory: initW,
        actual: findActualAtWeek(0) ?? initW,
        note: 'プログラム開始。食事リズムと骨盤・姿勢のリセット',
      },
      {
        week: 4,
        title: '1ヶ月目 (Week 4)',
        sub: '代謝リズム確立・水分循環',
        theory: getWeekTheory(4),
        actual: findActualAtWeek(4),
        note: 'PFCバランス定着。むくみ改善と体脂肪燃焼の初期立ち上がり',
      },
      {
        week: 8,
        title: '2ヶ月目 (Week 8)',
        sub: '脂肪燃焼加速・中間折り返し',
        theory: getWeekTheory(8),
        actual: findActualAtWeek(8),
        note: '習慣化完了。停滞期が来ても整骨院スタッフが運動・食事を調整',
      },
      {
        week: 12,
        title: '3ヶ月目 (Week 12)',
        sub: '体型変化実感・筋量維持',
        theory: getWeekTheory(12),
        actual: findActualAtWeek(12),
        note: '筋肉量をキープしながら脂肪を落とし、プロポーションを整える',
      },
      {
        week: 16,
        title: '修了時 (Week 16)',
        sub: '最終目標達成・リバウンド防止',
        theory: tgtW,
        actual: findActualAtWeek(16),
        note: reqLoss != null ? `目標 －${reqLoss.toFixed(1)}kg 達成！維持期のセルフケア習慣へ` : '目標達成',
      },
    ];

    return definitions;
  }, [patient.profile?.initialWeight, effectiveWeight, effectiveTargetWeight, todayWeightComparison]);

  // 遺伝子検査タイプ情報
  const geneticInfo = useMemo(() => {
    const meta = patient.profile?.geneticTest;
    if (!meta || meta.status !== 'tested' || !meta.type) return null;
    return GENETIC_TYPE_OPTIONS.find((opt) => opt.value === meta.type) || null;
  }, [patient.profile?.geneticTest]);

  // 印刷状態フィードバック管理
  const [printFeedback, setPrintFeedback] = useState<{
    status: 'idle' | 'calling' | 'hint';
    message?: string;
  }>({ status: 'idle' });

  // 独立HTMLドキュメントの生成（印刷・別タブ・ダウンロードで完全共用）
  const generateStandaloneHtml = (): string => {
    const sheetElement = document.getElementById('printable-diet-plan-sheet');
    const content = sheetElement ? sheetElement.outerHTML : '';
    return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>16週ダイエット指導計画シート_${patient.name}様</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    @page {
      size: A4 portrait;
      margin: 6mm 8mm 6mm 8mm;
    }
    html, body {
      background-color: #f8fafc;
      margin: 0;
      padding: 0;
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Hiragino Kaku Gothic ProN", "Yu Gothic", Meiryo, sans-serif;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    * {
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      box-sizing: border-box;
    }
    @media print {
      html, body {
        width: 210mm !important;
        height: auto !important;
        margin: 0 !important;
        padding: 0 !important;
        background: white !important;
      }
      .no-print {
        display: none !important;
      }
      #plan-sheet-wrapper {
        padding: 0 !important;
        margin: 0 !important;
        border: none !important;
        box-shadow: none !important;
        max-width: 100% !important;
        width: 100% !important;
        background: transparent !important;
      }
      #printable-diet-plan-sheet {
        box-shadow: none !important;
        border: none !important;
        max-width: 100% !important;
        width: 100% !important;
        padding: 0 !important;
        margin: 0 !important;
        min-height: 0 !important;
        height: auto !important;
        page-break-after: avoid !important;
        page-break-inside: avoid !important;
        break-inside: avoid !important;
        break-after: avoid !important;
      }
      table, tr, td, th {
        page-break-inside: avoid !important;
        break-inside: avoid !important;
      }
    }
  </style>
</head>
<body class="flex flex-col items-center p-2 sm:p-4 print:p-0">
  <div class="no-print w-full max-w-[760px] mb-3 p-3 bg-white border border-slate-200 rounded-xl shadow-xs flex items-center justify-between">
    <div class="text-xs text-slate-700">
      <span class="font-bold text-slate-900">サクラ整骨院 16週ダイエット指導計画シート</span>
      <span class="text-slate-400 ml-2">（${patient.name} 様）</span>
    </div>
    <div class="flex items-center gap-2">
      <button onclick="window.focus(); window.print();" class="bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs cursor-pointer">
        印刷 / PDF保存 (Ctrl+P)
      </button>
      <button onclick="window.close();" class="bg-slate-100 hover:bg-slate-200 text-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer">
        閉じる
      </button>
    </div>
  </div>

  <div id="plan-sheet-wrapper" class="w-full max-w-[760px] flex justify-center print:max-w-none print:w-full">
    ${content}
  </div>

  <script>
    // ページロード完了後、自動的に印刷ダイアログを起動
    window.addEventListener('load', function() {
      setTimeout(function() {
        window.focus();
        window.print();
      }, 350);
    });
  </script>
</body>
</html>`;
  };

  // 印刷処理の実行（多重防御：iframe経由 + 直接呼び出し + フォールバック案内）
  const handlePrint = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    setPrintFeedback({
      status: 'calling',
      message: '印刷ダイアログを呼び出しています...',
    });

    // 1. フォーカスを確実に合わせる
    try {
      window.focus();
    } catch (err) {
      console.warn('[handlePrint] window.focus error:', err);
    }

    // 2. 非同期タイマー（描画完了およびイベントループ解放後に実行）
    setTimeout(() => {
      try {
        // 非表示iframe経由のクリーン印刷を試行
        const sheetElement = document.getElementById('printable-diet-plan-sheet');
        if (sheetElement) {
          const iframe = document.createElement('iframe');
          iframe.setAttribute(
            'style',
            'position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;'
          );
          iframe.setAttribute('aria-hidden', 'true');
          document.body.appendChild(iframe);

          const doc = iframe.contentWindow?.document;
          if (doc && iframe.contentWindow) {
            doc.open();
            doc.write(generateStandaloneHtml());
            doc.close();

            setTimeout(() => {
              try {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
              } catch (iframeErr) {
                console.warn('[handlePrint] iframe.print failed, trying direct window.print:', iframeErr);
                window.focus();
                window.print();
              } finally {
                setTimeout(() => {
                  try {
                    document.body.removeChild(iframe);
                  } catch {}
                }, 4000);
              }
            }, 250);
          } else {
            window.focus();
            window.print();
          }
        } else {
          window.focus();
          window.print();
        }
      } catch (err) {
        console.warn('[handlePrint] Direct window.print error:', err);
      } finally {
        // iframeサンドボックス等でブロックされた場合のための案内を表示
        setTimeout(() => {
          setPrintFeedback({
            status: 'hint',
            message:
              '※印刷ダイアログが開かない場合は、上部または下部の「別タブで開く (確実)」または「HTML保存」をご利用ください。',
          });
        }, 1200);
      }
    }, 150);
  };

  // 別タブで開いて印刷（iframeサンドボックスの影響を100%回避して確実に印刷・PDF保存可能）
  const handleOpenInNewTab = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const html = generateStandaloneHtml();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    }, 15000);
  };

  // 印刷用HTMLファイルのダウンロード（永続保存・ローカル直接印刷）
  const handleDownloadHtml = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const html = generateStandaloneHtml();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = `16週ダイエット指導計画シート_${patient.name}様_${todayFormatted}.html`;
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    }, 10000);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto print:p-0 print:bg-white print:static print:inset-auto print:overflow-visible">
      {/* 印刷用CSS定義 */}
      <style>{`
        @page {
          size: A4 portrait;
          margin: 6mm 8mm 6mm 8mm;
        }
        @media print {
          html, body {
            width: 210mm !important;
            height: auto !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          /* 印刷時：余計なUIを完全に非表示 */
          body * {
            visibility: hidden;
          }
          #printable-diet-plan-sheet, #printable-diet-plan-sheet * {
            visibility: visible;
          }
          #printable-diet-plan-sheet {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            min-height: 0 !important;
            height: auto !important;
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
            color: #0f172a !important;
            box-shadow: none !important;
            border: none !important;
            page-break-after: avoid !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            break-after: avoid !important;
          }
          table, tr, td, th {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }
      `}</style>

      {/* モーダル外枠 */}
      <div className="bg-slate-100 rounded-2xl w-full max-w-4xl shadow-2xl border border-slate-300 flex flex-col max-h-[96vh] overflow-hidden print:max-h-none print:border-none print:shadow-none print:bg-white print:rounded-none">
        {/* モーダルコントロールヘッダー（画面表示用、印刷時は非表示） */}
        <div className="bg-white px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 print:hidden">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <Printer className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                16週ダイエット指導計画シート 印刷プレビュー (A4 1枚対応)
              </h3>
              <p className="text-[11px] text-slate-500">
                カルテ情報と栄養・推移計算結果を自動反映。ブラウザの印刷機能からPDF保存も可能です。
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap justify-end">
            <button
              type="button"
              onClick={() => setIsEditingCustomFields(!isEditingCustomFields)}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                isEditingCustomFields
                  ? 'bg-rose-50 text-rose-700 border-rose-300'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{isEditingCustomFields ? '編集を完了' : 'メモ編集'}</span>
            </button>

            <button
              type="button"
              onClick={handleOpenInNewTab}
              className="flex items-center gap-1 bg-white hover:bg-slate-50 text-indigo-700 border border-indigo-300 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-2xs active:scale-95 cursor-pointer"
              title="別タブで独立表示して印刷（プレビュー環境のダイアログ制限を回避）"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>別タブで開く (確実)</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
              title="現在の画面から印刷ダイアログを起動"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>印刷 / PDF出力</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              title="閉じる"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 印刷フィードバック・案内バナー */}
        {printFeedback.message && (
          <div
            className={`px-4 py-2 text-xs flex items-center justify-between gap-2 border-b shrink-0 print:hidden ${
              printFeedback.status === 'calling'
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : 'bg-amber-50 text-amber-900 border-amber-200'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Printer className="w-3.5 h-3.5 shrink-0 text-rose-600" />
              <span>{printFeedback.message}</span>
            </span>
            <button
              type="button"
              onClick={handleOpenInNewTab}
              className="font-bold underline text-indigo-700 hover:text-indigo-900 flex items-center gap-0.5 shrink-0 cursor-pointer"
            >
              <ExternalLink className="w-3 h-3" />
              <span>別タブで印刷する</span>
            </button>
          </div>
        )}

        {/* 編集パネル（isEditingCustomFields が ON の時だけ表示、印刷時非表示） */}
        {isEditingCustomFields && (
          <div className="bg-amber-50/70 border-b border-amber-200 px-4 py-3 shrink-0 text-xs space-y-2 print:hidden">
            <div className="flex items-center justify-between">
              <span className="font-bold text-amber-900 flex items-center gap-1">
                <Edit3 className="w-3.5 h-3.5 text-amber-700" />
                印刷用シートの一時編集（データベース・元カルテは変更されません）
              </span>
              <button
                type="button"
                onClick={() => {
                  setStaffName(patient.assignedStaffName || 'サクラ整骨院 担当スタッフ');
                  setGuidanceNotes(defaultGuidanceNote);
                  setNextAppointment('次回ご来院時に測定');
                }}
                className="text-[10px] text-amber-700 hover:text-amber-900 flex items-center gap-0.5 underline cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>初期値に戻す</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
                  担当スタッフ名:
                </label>
                <input
                  type="text"
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs text-slate-900 focus:outline-rose-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
                  次回測定・来院予定日:
                </label>
                <input
                  type="text"
                  value={nextAppointment}
                  onChange={(e) => setNextAppointment(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs text-slate-900 focus:outline-rose-500"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
                  重点指導方針・特記事項（アドバイス欄に反映）:
                </label>
                <textarea
                  rows={2}
                  value={guidanceNotes}
                  onChange={(e) => setGuidanceNotes(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs text-slate-900 focus:outline-rose-500 resize-none"
                />
              </div>
            </div>
          </div>
        )}

        {/* スクロール可能なプレビュー領域 */}
        <div className="p-3 sm:p-6 overflow-y-auto flex justify-center bg-slate-200/80 print:p-0 print:bg-white print:overflow-visible">
          {/* ============================================================
              A4 印刷対象シート（ここが print 対象、A4縦 1枚に美しく収まるデザイン）
              ============================================================ */}
          <div
            id="printable-diet-plan-sheet"
            className="bg-white w-full max-w-[760px] text-slate-900 shadow-md p-6 sm:p-8 rounded-sm border border-slate-300 space-y-3.5 print:p-0 print:border-none print:shadow-none print:max-w-none print:w-full print:space-y-2 print:min-h-0 print:text-[9.5px] print:leading-normal"
            style={{ minHeight: '960px' }}
          >
            {/* 1. シート最上部ヘッダー */}
            <div className="border-b-2 border-slate-900 pb-2 print:pb-1.5 flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] print:text-[9px] font-extrabold tracking-wider bg-slate-900 text-white px-2 py-0.5 print:px-1.5 print:py-0.5 rounded">
                    サクラ整骨院 ダイエット指導
                  </span>
                  <span className="text-[10px] print:text-[9px] text-slate-600 font-semibold tracking-wide">
                    Sakura Medical Orthopedic Clinic
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl print:text-[15px] font-black text-slate-900 mt-1 print:mt-0.5 tracking-tight">
                  16週ダイエット指導計画シート
                </h1>
                <p className="text-[10px] print:text-[9px] text-slate-600">
                  患者様専用 4ヶ月（16週間）プログラム個別指導計画書
                </p>
              </div>

              {/* 発行メタデータ */}
              <div className="text-right text-[10px] print:text-[9px] space-y-0.5 print:space-y-0 text-slate-700 border-l border-slate-200 pl-3 print:pl-2.5">
                <div>
                  <span className="text-slate-400">発行日: </span>
                  <span className="font-semibold">{todayFormatted}</span>
                </div>
                <div>
                  <span className="text-slate-400">担当スタッフ: </span>
                  <span className="font-bold text-slate-900">{staffName}</span>
                </div>
                <div>
                  <span className="text-slate-400">カルテID: </span>
                  <span className="font-mono font-semibold">{patient.id}</span>
                </div>
              </div>
            </div>

            {/* 2. 患者様基本情報 & 身体データ セクション */}
            <div className="grid grid-cols-12 gap-2 print:gap-2 text-xs">
              {/* 患者氏名・基本情報 */}
              <div className="col-span-12 sm:col-span-7 print:col-span-7 bg-slate-50 p-2.5 print:p-2 rounded-lg print:rounded-md border border-slate-200">
                <div className="flex items-baseline justify-between border-b border-slate-200 pb-1 print:pb-0.5 mb-1.5 print:mb-1">
                  <div className="flex items-baseline gap-2 print:gap-1.5">
                    <span className="text-base sm:text-lg print:text-[14px] font-black text-slate-900 tracking-tight">
                      {patient.name} 様
                    </span>
                    {patient.nameKana && (
                      <span className="text-[10px] print:text-[9px] text-slate-500 font-normal">
                        ({patient.nameKana})
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] print:text-[9.5px] font-bold text-slate-700">
                    {patient.gender === 'female' ? '女性' : patient.gender === 'male' ? '男性' : '—'} /{' '}
                    {calculatedAge != null ? `${calculatedAge}歳` : '年齢未登録'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5 print:gap-1 text-[10px] print:text-[9px]">
                  <div>
                    <span className="text-slate-500 block text-[9px] print:text-[8px]">プログラム期間</span>
                    <span className="font-bold text-slate-800 text-[10px] print:text-[9px]">
                      {patient.programStartDate || '未設定'}
                    </span>
                    <span className="text-slate-500 block text-[9px] print:text-[8px]">〜 {patient.programEndDate || '16週後'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[9px] print:text-[8px]">現在の進行週</span>
                    <span className="font-black text-rose-600 text-xs print:text-[11px]">
                      {todayDietProgress.courseProgressText}
                    </span>
                    <span className="text-slate-400 block text-[9px] print:text-[8px]">4ヶ月プログラム</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[9px] print:text-[8px]">肥満遺伝子検査</span>
                    {geneticInfo ? (
                      <span className="font-bold text-indigo-700 block text-[10px] print:text-[9px] leading-tight">
                        {geneticInfo.shortLabel}
                      </span>
                    ) : (
                      <span className="text-slate-400 block text-[9px] print:text-[8px]">未受検 / 未登録</span>
                    )}
                  </div>
                </div>

                {/* 既往歴・配慮事項 */}
                {patient.profile?.medicalHistory && patient.profile.medicalHistory.length > 0 && (
                  <div className="mt-1.5 print:mt-1 pt-1.5 print:pt-0.5 border-t border-slate-200 text-[9.5px] print:text-[8.5px] text-slate-600 leading-tight">
                    <span className="font-bold text-slate-800 mr-1">健康上の配慮事項:</span>
                    <span>{patient.profile.medicalHistory.join('、')}</span>
                  </div>
                )}
              </div>

              {/* 身体データ（体重・目標・体脂肪率） */}
              <div className="col-span-12 sm:col-span-5 print:col-span-5 bg-slate-50 p-2.5 print:p-2 rounded-lg print:rounded-md border border-slate-200 grid grid-cols-3 gap-1.5 print:gap-1 text-center">
                <div className="border-r border-slate-200 pr-1">
                  <span className="text-[9.5px] print:text-[8.5px] text-slate-500 block">身長</span>
                  <span className="font-bold text-xs print:text-[11px] text-slate-900 block mt-0.5 print:mt-0">
                    {patient.profile?.height ? `${patient.profile.height} cm` : '未測定'}
                  </span>
                  <span className="text-[9px] print:text-[8px] text-slate-400 block mt-0.5 print:mt-0">問診値</span>
                </div>
                <div className="border-r border-slate-200 pr-1">
                  <span className="text-[9.5px] print:text-[8.5px] text-slate-500 block">開始体重</span>
                  <span className="font-bold text-xs print:text-[11px] text-slate-900 block mt-0.5 print:mt-0">
                    {patient.profile?.initialWeight ? `${patient.profile.initialWeight} kg` : '未登録'}
                  </span>
                  <span className="text-[9px] print:text-[8px] text-slate-400 block mt-0.5 print:mt-0">
                    現在: {effectiveWeight != null ? `${effectiveWeight}kg` : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[9.5px] print:text-[8.5px] text-rose-700 font-bold block">目標体重</span>
                  <span className="font-black text-sm print:text-[12px] text-rose-600 block mt-0.5 print:mt-0">
                    {effectiveTargetWeight != null ? `${effectiveTargetWeight} kg` : '未設定'}
                  </span>
                  <span className="text-[9px] print:text-[8px] text-rose-700 font-bold block mt-0.5 print:mt-0">
                    {patient.profile?.initialWeight != null && effectiveTargetWeight != null
                      ? `減量 ${(patient.profile.initialWeight - effectiveTargetWeight).toFixed(1)}kg`
                      : '—'}
                  </span>
                </div>

                {/* 体脂肪率サブ行 */}
                <div className="col-span-3 pt-1.5 print:pt-1 mt-1 print:mt-0.5 border-t border-slate-200 flex items-center justify-around text-[9.5px] print:text-[8.5px]">
                  <div>
                    <span className="text-slate-400 mr-1 text-[9px] print:text-[8px]">開始体脂肪:</span>
                    <span className="font-semibold text-slate-800">
                      {patient.goal?.initialBodyFat != null ? `${patient.goal.initialBodyFat}%` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 mr-1 text-[9px] print:text-[8px]">目標体脂肪:</span>
                    <span className="font-bold text-rose-600">
                      {patient.profile?.targetBodyFat != null ? `${patient.profile.targetBodyFat}%` : '未設定'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 mr-1 text-[9px] print:text-[8px]">週間必要減量:</span>
                    <span className="font-bold text-slate-900">
                      {todayRequiredWeeklyLoss?.requiredWeeklyKg != null
                        ? `約 ${todayRequiredWeeklyLoss.requiredWeeklyKg.toFixed(2)} kg/週`
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* 3. 基礎代謝・1日目標エネルギー・PFCバランス計画 セクション */}
            <div className="bg-slate-50 rounded-lg print:rounded-md border border-slate-200 p-2.5 print:p-2 space-y-1.5 print:space-y-1">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1 print:pb-0.5">
                <div className="flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 print:w-3.5 print:h-3.5 text-rose-600" />
                  <h4 className="text-xs print:text-[11px] font-bold text-slate-900">
                    1日の目標エネルギー ＆ PFC栄養バランス設計
                  </h4>
                </div>
                <span className="text-[9px] print:text-[8.5px] text-slate-500">
                  目標体重 × 34（ロジカルダイエット方式）に基づく個別設定
                </span>
              </div>

              {/* カロリー数値 4項目 */}
              <div className="grid grid-cols-4 gap-2 print:gap-1.5 text-center text-xs">
                <div className="bg-white p-2 print:p-1.5 rounded border border-slate-200">
                  <span className="text-[9.5px] print:text-[8.5px] text-slate-500 block">基礎代謝量 (BMR)</span>
                  <span className="font-bold text-slate-900 text-sm print:text-[11px] block mt-0.5 print:mt-0">
                    {calculatedBmr != null ? `${calculatedBmr.toLocaleString()}` : '—'}
                  </span>
                  <span className="text-[9px] print:text-[8px] text-slate-400">kcal / 日</span>
                </div>
                <div className="bg-white p-2 print:p-1.5 rounded border border-slate-200">
                  <span className="text-[9.5px] print:text-[8.5px] text-slate-500 block">推定消費量 (TDEE)</span>
                  <span className="font-bold text-slate-900 text-sm print:text-[11px] block mt-0.5 print:mt-0">
                    {calculatedTdee != null ? `${calculatedTdee.toLocaleString()}` : '—'}
                  </span>
                  <span className="text-[9px] print:text-[8px] text-slate-400">kcal / 日</span>
                </div>
                <div className="bg-rose-50/70 p-2 print:p-1.5 rounded border border-rose-200">
                  <span className="text-[9.5px] print:text-[8.5px] font-bold text-rose-800 block">
                    指導目標カロリー
                    {isIndividualTargetConfirmed && ' (確定)'}
                  </span>
                  <span className="font-black text-rose-700 text-base print:text-[13px] block mt-0.5 print:mt-0">
                    {targetCalories != null ? `${targetCalories.toLocaleString()}` : '—'}
                  </span>
                  <span className="text-[9px] print:text-[8px] text-rose-600 font-semibold">kcal / 日</span>
                </div>
                <div className="bg-white p-2 print:p-1.5 rounded border border-slate-200">
                  <span className="text-[9.5px] print:text-[8.5px] text-slate-500 block">目標エネルギー赤字</span>
                  <span className="font-bold text-emerald-700 text-sm print:text-[11px] block mt-0.5 print:mt-0">
                    {calorieDeficit != null && calorieDeficit > 0
                      ? `−${calorieDeficit.toLocaleString()}`
                      : '—'}
                  </span>
                  <span className="text-[9px] print:text-[8px] text-slate-400">kcal / 日（理論値）</span>
                </div>
              </div>

              {/* PFCバランス目標表 */}
              {targetPfc ? (
                <div className="bg-white p-2 print:p-1.5 rounded border border-slate-200 space-y-1 text-xs">
                  <div className="flex items-center justify-between text-[10px] print:text-[8.5px]">
                    <span className="font-bold text-slate-700">
                      目標PFCバランス（三大栄養素目標）
                    </span>
                    <span className="text-slate-400 print:text-[8px]">
                      P: 4kcal/g　F: 9kcal/g　C: 4kcal/g
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 print:gap-1.5 text-center">
                    <div className="border border-blue-200 bg-blue-50/50 p-1.5 print:p-1 rounded">
                      <div className="flex items-center justify-between text-[10px] print:text-[8.5px] text-blue-900 font-bold mb-0.5 print:mb-0">
                        <span>P（タンパク質）</span>
                        <span>{targetPfc.pRatio}%</span>
                      </div>
                      <span className="font-black text-sm print:text-[11px] text-blue-800 block">
                        {targetPfc.pGrams} g
                      </span>
                      <span className="text-[9px] print:text-[8px] text-blue-600">
                        {targetPfc.pKcal} kcal
                      </span>
                    </div>

                    <div className="border border-amber-200 bg-amber-50/50 p-1.5 print:p-1 rounded">
                      <div className="flex items-center justify-between text-[10px] print:text-[8.5px] text-amber-900 font-bold mb-0.5 print:mb-0">
                        <span>F（脂質）</span>
                        <span>{targetPfc.fRatio}%</span>
                      </div>
                      <span className="font-black text-sm print:text-[11px] text-amber-800 block">
                        {targetPfc.fGrams} g
                      </span>
                      <span className="text-[9px] print:text-[8px] text-amber-600">
                        {targetPfc.fKcal} kcal
                      </span>
                    </div>

                    <div className="border border-emerald-200 bg-emerald-50/50 p-1.5 print:p-1 rounded">
                      <div className="flex items-center justify-between text-[10px] print:text-[8.5px] text-emerald-900 font-bold mb-0.5 print:mb-0">
                        <span>C（炭水化物）</span>
                        <span>{targetPfc.cRatio}%</span>
                      </div>
                      <span className="font-black text-sm print:text-[11px] text-emerald-800 block">
                        {targetPfc.cGrams} g
                      </span>
                      <span className="text-[9px] print:text-[8px] text-emerald-600">
                        {targetPfc.cKcal} kcal
                      </span>
                    </div>
                  </div>

                  {/* 印刷でもはっきり見えるPFC比率バー */}
                  <div className="w-full h-3 print:h-2.5 rounded-full overflow-hidden flex bg-slate-100 border border-slate-300">
                    <div
                      style={{ width: `${targetPfc.pRatio}%` }}
                      className="bg-blue-600 h-full flex items-center justify-center text-[8px] print:text-[7.5px] text-white font-bold"
                    >
                      P {targetPfc.pRatio}%
                    </div>
                    <div
                      style={{ width: `${targetPfc.fRatio}%` }}
                      className="bg-amber-500 h-full flex items-center justify-center text-[8px] print:text-[7.5px] text-white font-bold"
                    >
                      F {targetPfc.fRatio}%
                    </div>
                    <div
                      style={{ width: `${targetPfc.cRatio}%` }}
                      className="bg-emerald-600 h-full flex items-center justify-center text-[8px] print:text-[7.5px] text-white font-bold"
                    >
                      C {targetPfc.cRatio}%
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-[10px] print:text-[8.5px] text-slate-400 p-2 print:p-1 text-center bg-white rounded border border-slate-200">
                  ※身長・体重・年齢・活動量から目標カロリーを算出した後にPFCバランスが自動表示されます。
                </div>
              )}
            </div>

            {/* 4. 16週間のマイルストーン推移計画表 セクション */}
            <div className="space-y-1 print:space-y-0.5 text-xs">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1 print:pb-0.5">
                <div className="flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 print:w-3.5 print:h-3.5 text-rose-600" />
                  <h4 className="text-xs print:text-[11px] font-bold text-slate-900">
                    16週間 減量マイルストーン ＆ 進捗計画
                  </h4>
                </div>
                <span className="text-[9px] print:text-[8.5px] text-slate-500">
                  4週間ごとのチェックポイントと目標体重
                </span>
              </div>

              <div className="border border-slate-200 rounded-lg print:rounded overflow-hidden">
                <table className="w-full text-left text-[10px] print:text-[8.5px] border-collapse table-fixed">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-1.5 print:py-1 px-2.5 print:px-2 w-[20%] print:text-[9px]">時期</th>
                      <th className="py-1.5 print:py-1 px-2 print:px-1.5 w-[13%] print:text-[9px]">理論目標体重</th>
                      <th className="py-1.5 print:py-1 px-2 print:px-1.5 w-[13%] print:text-[9px]">実測体重</th>
                      <th className="py-1.5 print:py-1 px-2 print:px-1.5 w-[10%] print:text-[9px]">差分</th>
                      <th className="py-1.5 print:py-1 px-2.5 print:px-2 w-[44%] print:text-[9px]">指導フェーズ ＆ 重点アクション</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-800">
                    {milestones.map((m) => {
                      const diff =
                        m.actual != null && m.theory != null
                          ? Math.round((m.actual - m.theory) * 10) / 10
                          : null;
                      return (
                        <tr
                          key={m.week}
                          className={m.week === 16 ? 'bg-rose-50/40 font-bold' : ''}
                        >
                          <td className="py-1.5 print:py-1 px-2.5 print:px-2 font-semibold text-slate-900">
                            <div className="leading-tight print:text-[9px] font-bold">{m.title}</div>
                            <span className="text-[8.5px] print:text-[7.5px] text-slate-400 font-normal block leading-tight">
                              {m.sub}
                            </span>
                          </td>
                          <td className="py-1.5 print:py-1 px-2 print:px-1.5 font-bold text-slate-800 whitespace-nowrap print:text-[10px]">
                            {m.theory != null ? `${m.theory.toFixed(1)} kg` : '—'}
                          </td>
                          <td className="py-1.5 print:py-1 px-2 print:px-1.5 whitespace-nowrap print:text-[10px]">
                            {m.actual != null ? (
                              <span className="font-bold text-indigo-700">
                                {m.actual.toFixed(1)} kg
                              </span>
                            ) : (
                              <span className="text-slate-400">測定予定</span>
                            )}
                          </td>
                          <td className="py-1.5 print:py-1 px-2 print:px-1.5 whitespace-nowrap print:text-[9.5px]">
                            {diff != null ? (
                              <span
                                className={`font-bold ${
                                  diff < 0
                                    ? 'text-emerald-700'
                                    : diff > 0
                                    ? 'text-amber-700'
                                    : 'text-slate-600'
                                }`}
                              >
                                {diff > 0 ? `+${diff.toFixed(1)}` : `${diff.toFixed(1)}`} kg
                              </span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                          <td className="py-1.5 print:py-1 px-2.5 print:px-2 text-[9.5px] print:text-[9px] text-slate-600 leading-snug">
                            {m.note}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 5. 整骨院スタッフからの指導方針 & 実践アドバイス セクション（2カラム並列で省スペース化と読みやすさを両立） */}
            <div className="bg-slate-50 rounded-lg print:rounded-md border border-slate-200 p-2.5 print:p-2 space-y-1.5 print:space-y-1 text-xs">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1 print:pb-0.5">
                <div className="flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 print:w-3.5 print:h-3.5 text-indigo-600" />
                  <h4 className="text-xs print:text-[11px] font-bold text-slate-900">
                    サクラ整骨院からの個別指導方針 ＆ 実践アドバイス
                  </h4>
                </div>
                <span className="text-[9px] print:text-[8.5px] text-slate-500">
                  整骨・骨盤アプローチ ＆ 栄養学の統合サポート
                </span>
              </div>

              <div className="grid grid-cols-12 gap-2 print:gap-2">
                {/* 左列：基本ルール2種 */}
                <div className="col-span-12 sm:col-span-6 print:col-span-6 space-y-1.5 print:space-y-1">
                  {/* ① 食事・栄養の基本原則 */}
                  <div className="bg-white p-2 print:p-1.5 rounded border border-slate-200 space-y-1 print:space-y-0.5">
                    <span className="font-bold text-slate-800 flex items-center gap-1 text-[10px] print:text-[9px]">
                      <CheckCircle2 className="w-3 h-3 print:w-3 print:h-3 text-emerald-600" />
                      食事の基本ルール
                    </span>
                    <ul className="text-slate-600 space-y-0.5 print:space-y-0 list-disc list-inside leading-snug text-[9.5px] print:text-[8.5px]">
                      <li>毎食の「タンパク質ファースト」で筋肉量を守り代謝を維持</li>
                      <li>就寝前3時間は固形物を控え、消化器の休息を確保</li>
                      <li>極端な炭水化物制限を避け、目標PFC比率を継続</li>
                    </ul>
                  </div>

                  {/* ② 骨格・姿勢・日常生活 */}
                  <div className="bg-white p-2 print:p-1.5 rounded border border-slate-200 space-y-1 print:space-y-0.5">
                    <span className="font-bold text-slate-800 flex items-center gap-1 text-[10px] print:text-[9px]">
                      <CheckCircle2 className="w-3 h-3 print:w-3 print:h-3 text-indigo-600" />
                      姿勢・骨盤・生活習慣
                    </span>
                    <ul className="text-slate-600 space-y-0.5 print:space-y-0 list-disc list-inside leading-snug text-[9.5px] print:text-[8.5px]">
                      <li>骨盤の傾きを整え、内臓下垂を防ぎ代謝効率を向上</li>
                      <li>1日1.5L以上の水分補給で老廃物の排出をスムーズに促進</li>
                      <li>施術と連動した自宅ストレッチを毎日5分継続</li>
                    </ul>
                  </div>
                </div>

                {/* 右列：個別重点アドバイス ＆ 次回予定 */}
                <div className="col-span-12 sm:col-span-6 print:col-span-6 flex flex-col justify-between gap-1.5 print:gap-1">
                  {/* ③ 今回の重点指導アドバイス（スタッフ個別記入欄） */}
                  <div className="bg-white p-2 print:p-1.5 rounded border border-slate-200 flex-1 text-[10px] print:text-[8.5px]">
                    <div className="flex items-center justify-between mb-1 print:mb-0.5">
                      <span className="font-bold text-slate-800 text-[10px] print:text-[9px]">
                        今回の重点指導アドバイス / スタッフ特記事項:
                      </span>
                      <span className="text-[9px] print:text-[8px] text-slate-400">
                        {patient.assignedStaffName || 'サクラ整骨院 指導担当'}
                      </span>
                    </div>
                    <p className="text-slate-700 whitespace-pre-wrap leading-snug text-[9.5px] print:text-[8.5px]">
                      {guidanceNotes}
                    </p>
                  </div>

                  {/* 次回予定 */}
                  <div className="flex items-center justify-between bg-indigo-50/70 border border-indigo-200 px-2.5 print:px-2 py-1.5 print:py-1 rounded text-[10px] print:text-[9px]">
                    <span className="font-bold text-indigo-900">
                      次回カウンセリング ＆ InBody測定予定:
                    </span>
                    <span className="font-bold text-indigo-700">{nextAppointment}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* 6. 最下部：署名欄 & 免責事項 (A4最下部) */}
            <div className="pt-2 print:pt-1.5 border-t-2 border-slate-300 grid grid-cols-12 gap-3 print:gap-2 items-end text-[9.5px] print:text-[8.5px] text-slate-500">
              {/* サクラ整骨院署名 */}
              <div className="col-span-8 space-y-1 print:space-y-0.5">
                <div className="font-bold text-slate-800 text-[10.5px] print:text-[9.5px]">
                  サクラ整骨院（医療法人・整骨院グループ ダイエット指導部）
                </div>
                <div className="text-[8.5px] print:text-[7.5px] text-slate-400 leading-tight">
                  ※本指導計画シートに記載されている数値（基礎代謝、TDEE、必要減量ペース、推移目標等）は、Harris-Benedict改訂版計算式に基づく理論シミュレーションです。
                  実際の減量ペースは水分量・筋肉量・骨格バランス・体調により個人差があります。当院スタッフが毎回の測定結果を確認しながら安全にサポートいたします。
                </div>
              </div>

              {/* 患者様・担当者確認印欄 */}
              <div className="col-span-4 flex items-center justify-end gap-2 text-center">
                <div className="w-18 print:w-16 border border-slate-300 rounded p-1 print:p-0.5 bg-white">
                  <span className="block text-[8px] print:text-[7.5px] text-slate-400 border-b border-slate-200 pb-0.5 print:pb-0">担当者印</span>
                  <div className="h-8 print:h-6 flex items-center justify-center text-[9px] print:text-[8.5px] font-bold text-slate-700">
                    {staffName.slice(0, 4)}
                  </div>
                </div>
                <div className="w-18 print:w-16 border border-slate-300 rounded p-1 print:p-0.5 bg-white">
                  <span className="block text-[8px] print:text-[7.5px] text-slate-400 border-b border-slate-200 pb-0.5 print:pb-0">患者様確認</span>
                  <div className="h-8 print:h-6 flex items-center justify-center text-[9px] print:text-[8.5px] text-slate-300">
                    印
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* モーダルフッター（画面表示用、印刷時は非表示） */}
        <div className="bg-white px-4 py-3 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-2 shrink-0 print:hidden text-xs">
          <span className="text-slate-500 text-[11px] text-center sm:text-left">
            ※プレビュー内で印刷ダイアログが出ない場合は「別タブで開く」または「HTML保存」をお使いください。
          </span>
          <div className="flex items-center gap-2 flex-wrap justify-end">
            <button
              type="button"
              onClick={handleDownloadHtml}
              className="flex items-center gap-1 px-3 py-1.5 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-xl transition-colors font-medium cursor-pointer"
              title="A4指導計画シートを単体HTMLファイルとしてダウンロード"
            >
              <Download className="w-3.5 h-3.5" />
              <span>HTML保存</span>
            </button>
            <button
              type="button"
              onClick={handleOpenInNewTab}
              className="flex items-center gap-1 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl transition-colors font-bold cursor-pointer"
              title="別タブで開いて印刷ダイアログを自動起動"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>別タブで開く (確実)</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1 bg-rose-600 hover:bg-rose-700 text-white px-4 py-1.5 rounded-xl font-bold transition-all shadow-xs cursor-pointer active:scale-95"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>印刷 / PDF出力</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50 transition-colors font-medium cursor-pointer"
            >
              閉じる
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
