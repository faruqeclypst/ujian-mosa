import React, { useState, useEffect, useRef } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  HelpCircle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { cn } from "../../lib/utils";

export interface ExamWarmupFlowProps {
  room: any;
  student: any;
  onCancel: () => void;
  onConfirmStart: () => void;
}

const CONFIRM_WAIT_SECONDS = 30;

interface SimQuestionSingle {
  id: "q1";
  typeLabel: string;
  title: string;
  hint: string;
  options: Array<{ key: string; label: string }>;
}

interface SimQuestionMulti {
  id: "q2";
  typeLabel: string;
  title: string;
  hint: string;
  options: Array<{ key: string; label: string }>;
}

interface SimQuestionTrueFalse {
  id: "q3";
  typeLabel: string;
  title: string;
  hint: string;
  statements: Array<{ id: string; text: string }>;
}

const SIM_Q1: SimQuestionSingle = {
  id: "q1",
  typeLabel: "Pilihan Ganda",
  title:
    "Simulasi 1: Simbol sila pertama Pancasila pada lambang negara Garuda Pancasila berbentuk...",
  hint: "Pilih tepat satu opsi jawaban.",
  options: [
    { key: "a", label: "Bintang bersudut lima" },
    { key: "b", label: "Rantai emas" },
    { key: "c", label: "Pohon beringin" },
    { key: "d", label: "Kepala banteng" },
    { key: "e", label: "Padi dan kapas" },
  ],
};

const SIM_Q2: SimQuestionMulti = {
  id: "q2",
  typeLabel: "Pilihan Ganda Kompleks",
  title:
    "Simulasi 2: Manakah perilaku yang TEPAT saat mengikuti ujian CBT berlangsung?",
  hint: "Bisa memilih lebih dari satu jawaban.",
  options: [
    { key: "a", label: "Memastikan perangkat dan koneksi dalam kondisi stabil selama ujian." },
    { key: "b", label: "Membuka tab browser atau aplikasi lain di tengah pengerjaan soal." },
    { key: "c", label: "Memeriksa kembali kelengkapan jawaban sebelum menekan tombol selesai." },
    { key: "d", label: "Menyebarkan token ruangan kepada peserta lain tanpa izin pengawas." },
  ],
};

const SIM_Q3: SimQuestionTrueFalse = {
  id: "q3",
  typeLabel: "Benar / Salah (Matriks)",
  title:
    "Simulasi 3: Tentukan nilai kebenaran (Benar atau Salah) untuk setiap pernyataan mengenai sistem ujian berikut:",
  hint: "Pilih Benar atau Salah pada seluruh baris pernyataan.",
  statements: [
    {
      id: "1",
      text: "Hasil pada 3 soal simulasi ini hanya untuk latihan sistem dan tidak memengaruhi nilai ujian utama.",
    },
    {
      id: "2",
      text: "Durasi waktu pengerjaan ujian utama belum berkurang selama proses simulasi dan jeda konfirmasi berlangsung.",
    },
    {
      id: "3",
      text: "Peserta harus menyelesaikan konfirmasi ikut ujian sebelum lembar soal utama terbuka.",
    },
  ],
};

const ALL_SIM_STEPS = [SIM_Q1, SIM_Q2, SIM_Q3] as const;

