import React, { useState, useEffect } from "react";
import {
  Activity,
  AlertCircle,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  LogOut,
  Monitor,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
  Zap,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { QuestionRenderer, getQuestionStatus, type SharedQuestion } from "../../components/cbt/QuestionRenderer";
import { Button } from "../../components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "../../components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import { useTheme } from "../../context/ThemeContext";
import {
  CONFIRM_WAIT_SECONDS,
  type CBTWarmupState,
  type WarmupRoomMeta,
  saveWarmupState,
} from "../../lib/cbtWarmup";

export interface ExamWarmupFlowProps {
  roomMeta?: WarmupRoomMeta;
  student: any;
  initialState: CBTWarmupState;
  studentLabel?: string;
  idLabel?: string;
  onCancel: () => void;
  onLogout: () => void;
  onConfirmStart: () => void;
}

const SIMULATION_QUESTIONS: SharedQuestion[] = [
  {
    id: "sim_1",
    type: "pilihan_ganda",
    text: "<p><strong>[Simulasi 1]</strong> Simbol sila pertama Pancasila pada lambang negara Garuda Pancasila berbentuk ....</p>",
    choices: {
      a: { text: "Bintang bersudut lima" },
      b: { text: "Rantai emas" },
      c: { text: "Pohon beringin" },
      d: { text: "Kepala banteng" },
      e: { text: "Padi dan kapas" },
    },
  },
  {
    id: "sim_2",
    type: "pilihan_ganda_kompleks",
    text: "<p><strong>[Simulasi 2]</strong> Pilihlah pernyataan yang <strong>tepat</strong> mengenai tata tertib pelaksanaan ujian berbasis komputer (CBT)! <em>(Jawaban benar lebih dari satu)</em></p>",
    choices: {
      a: { text: "Memastikan perangkat dan jaringan dalam kondisi stabil selama ujian berlangsung" },
      b: { text: "Membuka tab browser atau aplikasi lain di tengah pengerjaan soal" },
      c: { text: "Memeriksa kembali kelengkapan jawaban sebelum menekan tombol selesai ujian" },
      d: { text: "Menyebarkan token ruangan kepada peserta lain tanpa izin pengawas" },
      e: { text: "Mengerjakan seluruh butir soal secara jujur dan mandiri" },
    },
  },
  {
    id: "sim_3",
    type: "benar_salah",
    text: "<p><strong>[Simulasi 3]</strong> Tentukan nilai kebenaran (<strong>Benar</strong> atau <strong>Salah</strong>) untuk setiap pernyataan mengenai sistem ujian berikut ini:</p>",
    statements: [
      {
        id: "1",
        text: "Jawaban pada 3 soal simulasi ini hanya untuk latihan tampilan sistem dan tidak memengaruhi nilai ujian utama.",
      },
      {
        id: "2",
        text: "Durasi waktu ujian utama belum berkurang selama proses simulasi dan jeda konfirmasi 30 detik berlangsung.",
      },
      {
        id: "3",
        text: "Peserta wajib menunggu konfirmasi 30 detik sebelum lembar soal ujian utama dibuka dan dimulai.",
      },
    ],
  },
];

function computeSecondsRemaining(deadlineMs: number | null | undefined, fallbackSeconds: number): number {
  if (!deadlineMs) return fallbackSeconds;
  return Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
}

export const ExamWarmupFlow: React.FC<ExamWarmupFlowProps> = ({
  roomMeta,
  student,
  initialState,
  studentLabel = "SISWA",
  idLabel = "NISN",
  onCancel,
  onLogout,
  onConfirmStart,
}) => {
  const { theme, setTheme } = useTheme();
  const [warmup, setWarmup] = useState<CBTWarmupState>(initialState);
  const [fontSize, setFontSize] = useState<number>(1);
  const [isNavModalOpen, setIsNavModalOpen] = useState<boolean>(false);
  const [isIncompleteModalOpen, setIsIncompleteModalOpen] = useState<boolean>(false);
  const [isEnteringCBT, setIsEnteringCBT] = useState<boolean>(false);

  const [simSecondsLeft, setSimSecondsLeft] = useState<number>(() =>
    computeSecondsRemaining(initialState.simDeadline, 180)
  );
  const [confirmSecondsLeft, setConfirmSecondsLeft] = useState<number>(() =>
    computeSecondsRemaining(initialState.countdownDeadline, CONFIRM_WAIT_SECONDS)
  );

  // Persist every warmup state transition immediately so browser reload stays at the exact step
  const updateWarmup = (updater: (prev: CBTWarmupState) => CBTWarmupState) => {
    setWarmup((prev) => {
      const next = updater(prev);
      saveWarmupState(student?.id, roomMeta?.id, next);
      return next;
    });
  };

  useEffect(() => {
    const tick = () => {
      if (warmup.stage === "simulation") {
        setSimSecondsLeft(computeSecondsRemaining(warmup.simDeadline, 180));
      } else if (warmup.stage === "countdown") {
        setConfirmSecondsLeft(
          computeSecondsRemaining(warmup.countdownDeadline, CONFIRM_WAIT_SECONDS)
        );
      }
    };
    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [warmup.stage, warmup.simDeadline, warmup.countdownDeadline]);

  const currentIndex = Math.max(0, Math.min(SIMULATION_QUESTIONS.length - 1, warmup.simIndex || 0));
  const currentQuestion = SIMULATION_QUESTIONS[currentIndex];
  const answers = warmup.answers || {};
  const flaggedQuestions = warmup.flagged || {};

  const durationMinutes = roomMeta?.duration || 60;
  const cheatLimit = roomMeta?.cheat_limit || 3;
  const subjectName = roomMeta?.subject || "Ujian CBT";
  const roomName = roomMeta?.room_name || roomMeta?.examTitle || "Ruang Ujian";
  const teacherName = roomMeta?.teacherName || "";

  const isQuestionComplete = (id: string) => {
    const q = SIMULATION_QUESTIONS.find((item) => item.id === id);
    if (!q) return false;
    return getQuestionStatus(q, answers[id]).isComplete;
  };

  const isQuestionPartial = (id: string) => {
    const q = SIMULATION_QUESTIONS.find((item) => item.id === id);
    if (!q) return false;
    return getQuestionStatus(q, answers[id]).isPartiallyAnswered;
  };

  const answeredCount = SIMULATION_QUESTIONS.filter((q) => isQuestionComplete(q.id)).length;
  const questionStatuses = SIMULATION_QUESTIONS.map((q, idx) => ({
    ...getQuestionStatus(q, answers[q.id]),
    index: idx,
    number: idx + 1,
    id: q.id,
  }));
  const pendingList = questionStatuses.filter((s) => s.isPartiallyAnswered || s.isUnanswered);

  const handleAnswerChange = (qId: string, value: any) => {
    updateWarmup((prev) => ({
      ...prev,
      answers: {
        ...(prev.answers || {}),
        [qId]: value,
      },
    }));
  };

  const toggleFlag = (qId: string) => {
    updateWarmup((prev) => ({
      ...prev,
      flagged: {
        ...(prev.flagged || {}),
        [qId]: !prev.flagged?.[qId],
      },
    }));
  };

  const goToQuestion = (idx: number) => {
    const safeIdx = Math.max(0, Math.min(SIMULATION_QUESTIONS.length - 1, idx));
    updateWarmup((prev) => ({
      ...prev,
      simIndex: safeIdx,
    }));
  };

  const handleFinishSimulation = () => {
    if (pendingList.length > 0) {
      setIsIncompleteModalOpen(true);
      return;
    }
    const now = Date.now();
    updateWarmup((prev) => ({
      ...prev,
      stage: "countdown",
      countdownDeadline: prev.countdownDeadline || now + CONFIRM_WAIT_SECONDS * 1000,
    }));
  };

  const handleFinalConfirm = () => {
    if (confirmSecondsLeft > 0 || !warmup.isAgreed || isEnteringCBT) return;
    setIsEnteringCBT(true);
    onConfirmStart();
  };

  // Timer badge value shown in header is strictly the SEPARATE simulation/confirm timer (NEVER real exam duration!)
  const headerTimerSeconds =
    warmup.stage === "countdown" ? confirmSecondsLeft : simSecondsLeft;
  const headerTimerText = `${Math.floor(headerTimerSeconds / 60)
    .toString()
    .padStart(2, "0")}:${(headerTimerSeconds % 60).toString().padStart(2, "0")}`;

  // Shared CBT Header (visually identical to CBTPage.tsx header, clearly tagged SIMULASI / KONFIRMASI)
  const cbtHeader = (
    <header className="shrink-0 w-full z-50 bg-white/90 dark:bg-slate-900/90 backdrop-blur-3xl border-b border-slate-100 dark:border-slate-800 min-h-[2.85rem] sm:min-h-[4.5rem] h-auto px-2.5 pt-[max(0.25rem,env(safe-area-inset-top,0px))] pb-1 sm:px-8 sm:py-0 flex items-center justify-between shadow-sm">
      <div className="flex items-center gap-1.5 sm:gap-4">
        <div
          className="flex items-center gap-1.5 sm:gap-2.5 bg-amber-50 dark:bg-amber-950/40 px-2 sm:px-3.5 py-1 sm:py-2 rounded-xl sm:rounded-2xl border border-amber-200 dark:border-amber-800/60 shadow-sm"
          title="Timer Simulasi Terpisah (Durasi ujian asli belum dimulai)"
        >
          <Clock className="h-3.5 w-3.5 sm:h-5 sm:w-5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span className="font-mono font-black text-xs sm:text-lg tracking-wider text-amber-700 dark:text-amber-300 tabular-nums">
            {headerTimerText}
          </span>
          <span className="hidden xs:inline-block px-1.5 py-0.5 rounded-md bg-amber-200/70 dark:bg-amber-900/60 text-[8px] sm:text-[9px] font-black text-amber-800 dark:text-amber-200 uppercase tracking-wider">
            {warmup.stage === "countdown" ? "Tunggu" : "Simulasi"}
          </span>
        </div>

        {/* Status badge — matches CBT sync badge position */}
        <div className="hidden sm:flex items-center justify-center gap-2 px-3 py-2 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/40 min-w-[110px] shrink-0">
          <Activity className="w-4 h-4 text-emerald-500 shrink-0" />
          <span className="text-[9px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-widest">
            {warmup.stage === "countdown" ? "Konfirmasi" : "Simulasi TKA"}
          </span>
        </div>
      </div>

      <div className="flex-1 text-center min-w-0 px-2 sm:px-4">
        <p className="font-black text-slate-800 dark:text-white uppercase tracking-tight truncate text-[9px] sm:text-base leading-tight">
          {subjectName}
        </p>
        <p className="text-[7.5px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest leading-none mt-0.5 sm:mt-1 truncate">
          {roomName} • Durasi Asli {durationMinutes}m Belum Berjalan
        </p>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-4 ml-auto relative z-10">
        {warmup.stage === "simulation" && (
          <div className="hidden lg:flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setFontSize((p) => Math.max(0.8, p - 0.1))}
              className="w-7 h-7 flex items-center justify-center rounded-lg bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-emerald-600 transition-colors shadow-sm disabled:opacity-30"
              disabled={fontSize <= 0.8}
              aria-label="Perkecil teks"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <div className="px-1 text-[9px] font-black text-slate-500 dark:text-slate-400 w-[32px] text-center">
              {Math.round(fontSize * 100)}%
            </div>
            <button
              type="button"
              onClick={() => setFontSize((p) => Math.min(1.5, p + 0.1))}
              className="w-7 h-7 flex items-center justify-center rounded-lg bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-emerald-600 transition-colors shadow-sm disabled:opacity-30"
              disabled={fontSize >= 1.5}
              aria-label="Perbesar teks"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-x-1.5 sm:gap-4 ml-1 sm:ml-2 border-l border-slate-100 dark:border-slate-800 pl-1.5 sm:pl-4">
          <div className="text-right min-w-0">
            <p className="font-black text-slate-800 dark:text-white text-[9px] sm:text-sm uppercase tracking-tight leading-tight truncate max-w-[60px] sm:max-w-none">
              {student?.name?.split(" ")[0]}
            </p>
            <p className="text-[7.5px] sm:text-[9px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest mt-0.5 leading-none">
              {student?.className}
            </p>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <div className="w-7 h-7 sm:w-11 sm:h-11 bg-emerald-50 dark:bg-emerald-950/30 rounded-lg sm:rounded-2xl flex items-center justify-center border border-emerald-100/50 dark:border-emerald-800/50 shadow-sm group cursor-pointer hover:bg-emerald-100 transition-colors outline-none overflow-hidden">
                {student?.photo ? (
                  <img src={student.photo} alt={student.name} className="w-full h-full object-cover" />
                ) : (
                  <User className="h-3.5 w-3.5 sm:h-5 sm:w-5 text-emerald-600 dark:text-emerald-400" />
                )}
              </div>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-64 p-2 rounded-2xl border-slate-100 dark:border-slate-800 shadow-2xl z-[100]"
            >
              <DropdownMenuLabel className="px-3 py-2 flex flex-col gap-0.5">
                <span className="text-xs font-black text-slate-800 dark:text-white uppercase truncate">
                  {student?.name}
                </span>
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                  {studentLabel} • {student?.className} • {idLabel} {student?.nisn}
                </span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator className="my-2 bg-slate-50 dark:bg-slate-800" />
              <div className="px-3 py-2 flex flex-col gap-2">
                <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest text-center">
                  Personalisasi Tema
                </span>
                <div className="flex items-center justify-between p-1 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setTheme("light")}
                    className={`flex-1 flex items-center justify-center p-2 rounded-lg transition-colors ${
                      theme === "light"
                        ? "bg-white dark:bg-slate-800 text-emerald-600 shadow-sm"
                        : "text-slate-400 hover:text-slate-600"
                    }`}
                  >
                    <Sun className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme("dark")}
                    className={`flex-1 flex items-center justify-center p-2 rounded-lg transition-colors ${
                      theme === "dark"
                        ? "bg-white dark:bg-slate-800 text-emerald-600 shadow-sm"
                        : "text-slate-400 hover:text-slate-600"
                    }`}
                  >
                    <Moon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme("system")}
                    className={`flex-1 flex items-center justify-center p-2 rounded-lg transition-colors ${
                      theme === "system"
                        ? "bg-white dark:bg-slate-800 text-emerald-600 shadow-sm"
                        : "text-slate-400 hover:text-slate-600"
                    }`}
                  >
                    <Monitor className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <DropdownMenuSeparator className="my-2 bg-slate-50 dark:bg-slate-800" />
              <DropdownMenuItem
                onClick={onCancel}
                className="px-3 py-2 rounded-xl text-slate-600 dark:text-slate-300 focus:bg-slate-100 dark:focus:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4 shrink-0" />
                <span className="text-xs font-bold uppercase tracking-wider">Kembali ke Dashboard</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={onLogout}
                className="px-3 py-2 rounded-xl text-rose-500 focus:text-rose-600 focus:bg-rose-50 dark:focus:bg-rose-950/30 flex items-center gap-2.5 cursor-pointer"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                <span className="text-xs font-bold uppercase tracking-wider">Keluar / Logout</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );

  // STAGE 2: KONFIRMASI IKUT UJIAN + TUNGGU 30 DETIK (Persistent deadline across reload)
  if (warmup.stage === "countdown") {
    const progressRatio = Math.min(
      1,
      Math.max(0, (CONFIRM_WAIT_SECONDS - confirmSecondsLeft) / CONFIRM_WAIT_SECONDS)
    );
    const canStartExam = confirmSecondsLeft === 0 && warmup.isAgreed && !isEnteringCBT;

    return (
      <div className="fixed inset-0 h-full w-full bg-slate-50 dark:bg-slate-950 flex flex-col overflow-hidden select-none font-sans">
        {cbtHeader}
        <div
          className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-5 sm:py-8 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] flex flex-col items-center overscroll-y-contain"
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden m-auto">
            <div className="bg-emerald-600 px-5 py-5 sm:px-6 sm:py-6 text-white">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-bold uppercase tracking-wider">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Konfirmasi Ikut Ujian
                </span>
                <span className="text-[11px] font-mono font-bold bg-black/20 px-2 py-0.5 rounded-md">
                  {confirmSecondsLeft > 0 ? `${confirmSecondsLeft}s` : "Siap"}
                </span>
              </div>
              <h1 className="text-base sm:text-xl font-black uppercase tracking-tight leading-snug">
                {roomName}
              </h1>
              {(subjectName || teacherName) && (
                <p className="text-emerald-100 text-xs font-semibold mt-0.5">
                  {subjectName}
                  {subjectName && teacherName ? " • " : ""}
                  {teacherName}
                </p>
              )}
            </div>

            <div className="p-4 sm:p-6 space-y-4">
              {/* Countdown 30s box */}
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 sm:p-4 space-y-2.5">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-emerald-600 text-white font-mono font-black text-base flex items-center justify-center shrink-0 tabular-nums">
                    {confirmSecondsLeft}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-emerald-950 dark:text-emerald-100 leading-tight">
                      {confirmSecondsLeft > 0
                        ? "Sinkronisasi Kesiapan Ruang Ujian..."
                        : "Ruang Ujian Siap Dimulai"}
                    </p>
                    <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 mt-0.5 leading-snug">
                      {confirmSecondsLeft > 0
                        ? `Mohon tunggu ${confirmSecondsLeft} detik untuk konfirmasi keikutsertaan dan pemerataan akses server.`
                        : "Waktu tunggu selesai. Centang konfirmasi lalu tekan tombol Mulai Ujian."}
                    </p>
                  </div>
                </div>
                <div className="h-1.5 w-full rounded-full bg-emerald-200/70 dark:bg-emerald-900/60 overflow-hidden">
                  <div
                    className="h-full w-full bg-emerald-600 dark:bg-emerald-400 origin-left transition-transform duration-300 ease-linear"
                    style={{ transform: `scaleX(${progressRatio})` }}
                  />
                </div>
              </div>

              {/* Info Peserta & Durasi Asli */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Peserta
                  </p>
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate mt-0.5">
                    {student?.name || "Siswa"}
                  </p>
                  {student?.className && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Kelas {student.className}
                    </p>
                  )}
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Durasi Ujian Asli
                  </p>
                  <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    {durationMinutes} Menit Utuh
                  </p>
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-1 mt-0.5">
                    <ShieldAlert className="w-3 h-3 shrink-0" />
                    Batas {cheatLimit}x pelanggaran
                  </p>
                </div>
              </div>

              {/* Tata Tertib */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Ketentuan Pelaksanaan
                </p>
                <div className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>Kerjakan ujian dalam mode layar penuh tanpa berpindah tab atau aplikasi lain.</span>
                </div>
                <div className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    Timer simulasi terpisah: durasi <strong>{durationMinutes} menit</strong> baru berjalan setelah tombol mulai ditekan.
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>Jawaban Anda tersimpan otomatis di perangkat maupun server.</span>
                </div>
              </div>

              {/* Checkbox Persetujuan */}
              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={warmup.isAgreed}
                  onChange={(e) =>
                    updateWarmup((prev) => ({ ...prev, isAgreed: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
                />
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 leading-snug">
                  Saya menyatakan siap mengikuti ujian dengan jujur dan mematuhi seluruh tata tertib.
                </span>
              </label>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={handleFinalConfirm}
                  disabled={!canStartExam}
                  className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-black uppercase tracking-wider text-xs shadow-md transition-colors disabled:opacity-45 disabled:pointer-events-none flex items-center justify-center gap-2 cursor-pointer"
                >
                  {confirmSecondsLeft > 0 ? (
                    <>
                      <Clock className="w-4 h-4" />
                      <span>Tunggu {confirmSecondsLeft} Detik Untuk Memulai...</span>
                    </>
                  ) : isEnteringCBT ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Membuat Sesi & Memuat Soal Ujian...</span>
                    </>
                  ) : (
                    <>
                      <Zap className="w-4 h-4" />
                      <span>Konfirmasi & Mulai Ujian</span>
                    </>
                  )}
                </button>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => updateWarmup((prev) => ({ ...prev, stage: "simulation" }))}
                    disabled={isEnteringCBT}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors py-1.5 cursor-pointer"
                  >
                    Kembali ke Simulasi
                  </button>
                  <button
                    type="button"
                    onClick={onCancel}
                    disabled={isEnteringCBT}
                    className="text-xs font-semibold text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors py-1.5 cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // STAGE 1: TAMPILAN SIMULASI PERSIS CBT (QuestionRenderer + Aside Nav + Mobile Bottom Bar)
  return (
    <div className="fixed inset-0 h-full w-full bg-slate-50 dark:bg-slate-950 flex flex-col overflow-hidden select-none font-sans">
      {cbtHeader}

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left: Question Area (Identical to CBTPage.tsx) */}
        <div
          className="flex-1 min-h-0 overflow-y-auto p-2 pb-6 sm:p-6 space-y-2.5 sm:space-y-4 text-slate-800 overscroll-y-contain"
          style={{
            fontSize: `${fontSize === 1 ? "inherit" : `${fontSize * 100}%`}`,
            WebkitOverflowScrolling: "touch",
            touchAction: "pan-y",
          }}
        >
          {/* Compact Simulation Notice Strip */}
          <div className="rounded-xl sm:rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 px-3 py-2 sm:px-4 sm:py-2.5 flex items-center gap-2 text-[11px] sm:text-xs text-amber-900 dark:text-amber-200">
            <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong>Simulasi TKA (3 Soal Latihan):</strong> Tidak memengaruhi nilai & waktu ujian asli ({durationMinutes} menit) <strong>belum berjalan</strong>.
            </span>
          </div>

          <QuestionRenderer
            key={currentQuestion.id}
            question={currentQuestion}
            questionNumber={currentIndex + 1}
            questions={SIMULATION_QUESTIONS}
            answer={answers[currentQuestion.id]}
            onAnswer={(v) => handleAnswerChange(currentQuestion.id, v)}
            fontSize={fontSize}
            bookmarkButton={
              <button
                type="button"
                onClick={() => toggleFlag(currentQuestion.id)}
                className={`h-8 w-8 sm:h-14 sm:w-14 flex items-center justify-center rounded-xl sm:rounded-3xl transition-colors active:scale-90 ${
                  flaggedQuestions[currentQuestion.id]
                    ? "bg-amber-500 text-white"
                    : "bg-white dark:bg-slate-800 text-slate-400 border border-slate-100 dark:border-slate-700"
                }`}
              >
                <Bookmark
                  className={`w-4 h-4 sm:w-6 sm:h-6 ${
                    flaggedQuestions[currentQuestion.id] ? "fill-white" : ""
                  }`}
                />
              </button>
            }
          />
        </div>

        {/* Right: Desktop Navigation Sidebar (Identical to CBTPage.tsx aside) */}
        <aside className="hidden lg:flex w-[320px] bg-white dark:bg-slate-900 border-l border-slate-100 dark:border-slate-800 flex-col shadow-sm relative z-10 overflow-hidden">
          <div className="p-5 pb-3">
            <div className="flex items-center justify-between mb-2 px-1">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 bg-emerald-600 rounded-full animate-pulse" />
                <h3 className="text-[11px] font-black text-emerald-600 uppercase tracking-[0.2em]">
                  Navigasi Simulasi
                </h3>
              </div>
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {answeredCount} / {SIMULATION_QUESTIONS.length}
              </span>
            </div>
            <div className="flex items-center gap-3 px-1 text-[9px] font-bold text-slate-400">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" /> Lengkap
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" /> Kurang
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-700 inline-block" /> Kosong
              </span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-2 custom-scrollbar">
            <div className="grid grid-cols-5 gap-2 content-start">
              {SIMULATION_QUESTIONS.map((q, i) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => goToQuestion(i)}
                  className={`aspect-square rounded-xl flex items-center justify-center font-black text-xl border-2 transition-colors active:scale-[0.85] outline-none relative ${
                    i === currentIndex
                      ? "bg-emerald-700 border-emerald-700 text-white shadow-lg shadow-emerald-700/30"
                      : flaggedQuestions[q.id]
                      ? "bg-amber-500 border-amber-600 text-white shadow-lg shadow-amber-500/20"
                      : isQuestionComplete(q.id)
                      ? "bg-emerald-500 border-emerald-500 text-white shadow-md shadow-emerald-500/20"
                      : isQuestionPartial(q.id)
                      ? "bg-amber-50 dark:bg-amber-950/40 border-2 border-dashed border-amber-500 text-amber-700 dark:text-amber-300 shadow-sm"
                      : "bg-slate-50 dark:bg-slate-800/50 border-slate-100 dark:border-slate-800 text-slate-400 dark:text-slate-500"
                  }`}
                >
                  {i + 1}
                  {isQuestionPartial(q.id) && !flaggedQuestions[q.id] && i !== currentIndex && (
                    <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900" />
                  )}
                </button>
              ))}
            </div>
          </div>

          <div className="p-5 pt-6 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => goToQuestion(currentIndex - 1)}
                className="h-16 rounded-2xl font-black uppercase tracking-widest text-[12px] border-2 border-emerald-500/40 text-emerald-700 dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/30 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50 disabled:opacity-30 disabled:border-slate-200 dark:disabled:border-slate-800 disabled:text-slate-400 disabled:bg-slate-50 dark:disabled:bg-slate-900 transition-colors active:scale-95 flex items-center justify-center gap-2 focus:outline-none"
              >
                <ChevronLeft className="w-4 h-4" />
                Back
              </button>
              <button
                type="button"
                onClick={() =>
                  currentIndex === SIMULATION_QUESTIONS.length - 1
                    ? handleFinishSimulation()
                    : goToQuestion(currentIndex + 1)
                }
                className="h-16 text-white font-black uppercase tracking-widest text-[12px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 active:scale-95 shadow-lg shadow-emerald-600/25 transition-colors flex items-center justify-center gap-2 focus:outline-none"
              >
                {currentIndex === SIMULATION_QUESTIONS.length - 1 ? (
                  <>
                    End
                    <CheckCircle2 className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    Next
                    <ChevronRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile Bottom Navigation Bar (Docked flex footer outside scroller so WKWebView/SEB never scrolls or bounces it) */}
      <div className="shrink-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border-t border-slate-100 dark:border-slate-800 px-3 py-2 sm:p-6 lg:hidden flex justify-between items-center z-40 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]">
        <button
          type="button"
          disabled={currentIndex === 0}
          onClick={() => goToQuestion(currentIndex - 1)}
          className="rounded-xl h-11 px-4 sm:h-14 sm:px-6 font-black uppercase text-[10px] sm:text-[12px] tracking-[0.15em] border-2 border-emerald-500/40 bg-emerald-50/50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100/70 disabled:opacity-30 active:scale-95 transition-colors flex items-center gap-1 focus:outline-none"
        >
          <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          Back
        </button>
        <button
          type="button"
          className="font-black text-emerald-800 dark:text-emerald-100 uppercase tracking-[0.2em] text-[13px] sm:text-[16px] px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus:outline-none"
          onClick={() => setIsNavModalOpen(true)}
        >
          {currentIndex + 1} / {SIMULATION_QUESTIONS.length}
        </button>
        <button
          type="button"
          onClick={() =>
            currentIndex === SIMULATION_QUESTIONS.length - 1
              ? handleFinishSimulation()
              : goToQuestion(currentIndex + 1)
          }
          className="rounded-xl h-11 px-4 sm:h-14 sm:px-6 text-white font-black uppercase text-[10px] sm:text-[12px] tracking-[0.15em] bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 active:scale-90 transition-colors shadow-md shadow-emerald-600/25 flex items-center gap-1 focus:outline-none"
        >
          {currentIndex === SIMULATION_QUESTIONS.length - 1 ? (
            <>
              End
              <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </>
          ) : (
            <>
              Next
              <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </>
          )}
        </button>
      </div>

      {/* Mobile Nav Modal (Identical to CBTPage.tsx) */}
      <Dialog open={isNavModalOpen} onOpenChange={setIsNavModalOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] rounded-3xl p-8 pointer-events-auto border-none bg-white dark:bg-slate-950 shadow-2xl">
          <div className="flex items-center justify-between mb-6">
            <DialogTitle className="text-xl font-black text-emerald-800 dark:text-emerald-400 uppercase tracking-tighter">
              Navigasi Simulasi
            </DialogTitle>
            <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 sm:hidden">
              <button
                type="button"
                onClick={() => setFontSize((p) => Math.max(0.5, p - 0.1))}
                className="min-h-[40px] min-w-[40px] w-10 h-10 flex items-center justify-center rounded-xl bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 shadow-sm disabled:opacity-30"
                disabled={fontSize <= 0.5}
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <div className="px-2 text-xs font-black text-slate-600 dark:text-slate-300 uppercase w-[38px] text-center">
                {Math.round(fontSize * 100)}%
              </div>
              <button
                type="button"
                onClick={() => setFontSize((p) => Math.min(1.5, p + 0.1))}
                className="min-h-[40px] min-w-[40px] w-10 h-10 flex items-center justify-center rounded-xl bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 shadow-sm disabled:opacity-30"
                disabled={fontSize >= 1.5}
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-3 sm:gap-4 pb-4">
            {SIMULATION_QUESTIONS.map((q, i) => (
              <button
                key={q.id}
                type="button"
                onClick={() => {
                  goToQuestion(i);
                  setIsNavModalOpen(false);
                }}
                className={`aspect-square rounded-2xl flex items-center justify-center font-black text-xl border-2 transition-colors active:scale-90 relative ${
                  i === currentIndex
                    ? "bg-emerald-700 border-emerald-700 text-white shadow-2xl"
                    : flaggedQuestions[q.id]
                    ? "bg-amber-500 border-amber-600 text-white shadow-xl shadow-amber-500/20"
                    : isQuestionComplete(q.id)
                    ? "bg-emerald-500 border-emerald-500 text-white shadow-md shadow-emerald-500/20"
                    : isQuestionPartial(q.id)
                    ? "bg-amber-50 dark:bg-amber-950/40 border-2 border-dashed border-amber-500 text-amber-700 dark:text-amber-300 shadow-sm"
                    : "bg-slate-50 dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-400 dark:text-slate-500"
                }`}
              >
                {i + 1}
              </button>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-center gap-3 text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Lengkap
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Belum Lengkap
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" /> Ditandai
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-slate-700 inline-block" /> Kosong
            </span>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Jawaban Simulasi Belum Lengkap (Identical to CBTPage submit warning) */}
      <Dialog open={isIncompleteModalOpen} onOpenChange={setIsIncompleteModalOpen}>
        <DialogContent className="max-w-md rounded-2xl p-6 pointer-events-auto text-center bg-white dark:bg-slate-950 border-none shadow-2xl">
          <div className="mx-auto w-12 h-12 bg-amber-50 dark:bg-amber-950/40 rounded-full flex items-center justify-center mb-2">
            <AlertCircle className="w-6 h-6 text-amber-600 dark:text-amber-500" />
          </div>
          <DialogTitle className="text-lg font-black text-slate-800 dark:text-white uppercase tracking-tight">
            Jawaban Simulasi Belum Lengkap
          </DialogTitle>
          <p className="text-slate-500 dark:text-slate-400 text-xs sm:text-sm mt-1">
            Lengkapi seluruh 3 soal simulasi terlebih dahulu untuk melanjutkan ke konfirmasi 30 detik.
          </p>
          <div className="flex flex-wrap justify-center gap-2 my-4">
            {pendingList.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  goToQuestion(s.index);
                  setIsIncompleteModalOpen(false);
                }}
                className="px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-xs font-bold hover:bg-amber-100 cursor-pointer"
              >
                Soal {s.number} ({s.typeLabel})
              </button>
            ))}
          </div>
          <Button
            type="button"
            onClick={() => setIsIncompleteModalOpen(false)}
            className="w-full h-11 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider"
          >
            Lanjutkan Simulasi
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ExamWarmupFlow;