export const ExamWarmupFlow: React.FC<ExamWarmupFlowProps> = ({
  room,
  student,
  onCancel,
  onConfirmStart,
}) => {
  const [stage, setStage] = useState<"simulation" | "countdown">("simulation");
  const [simIndex, setSimIndex] = useState(0);

  const [q1Answer, setQ1Answer] = useState<string>("");
  const [q2Answers, setQ2Answers] = useState<string[]>([]);
  const [q3Answers, setQ3Answers] = useState<Record<string, "benar" | "salah">>({});

  const [secondsLeft, setSecondsLeft] = useState<number>(CONFIRM_WAIT_SECONDS);
  const [isAgreed, setIsAgreed] = useState<boolean>(false);
  const [isEnteringCBT, setIsEnteringCBT] = useState<boolean>(false);
  const deadlineRef = useRef<number>(0);

  const roomTitle = room?.room_name || room?.examTitle || room?.name || "Ruang Ujian";
  const subjectName = room?.subject || room?.subjectName || room?.subject_name || "";
  const teacherName = room?.teacherName || "";
  const duration = room?.duration || 60;
  const cheatLimit = room?.cheat_limit || 3;

  const isQ1Done = q1Answer !== "";
  const isQ2Done = q2Answers.length > 0;
  const isQ3Done = SIM_Q3.statements.every(
    (s) => q3Answers[s.id] === "benar" || q3Answers[s.id] === "salah"
  );
  const doneFlags = [isQ1Done, isQ2Done, isQ3Done];
  const answeredTotal = doneFlags.filter(Boolean).length;
  const allSimDone = answeredTotal === 3;

  useEffect(() => {
    if (stage !== "countdown") return;
    deadlineRef.current = Date.now() + CONFIRM_WAIT_SECONDS * 1000;
    setSecondsLeft(CONFIRM_WAIT_SECONDS);

    const timer = window.setInterval(() => {
      const remainingMs = Math.max(0, deadlineRef.current - Date.now());
      const nextSec = Math.ceil(remainingMs / 1000);
      setSecondsLeft(nextSec);
      if (remainingMs <= 0) {
        window.clearInterval(timer);
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [stage]);

  const toggleQ2Option = (key: string) => {
    setQ2Answers((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const setQ3Choice = (stId: string, val: "benar" | "salah") => {
    setQ3Answers((prev) => ({ ...prev, [stId]: val }));
  };

  const handleGoToCountdown = () => {
    if (!allSimDone) return;
    setStage("countdown");
  };

  const handleFinalConfirm = () => {
    if (secondsLeft > 0 || !isAgreed || isEnteringCBT) return;
    setIsEnteringCBT(true);
    onConfirmStart();
  };

  if (stage === "countdown") {
    const progressRatio = Math.min(
      1,
      Math.max(0, (CONFIRM_WAIT_SECONDS - secondsLeft) / CONFIRM_WAIT_SECONDS)
    );
    const canStartExam = secondsLeft === 0 && isAgreed && !isEnteringCBT;

    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-center px-3 sm:px-4 py-5">
        <div className="w-full max-w-lg mx-auto bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden">
          {/* Header */}
          <div className="bg-emerald-600 px-5 py-5 sm:px-6 sm:py-6 text-white">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-bold uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5" />
                Tahap 2/2 • Konfirmasi Ikut Ujian
              </span>
              <span className="text-[11px] font-mono font-bold bg-black/20 px-2 py-0.5 rounded-md">
                {secondsLeft > 0 ? `${secondsLeft}s` : "Siap"}
              </span>
            </div>
            <h1 className="text-base sm:text-xl font-black uppercase tracking-tight leading-snug">
              {roomTitle}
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
            {/* Banner Countdown 30s (Antrean & Sinkronisasi Ringan Server) */}
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 sm:p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-9 w-9 rounded-xl bg-emerald-600 text-white font-mono font-black text-sm flex items-center justify-center shrink-0 tabular-nums">
                    {secondsLeft}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-emerald-950 dark:text-emerald-100 leading-tight">
                      {secondsLeft > 0
                        ? "Sinkronisasi Kesiapan Ruang Ujian..."
                        : "Ruang Ujian Siap Dimulai"}
                    </p>
                    <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 mt-0.5 leading-snug">
                      {secondsLeft > 0
                        ? `Mohon tunggu ${secondsLeft} detik untuk konfirmasi keikutsertaan dan pemerataan akses server.`
                        : "Jeda konfirmasi selesai. Centang persetujuan dan klik Mulai Ujian."}
                    </p>
                  </div>
                </div>
              </div>

              <div className="h-1.5 w-full rounded-full bg-emerald-200/70 dark:bg-emerald-900/60 overflow-hidden">
                <div
                  className="h-full w-full bg-emerald-600 dark:bg-emerald-400 origin-left transition-transform duration-300 ease-linear"
                  style={{ transform: `scaleX(${progressRatio})` }}
                />
              </div>
            </div>

            {/* Ringkasan Peserta & Aturan */}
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
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 p-3 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Durasi & Batas
                  </p>
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100 mt-0.5 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    {duration} Menit
                  </p>
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-1 mt-0.5">
                    <ShieldAlert className="w-3 h-3 shrink-0" />
                    Maks {cheatLimit}x pelanggaran
                  </p>
                </div>
              </div>
            </div>

            {/* Syarat Singkat */}
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Ketentuan Pelaksanaan
              </p>
              <ul className="space-y-1.5 leading-relaxed">
                <li className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>Kerjakan ujian dalam mode layar penuh dan dilarang berpindah tab/aplikasi.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>Waktu ujian ({duration} menit) baru mulai berjalan saat Anda menekan tombol mulai di bawah.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>Jawaban tersimpan otomatis di perangkat maupun server secara berkala.</span>
                </li>
              </ul>
            </div>

            {/* Checkbox Pakta Konfirmasi */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isAgreed}
                onChange={(e) => setIsAgreed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
              />
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 leading-snug">
                Saya menyatakan siap mengikuti ujian dengan jujur dan mematuhi seluruh tata tertib.
              </span>
            </label>

            {/* CTA Buttons */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={handleFinalConfirm}
                disabled={!canStartExam}
                className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-black uppercase tracking-wider text-xs shadow-md transition-colors disabled:opacity-45 disabled:pointer-events-none flex items-center justify-center gap-2 cursor-pointer"
              >
                {secondsLeft > 0 ? (
                  <>
                    <Clock className="w-4 h-4" />
                    <span>Tunggu {secondsLeft} Detik Untuk Memulai...</span>
                  </>
                ) : isEnteringCBT ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Membuka Lembar Ujian...</span>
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
                  onClick={() => setStage("simulation")}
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
    );
  }

  // Stage 1: Simulasi 3 Soal (Lokal, 0 DB calls)
  const activeSim = ALL_SIM_STEPS[simIndex];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-center px-3 sm:px-4 py-5">
      <div className="w-full max-w-xl mx-auto bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden">
        {/* Top Bar */}
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 bg-slate-900 dark:bg-slate-950 text-white border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Tahap 1/2 • Simulasi Uji Coba TKA</span>
            </div>
            <p className="text-xs sm:text-sm font-bold truncate text-white mt-0.5">
              {roomTitle} {subjectName ? `• ${subjectName}` : ""}
            </p>
          </div>

          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-bold text-slate-200 shrink-0">
            <HelpCircle className="w-3.5 h-3.5 text-emerald-400" />
            Soal {simIndex + 1} / 3
          </span>
        </div>

        <div className="p-4 sm:p-6 space-y-4">
          {/* Banner Non-Scored Warmup Info */}
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 px-3.5 py-2.5 flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="text-[11px] sm:text-xs font-medium text-amber-900 dark:text-amber-200 leading-relaxed">
              Jawab <strong>3 soal simulasi singkat</strong> ini untuk uji coba tampilan soal sebelum menunggu konfirmasi 30 detik.{" "}
              <span className="font-semibold">Tidak memengaruhi nilai & waktu ujian belum berjalan.</span>
            </p>
          </div>

          {/* Stepper Pills */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {ALL_SIM_STEPS.map((step, idx) => {
                const isActive = idx === simIndex;
                const isDone = doneFlags[idx];
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setSimIndex(idx)}
                    className={cn(
                      "h-8 px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition-colors cursor-pointer",
                      isActive
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : isDone
                        ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                        : "bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700"
                    )}
                  >
                    {isDone && !isActive ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : null}
                    <span>Simulasi {idx + 1}</span>
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] font-semibold text-slate-400 hidden xs:inline">
              {answeredTotal}/3 Terjawab
            </span>
          </div>

          {/* Question Body */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 p-4 sm:p-5 space-y-4">
            <div className="space-y-1.5">
              <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold uppercase tracking-wider">
                {activeSim.typeLabel}
              </span>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-relaxed">
                {activeSim.title}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                {activeSim.hint}
              </p>
            </div>

            {/* Q1: Pilihan Ganda */}
            {activeSim.id === "q1" && (
              <div className="space-y-2">
                {SIM_Q1.options.map((opt) => {
                  const selected = q1Answer === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setQ1Answer(opt.key)}
                      className={cn(
                        "w-full text-left p-3 rounded-xl border flex items-center gap-3 transition-colors cursor-pointer",
                        selected
                          ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-950 dark:text-emerald-100"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-emerald-300 dark:hover:border-emerald-700"
                      )}
                    >
                      <span
                        className={cn(
                          "w-7 h-7 rounded-lg font-black text-xs uppercase flex items-center justify-center shrink-0",
                          selected
                            ? "bg-emerald-600 text-white"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                        )}
                      >
                        {opt.key}
                      </span>
                      <span className="text-xs sm:text-sm font-medium flex-1">
                        {opt.label}
                      </span>
                      {selected && (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Q2: PG Kompleks */}
            {activeSim.id === "q2" && (
              <div className="space-y-2">
                {SIM_Q2.options.map((opt) => {
                  const selected = q2Answers.includes(opt.key);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => toggleQ2Option(opt.key)}
                      className={cn(
                        "w-full text-left p-3 rounded-xl border flex items-start gap-3 transition-colors cursor-pointer",
                        selected
                          ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-950 dark:text-emerald-100"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-emerald-300 dark:hover:border-emerald-700"
                      )}
                    >
                      <span
                        className={cn(
                          "w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5",
                          selected
                            ? "bg-emerald-600 border-emerald-600 text-white"
                            : "bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-600"
                        )}
                      >
                        {selected && <Check className="w-3.5 h-3.5" />}
                      </span>
                      <span className="text-xs sm:text-sm font-medium flex-1 leading-snug">
                        {opt.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Q3: Benar / Salah Matriks */}
            {activeSim.id === "q3" && (
              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
                      <th className="py-2.5 px-3 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        Pernyataan
                      </th>
                      <th className="w-16 sm:w-20 py-2.5 px-1.5 text-center text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                        Benar
                      </th>
                      <th className="w-16 sm:w-20 py-2.5 px-1.5 text-center text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                        Salah
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {SIM_Q3.statements.map((st, idx) => {
                      const chosen = q3Answers[st.id];
                      return (
                        <tr key={st.id}>
                          <td className="py-2.5 px-3 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                            <span className="font-bold text-slate-400 mr-1.5">
                              {idx + 1}.
                            </span>
                            {st.text}
                          </td>
                          <td className="py-2 px-1.5 text-center align-middle">
                            <button
                              type="button"
                              onClick={() => setQ3Choice(st.id, "benar")}
                              className={cn(
                                "px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer",
                                chosen === "benar"
                                  ? "bg-emerald-600 border-emerald-600 text-white"
                                  : "bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-500 hover:border-emerald-400"
                              )}
                            >
                              Benar
                            </button>
                          </td>
                          <td className="py-2 px-1.5 text-center align-middle">
                            <button
                              type="button"
                              onClick={() => setQ3Choice(st.id, "salah")}
                              className={cn(
                                "px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer",
                                chosen === "salah"
                                  ? "bg-rose-600 border-rose-600 text-white"
                                  : "bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-500 hover:border-rose-400"
                              )}
                            >
                              Salah
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Footer Navigation */}
          <div className="flex items-center justify-between gap-2 pt-1">
            {simIndex === 0 ? (
              <button
                type="button"
                onClick={onCancel}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Batal</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSimIndex((i) => Math.max(0, i - 1))}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Sebelumnya</span>
              </button>
            )}

            {simIndex < 2 ? (
              <button
                type="button"
                onClick={() => setSimIndex((i) => Math.min(2, i + 1))}
                className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>Berikutnya</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleGoToCountdown}
                disabled={!allSimDone}
                className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:pointer-events-none text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>
                  {allSimDone
                    ? "Lanjut Konfirmasi (30s)"
                    : `Jawab Semua Soal (${answeredTotal}/3)`}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ExamWarmupFlow;
