import { isEqual } from "../../lib/deepEqual";
import { isShortAnswerMatch } from "../../lib/gradingCore";
import { safeSetItem } from "../../lib/syncManager";
import ExamWarmupFlow from "./ExamWarmupFlow";
import {
  loadWarmupState,
  saveWarmupState,
  clearWarmupState,
  getActiveRoomFallbackKey,
  getCheatLeftModeKey,
  getCheatReloadSessionKey,
  getSebTabSessionKey,
  detectNavigationType,
  getNavigationOriginMs,
  isRefreshDeparture,
  isIosSafeExamBrowser,
  type CBTWarmupState,
} from "../../lib/cbtWarmup";
import { getCheatMeta } from "../../lib/attemptMetrics";
import {
  CBT_MOBILE_FOOTER_CLASS,
  CBT_SHELL_CLASS,
  useCBTViewportLayout,
} from "../../hooks/useCBTViewportLayout";
import React, { useEffect, useState, useCallback, useRef } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { useParams, useNavigate } from "react-router-dom";
import { App } from "@capacitor/app";

const CHEAT_SINGLE_PENALTY_MS = 4800;
const CHEAT_SHORT_PEEK_MIN_MS = 1200;
const CHEAT_SHORT_PEEK_BUDGET_MS = 10000;
const CHEAT_MAX_PERSISTED_AGE_MS = 12 * 60 * 60 * 1000;
// Di iOS SEB, membuka menu SEB atau overlay sistem iOS (Control Center, notifikasi)
// dapat memicu blur/visibility hidden singkat persis seperti pindah aplikasi, padahal
// siswa tidak pernah meninggalkan SEB. Ketidakhadiran di bawah batas ini di iOS SEB
// dianggap interaksi SEB/sistem: tidak kena penalti dan tidak masuk anggaran intip.
const IOS_SEB_GRACE_MS = 15000;

const getCheatLeftStorageKey = (attId: string) => `cbt_left_at_${attId}`;
const getCheatShortPeekStorageKey = (attId: string) => `cbt_short_peeks_${attId}`;

const CheatAlert = registerPlugin<any>("CheatAlert");
import { MathText } from "../../components/ui/MathText";
import { SmartImage } from "../../components/ui/smart-image";
import { useStudentAuth } from "../../context/StudentAuthContext";
import { useTenant } from "../../context/TenantContext";
import { Button } from "../../components/ui/button";
import { Skeleton } from "../../components/ui/skeleton";
import { ThemeToggle } from "../../components/ui/theme-toggle";
import { useTheme } from "../../context/ThemeContext";
import { Sun, Moon, Monitor } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "../../components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "../../components/ui/dialog";
import { StudentProfileDialog } from "../../components/dialogs/StudentProfileDialog";
import {
  AlertCircle,
  Clock,
  CheckCircle2,
  Flag,
  Bookmark,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  Maximize2,
  ArrowRight,
  HelpCircle,
  GripVertical,
  ShieldAlert,
  User,
  FileText,
  Cloud,
  CloudOff,
  RefreshCcw,
  Wifi,
  WifiOff,
  ZoomIn,
  ZoomOut,
  Check,
  Square,
  Zap,
  Activity,
  Lock
} from "lucide-react";

const GamepadIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="6" y1="12" x2="10" y2="12" />
    <line x1="8" y1="10" x2="8" y2="14" />
    <line x1="15" y1="13" x2="15.01" y2="13" />
    <line x1="18" y1="11" x2="18.01" y2="11" />
    <rect x="2" y="6" width="20" height="12" rx="2" />
  </svg>
);
import { QuestionRenderer, getQuestionStatus } from "../../components/cbt/QuestionRenderer";
import { useNetworkStatus } from "../../lib/network";
import { syncPendingDataLocked } from "../../lib/syncManager";
import { getOnlineFlag, syncJitter } from "../../lib/network";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel
} from "../../components/ui/dropdown-menu";
import { motion, AnimatePresence, Reorder } from "framer-motion";

interface Question {
  id: string;
  type?: "pilihan_ganda" | "pilihan_ganda_kompleks" | "menjodohkan" | "benar_salah" | "isian_singkat" | "uraian" | "urutkan" | "drag_drop" | "klasifikasi" | "hotspot" | "isian_rumpang" | "matriks";
  text: string;
  imageUrl?: string;
  groupId?: string;
  groupText?: string;
  choices?: Record<string, { text: string; imageUrl?: string; isCorrect?: boolean }>;
  pairs?: Array<{ id: string; left: string; right: string }>;
  answerKey?: string;
  items?: Array<{ id: string; text: string; imageUrl?: string }>;
  statements?: Array<{ id: string; text: string; imageUrl?: string; answer?: string }>;
  columns?: Array<{ id: string; text: string }>;
  categories?: Array<{ id: string; text: string }>;
  blanks?: Array<{ id: string; caseSensitive?: boolean }>;
  rumpangText?: string;
  hotspotImageUrl?: string;
  hotspotMode?: string;
  shuffleStatements?: boolean;
}


interface ExamAttempt {
  id: string;
  status: "ongoing" | "submitted" | "LOCKED" | "finished";
  cheatCount: number;
  score?: number;
  correct?: number;
  total?: number;
  extraCheatLimit?: number;
  startTime?: string | number;
  start_time?: string | number;
  created?: string;
  isOnline?: boolean;
  overrides?: Record<string, boolean>;
  answers?: Record<string, any>;
  lastHeartbeat?: string;
  startedAt?: string;
}

const isFuzzyMatch = (studentAns: any, correctKey: string) => {
  if (typeof studentAns !== "string" || !correctKey) return false;
  const sAns = studentAns.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  const cKey = correctKey.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (sAns === cKey) return true;
  if (!sAns || !cKey) return false;
  if (cKey.length < 3) return sAns === cKey;
  const distance = (a: string, b: string) => {
    const matrix = Array(b.length + 1).fill(null).map(() => Array(a.length + 1).fill(null));
    for (let i = 0; i <= a.length; i++) matrix[0][i] = i;
    for (let j = 0; j <= b.length; j++) matrix[j][0] = j;
    for (let j = 1; j <= b.length; j++) {
      for (let i = 1; i <= a.length; i++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        matrix[j][i] = Math.min(matrix[j][i - 1] + 1, matrix[j - 1][i] + 1, matrix[j - 1][i - 1] + cost);
      }
    }
    return matrix[b.length][a.length];
  };
  const dist = distance(sAns, cKey);
  const maxAllowed = cKey.length > 8 ? 2 : (cKey.length >= 4 ? 1 : 0);
  return dist <= maxAllowed;
};

// Image Zoom Overlay with pinch-to-zoom and button controls
const ImageZoomOverlay = ({ src, onClose }: { src: string; onClose: () => void }) => {
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [lastPinchDist, setLastPinchDist] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleZoomIn = (e: React.MouseEvent) => {
    e.stopPropagation();
    setScale(prev => Math.min(prev + 0.5, 5));
  };

  const handleZoomOut = (e: React.MouseEvent) => {
    e.stopPropagation();
    setScale(prev => {
      const newScale = Math.max(prev - 0.5, 1);
      if (newScale === 1) setPosition({ x: 0, y: 0 });
      return newScale;
    });
  };

  const handleReset = (e: React.MouseEvent) => {
    e.stopPropagation();
    setScale(1);
    setPosition({ x: 0, y: 0 });
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (scale > 1) {
      setScale(1);
      setPosition({ x: 0, y: 0 });
    } else {
      setScale(2.5);
    }
  };

  // Mouse drag for panning
  const handleMouseDown = (e: React.MouseEvent) => {
    if (scale <= 1) return;
    e.preventDefault();
    setIsDragging(true);
    setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || scale <= 1) return;
    setPosition({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  // Touch events for pinch-to-zoom and drag
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      setLastPinchDist(dist);
    } else if (e.touches.length === 1 && scale > 1) {
      setIsDragging(true);
      setDragStart({ x: e.touches[0].clientX - position.x, y: e.touches[0].clientY - position.y });
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && lastPinchDist !== null) {
      e.preventDefault();
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const delta = dist - lastPinchDist;
      setScale(prev => Math.min(Math.max(prev + delta * 0.01, 1), 5));
      setLastPinchDist(dist);
    } else if (e.touches.length === 1 && isDragging && scale > 1) {
      setPosition({ x: e.touches[0].clientX - dragStart.x, y: e.touches[0].clientY - dragStart.y });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) setLastPinchDist(null);
    setIsDragging(false);
    if (scale <= 1) setPosition({ x: 0, y: 0 });
  };

  // Wheel zoom
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.2 : 0.2;
    setScale(prev => {
      const newScale = Math.min(Math.max(prev + delta, 1), 5);
      if (newScale === 1) setPosition({ x: 0, y: 0 });
      return newScale;
    });
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[9999] bg-black/90 flex items-center justify-center animate-in fade-in duration-150"
      onClick={onClose}
      onWheel={handleWheel}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Close button */}
      <button
        onClick={onClose}
        className="absolute top-4 right-4 z-10 w-10 h-10 rounded-full bg-white/10 backdrop-blur-sm flex items-center justify-center text-white hover:bg-white/20 transition-colors"
      >
        <X className="w-5 h-5" />
      </button>

      {/* Zoom controls */}
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 bg-white/10 backdrop-blur-sm rounded-full px-3 py-2">
        <button
          onClick={handleZoomOut}
          disabled={scale <= 1}
          className="w-8 h-8 rounded-full flex items-center justify-center text-white hover:bg-white/20 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          onClick={handleReset}
          className="px-2 py-1 text-xs font-bold text-white/80 hover:text-white transition-colors min-w-[3rem] text-center"
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          onClick={handleZoomIn}
          disabled={scale >= 5}
          className="w-8 h-8 rounded-full flex items-center justify-center text-white hover:bg-white/20 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
      </div>

      {/* Hint text */}
      {scale === 1 && (
        <p className="absolute top-4 left-1/2 -translate-x-1/2 z-10 text-white/50 text-xs font-medium">
          Double-tap atau scroll untuk zoom
        </p>
      )}

      {/* Image */}
      <div
        className="relative flex items-center justify-center"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onDoubleClick={handleDoubleClick}
        style={{ cursor: scale > 1 ? (isDragging ? 'grabbing' : 'grab') : 'default', touchAction: 'none', overflow: 'visible' }}
      >
        <img
          src={src}
          className="max-w-[95vw] max-h-[95vh] object-contain rounded-2xl shadow-2xl border border-white/10 select-none"
          alt="Preview"
          draggable={false}
          onContextMenu={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
          onAuxClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          style={{
            transform: `translate(${position.x}px, ${position.y}px) scale(${scale})`,
            transition: isDragging ? 'none' : 'transform 0.2s ease-out',
            userSelect: 'none',
            WebkitUserDrag: 'none',
            WebkitTouchCallout: 'none',
          } as React.CSSProperties}
        />
      </div>
    </div>
  );
};

// Kunci meta di dalam objek answers — bukan jawaban soal, jangan dihitung
// sebagai progres. Daftar ini sama dengan yang dikecualikan kolom MONITORING.
const ANSWER_META_KEYS = ["__meta", "__order__", "__activeQuestionId__", "__delta", "__overrides__", "__choices__"];
const countAnsweredAnswers = (all: Record<string, any> | null | undefined): number =>
  Object.keys(all || {}).filter(k => !ANSWER_META_KEYS.includes(k)).length;

const formatStudentName = (name?: string) => {
  if (!name) return "";
  const parts = name.trim().split(/\s+/);
  return parts[0];
};

const CBTPage = () => {
  const { roomId: paramRoomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const { pb, terminology } = useTenant();
  const { student, logoutStudent, isKicked } = useStudentAuth();
  const { theme, setTheme } = useTheme();

  const [roomId, setRoomId] = useState<string | null>(null);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const isOnline = useNetworkStatus();

  const cbtLayout = useCBTViewportLayout();

  // ── MERGE JAWABAN PER-SOAL (anti-timpa) ────────────────────────────────
  // MASALAH: `update({answers: u})` mengganti SELURUH objek answers. Jika dua
  // perangkat menulis (HP lama belum ter-kick, atau sesi lanjut di HP lain),
  // device yang menulis belakangan akan MENGHAPUS jawaban device lain.
  // SOLUSI: gabungkan per questionId; jika bentrok, ambil yang lebih baru
  // berdasarkan stempel waktu __ts per soal.
  const mergeAnswers = useCallback((serverAns: any, localAns: any) => {
    const srv = (serverAns && typeof serverAns === "object") ? serverAns : {};
    const loc = (localAns && typeof localAns === "object") ? localAns : {};
    const out: Record<string, any> = { ...srv };

    for (const qid of Object.keys(loc)) {
      if (qid === "__meta" || qid === "__order__" || qid === "__choices__"
          || qid === "__items__" || qid === "__match__") {
        continue; // metadata ditangani terpisah di bawah
      }
      const lVal = loc[qid];
      const sVal = srv[qid];

      if (sVal === undefined || sVal === null || sVal === "") {
        out[qid] = lVal;                      // soal belum dijawab di server
        continue;
      }
      if (lVal === undefined || lVal === null || lVal === "") {
        continue;                             // jangan hapus jawaban server
      }

      // Keduanya ada -> bandingkan stempel waktu (fallback: jawaban lokal menang
      // karena siswa mengerjakan di perangkat ini sekarang)
      const lTs = (typeof lVal === "object" && lVal !== null) ? (lVal.__ts || 0) : 0;
      const sTs = (typeof sVal === "object" && sVal !== null) ? (sVal.__ts || 0) : 0;

      if (lTs >= sTs) out[qid] = lVal;
    }

    // Metadata: gabungkan __meta secara aman agar baseline/unlock dari pengawas
    // tidak pernah tertimpa cache localStorage siswa yang lebih lama.
    if (loc.__meta !== undefined || srv.__meta !== undefined) {
      const srvMeta = (typeof srv.__meta === "object" && srv.__meta) ? srv.__meta : {};
      const locMeta = (typeof loc.__meta === "object" && loc.__meta) ? loc.__meta : {};
      const mergedMeta: Record<string, any> = { ...srvMeta, ...locMeta };
      const srvBaseline = Number((srvMeta as any).cheatBaseline) || 0;
      const locBaseline = Number((locMeta as any).cheatBaseline) || 0;
      if (srvBaseline > 0 || locBaseline > 0) {
        mergedMeta.cheatBaseline = Math.max(srvBaseline, locBaseline);
      }
      const srvUnlocks = Number((srvMeta as any).unlockCount) || 0;
      const locUnlocks = Number((locMeta as any).unlockCount) || 0;
      if (srvUnlocks > 0 || locUnlocks > 0) {
        mergedMeta.unlockCount = Math.max(srvUnlocks, locUnlocks);
      }
      out.__meta = mergedMeta;
    }

    for (const mk of ["__order__", "__choices__", "__items__", "__match__"]) {
      if (loc[mk] !== undefined) out[mk] = loc[mk];
      else if (srv[mk] !== undefined && out[mk] === undefined) out[mk] = srv[mk];
    }

    return out;
  }, []);


  const [warmupState, setWarmupState] = useState<CBTWarmupState | null>(null);

  useEffect(() => {
    if (paramRoomId) {
      sessionStorage.setItem("activeCBTRoomId", paramRoomId);
      if (student?.id) {
        try {
          localStorage.setItem(getActiveRoomFallbackKey(student.id), paramRoomId);
        } catch {
          // Ignore storage quota issues
        }
      }
      setWarmupState(loadWarmupState(student?.id, paramRoomId));
      setRoomId(paramRoomId);
      navigate("/cbt", { replace: true });
    } else {
      const saved =
        sessionStorage.getItem("activeCBTRoomId") ||
        (student?.id ? localStorage.getItem(getActiveRoomFallbackKey(student.id)) : null);
      if (saved) {
        sessionStorage.setItem("activeCBTRoomId", saved);
        setWarmupState(loadWarmupState(student?.id, saved));
        setRoomId(saved);
      } else {
        navigate("/", { replace: true });
      }
    }
  }, [paramRoomId, student?.id, navigate]);

  useEffect(() => {
    if (!student?.id || !roomId) return;
    setWarmupState(loadWarmupState(student.id, roomId));
  }, [student?.id, roomId]);

  const isInWarmup = Boolean(warmupState && warmupState.stage !== "done");

  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [attempt, setAttempt] = useState<ExamAttempt | null>(null);

  const [roomData, setRoomData] = useState<any>(null);
  const [timeLeft, setTimeLeft] = useState<number>(0);
  const [submitUnlockRemainingSec, setSubmitUnlockRemainingSec] = useState<number>(0);
  const [isExamOver, setIsExamOver] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(!!document.fullscreenElement);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isSessionExpiredModalOpen, setIsSessionExpiredModalOpen] = useState(false);
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [canFullscreen] = useState(() => !!document.documentElement.requestFullscreen);
  const [isExamBrowser] = useState(
    () =>
      /mosaexambro|exambrowser|exambro|safeexambrowser|\bseb\//i.test(navigator.userAgent) ||
      Boolean(typeof window !== "undefined" && (window as any).SafeExamBrowser)
  );

  const [isNavModalOpen, setIsNavModalOpen] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [isCheatWarningOpen, setIsCheatWarningOpen] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const [gimmickTimer, setGimmickTimer] = useState<number>(0);
  const [targetIndex, setTargetIndex] = useState<number | null>(null);
  const [isAdminFinishedModalOpen, setIsAdminFinishedModalOpen] = useState(false);
  const [isErrorModalOpen, setIsErrorModalOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [loadingMessage, setLoadingMessage] = useState("Menyiapkan lembar ujian...");
  const [isGameModeBlocked, setIsGameModeBlocked] = useState(false);
  const [isLargeRoom, setIsLargeRoom] = useState(false);

  const [penaltyCountdown, setPenaltyCountdown] = useState<number | null>(null);
  const [shortPeekNotice, setShortPeekNotice] = useState<{ accumulatedMs: number } | null>(null);
  const penaltyCountdownIntervalRef = useRef<any>(null);
  const shortPeekNoticeTimerRef = useRef<any>(null);
  const saveTimeoutRef = useRef<any>(null);
  const answerCountRef = useRef(0);
  const pendingAnswersRef = useRef<Record<string, any>>({});
  // Timer terpisah untuk sync progress ringan (answeredCount) — tidak saling clear dengan batch answers
  const progressTimeoutRef = useRef<any>(null);
  // Throttle progress sync mode batch: waktu kirim terakhir + attempt pemiliknya,
  // agar progress terkirim paling sering 1x per 30 detik per siswa
  const lastProgressSyncAtRef = useRef<number>(0);
  const lastProgressAttemptRef = useRef<string | null>(null);
  // Akumulasi delta jawaban small-room: cegah jawaban cepat beruntun hilang saat debounce di-reset
  const pendingSmallRef = useRef<Record<string, any>>({});
  const cheatTimerRef = useRef<any>(null);
  const lastLeftTimeRef = useRef<number | null>(null);
  const orientationChangeRef = useRef<boolean>(false);
  const isIndexRestored = useRef(false);
  const isCreatingRef = useRef(false);
  const isSubmittingRef = useRef(false);
  const lastWriteTimeRef = useRef<number>(0);
  const answersRef = useRef<Record<string, any>>({});
  const isNavigatingOrReloadingRef = useRef<boolean>(false);
  const isExplicitTerminalExitRef = useRef<boolean>(false);
  const isConfirmedRef = useRef<boolean>(false);
  const isLockedRef = useRef<boolean>(false);
  const isExamOverRef = useRef<boolean>(false);
  const isKickedRef = useRef<boolean>(false);

  useEffect(() => { isConfirmedRef.current = isConfirmed; }, [isConfirmed]);
  useEffect(() => { isLockedRef.current = isLocked; }, [isLocked]);
  useEffect(() => { isExamOverRef.current = isExamOver; }, [isExamOver]);
  useEffect(() => { isKickedRef.current = isKicked; }, [isKicked]);

  const clearCheatTracking = useCallback((attId?: string | null) => {
    lastLeftTimeRef.current = null;
    setShortPeekNotice(null);
    if (shortPeekNoticeTimerRef.current) {
      clearTimeout(shortPeekNoticeTimerRef.current);
      shortPeekNoticeTimerRef.current = null;
    }
    if (attId) {
      try {
        localStorage.removeItem(getCheatLeftStorageKey(attId));
        localStorage.removeItem(getCheatLeftModeKey(attId));
        localStorage.removeItem(getCheatShortPeekStorageKey(attId));
        sessionStorage.removeItem(getCheatReloadSessionKey(attId));
      } catch {}
    }
  }, []);

  // Aktifkan kunci layar (Screen Pinning / Kiosk) saat ujian aktif & deteksi Game Mode
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    try { CheatAlert.enableLockMode(); } catch (err) {}
    try { CheatAlert.stopAlarm(); } catch (err) {}

    // Cek Game Mode pada native Android
    const checkGameMode = async () => {
      try {
        const res = await (CheatAlert as any).checkGameMode();
        if (res?.isGameMode) {
          setIsGameModeBlocked(true);
        }
      } catch (e) {}
    };
    checkGameMode();

    const handleGameModeDetected = () => {
      setIsGameModeBlocked(true);
    };
    window.addEventListener("appGameModeDetected", handleGameModeDetected);

    return () => {
      window.removeEventListener("appGameModeDetected", handleGameModeDetected);
      const nextPath = window.location.pathname;
      if (!nextPath.startsWith("/cbt")) {
        if (Capacitor.isNativePlatform()) {
          try { CheatAlert.unlockScreen(); } catch (err) {}
          try { CheatAlert.stopAlarm(); } catch (err) {}
        }
      }
    };
  }, []);

  // Cegah tombol back Capacitor saat di halaman CBT
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const backSub = App.addListener("backButton", () => {
      // Abaikan total tombol back perangkat saat di lembar ujian CBT
    });
    return () => {
      backSub.then((l) => l.remove());
    };
  }, []);


  // Jika siswa terdeteksi double login (isKicked), segera tutup semua modal lembar ujian & hentikan penalti
  useEffect(() => {
    if (isKicked) {
      isExplicitTerminalExitRef.current = true;
      clearCheatTracking(attemptRef.current?.id);
      setIsResetModalOpen(false);
      setIsSessionExpiredModalOpen(false);
      setIsCheatWarningOpen(false);
      setIsSubmitModalOpen(false);
      setIsNavModalOpen(false);
      setIsAdminFinishedModalOpen(false);
      setIsErrorModalOpen(false);
      setPenaltyCountdown(null);
      if (cheatTimerRef.current) {
        clearTimeout(cheatTimerRef.current);
        cheatTimerRef.current = null;
      }
      if (penaltyCountdownIntervalRef.current) {
        clearInterval(penaltyCountdownIntervalRef.current);
        penaltyCountdownIntervalRef.current = null;
      }
      if (Capacitor.isNativePlatform()) {
        try { CheatAlert.unlockScreen(); } catch (_) {}
        try { CheatAlert.stopAlarm(); } catch (_) {}
      }
    }
  }, [isKicked]);

  // 🛡️ Enhanced Screen Wake Lock (WakeLock API + Video Hack)
  useEffect(() => {
    let wakeLock: any = null;
    let videoEl: HTMLVideoElement | null = null;

    const requestWakeLock = async () => {
      // 1. Try modern WakeLock API
      if ('wakeLock' in navigator) {
        try {
          wakeLock = await (navigator as any).wakeLock.request('screen');
        } catch (err: any) { }
      }

      // 2. Video Hack Fallback (Works on many mobile browsers)
      if (!videoEl) {
        videoEl = document.createElement('video');
        videoEl.setAttribute('playsinline', '');
        videoEl.setAttribute('muted', '');
        videoEl.loop = true;
        videoEl.style.position = 'fixed';
        videoEl.style.top = '0';
        videoEl.style.width = '1px';
        videoEl.style.height = '1px';
        videoEl.style.opacity = '0.01';
        videoEl.style.pointerEvents = 'none';
        videoEl.src = 'data:video/mp4;base64,AAAAHGZ0eXBtcDQyAAAAAG1wNDJpc29tYXZjMQAAAZptb292AAAAbG12aGQAAAAA36Yl/N+mJf8AAAPoAAAAUAAEAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAABidHJhazAAAAZcdGtoZAAAAAPfpiX836Yl/AAAAAEAAAAAAAAAUAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAGBtZGlhAAAAIG1kaGQAAAAA36Yl/N+mJf8AAAPoAAAAUABVWEHAAAAAAAtWhuZGxyAAAAAAAAAAB2aWRlAAAAAAAAAAAAAAAAVmlkZW9IYW5kbGVyAAAAAVxtaW5mAAAAEHZtbmhkAAAAAQAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAURzdGJsAAAAL3N0c2QAAAAAAAAAAQAAAB9hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAgACAAAAAkAAABidm9jYwAAAABhdmNDAVQAKv/hABhnVEAq/4C0YIu6u6uX9AAAAAMAAQAAAwAeDBlYm6u7u7urq7u7ur6AAAQAIAAAIAAAAEhzdHRzAAAAAAAAAAEAAAABAAAfQAAAADRzdHNjAAAAAAAAAAEAAAABAAAAAQAAAAEAAAAcc3RzegAAAAAAAAAAAAAAAQAAABAAAAAUc3RjbwAAAAAAAAABAAAAUAAAAGJ1ZHRhAAAAWm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXIAAAAAAAAAAAAAAAAAAAAAAAAALWlsc3QAAAAjqXRvbwAAABtkYXRhAAAAAQAAAABMYXZmNTkuMjcuMTAw';
        document.body.appendChild(videoEl);
      }

      videoEl.play().catch(() => { });
    };

    if (!loading && !isExamOver) {
      requestWakeLock();
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        requestWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (wakeLock) wakeLock.release().catch(() => { });
      if (videoEl) {
        videoEl.pause();
        videoEl.parentNode?.removeChild(videoEl);
      }
    };
  }, [loading, isExamOver]);

  const [choicesOrder, setChoicesOrder] = useState<Record<string, string[]>>({});
  const [itemsOrder, setItemsOrder] = useState<Record<string, string[]>>({});
  const [matchingOptions, setMatchingOptions] = useState<Record<string, string[]>>({});
  const [klasifikasiOrder, setKlasifikasiOrder] = useState<Record<string, string[]>>({});
  const [draggingOption, setDraggingOption] = useState<string | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<string | null>(null);
  const [flaggedQuestions, setFlaggedQuestions] = useState<Record<string, boolean>>({});
  const [fontSize, setFontSize] = useState(() => {
    const saved = localStorage.getItem('cbt_font_size');
    return saved ? parseFloat(saved) : 1.0;
  });

  // Save fontSize to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem('cbt_font_size', fontSize.toString());
  }, [fontSize]);

  const increaseFontSize = () => {
    setFontSize(prev => Math.min(prev + 0.1, 1.5)); // Max 1.5x
  };

  const decreaseFontSize = () => {
    setFontSize(prev => Math.max(prev - 0.1, 0.8)); // Min 0.8x
  };

  const resetFontSize = () => {
    setFontSize(1.0);
  };

  const parseSafeDate = (d: any) => {
    if (!d) return null;
    const date = new Date(d);
    return isNaN(date.getTime()) ? null : date;
  };

  const computeSubmitUnlockRemainingSec = (attObj: any, roomObj: any, examOverFlag = false): number => {
    if (examOverFlag) return 0;
    const winMin = Number(roomObj?.submit_window) || 0;
    if (winMin <= 0 || !attObj) return 0;
    const st = parseSafeDate(attObj.startTime || attObj.startedAt || attObj.created);
    if (!st) return 0;
    const unlockAt = st.getTime() + winMin * 60000;
    const remaining = Math.ceil((unlockAt - Date.now()) / 1000);
    return remaining > 0 ? remaining : 0;
  };

  const formatCountdownMMSS = (sec: number) => {
    const safeSec = Math.max(0, Math.floor(sec));
    const mins = Math.floor(safeSec / 60);
    const secs = safeSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  const toggleFlag = (qId: string) => {
    const p = `${student?.nisn}_${roomId}`;
    setFlaggedQuestions(prev => {
      const u = { ...prev, [qId]: !prev[qId] };
      sessionStorage.setItem(`flags_${p}`, JSON.stringify(u));
      return u;
    });
  };

  const safeUpdateAttempt = async (attId: string, data: any) => {
    setIsSyncing(true);
    setSyncError(false);

    // Backup locally
    if (student && roomId) {
      if (data.answers) {
        safeSetItem(`offline_answers_${student.id}_${roomId}`, JSON.stringify(data.answers));
      }
      const currentLocal = localStorage.getItem(`local_attempt_${student.id}_${roomId}`);
      let updatedAtt = attempt || (currentLocal ? JSON.parse(currentLocal) : {});
      updatedAtt = { ...updatedAtt, ...data };
      safeSetItem(`local_attempt_${student.id}_${roomId}`, JSON.stringify(updatedAtt));
    }

    if (!isOnline) {
      setSyncError(true);
      setIsSyncing(false);
      safeSetItem(`pending_sync_${student?.id}_${roomId}`, "true");
      return null;
    }

    const startTime = Date.now();
    if (!pb) return null;
    try {
      // Sertakan sessionToken agar server dapat MENOLAK tulisan dari sesi
      // yang sudah tidak aktif (double login). Hook: pb_hooks/security_fix.pb.js
      const sid = sessionStorage.getItem("student_session_id")
               || localStorage.getItem("student_session_id") || "";
      const payload = sid ? Object.assign({}, data, { sessionToken: sid }) : data;

      const res = await pb.collection("attempts").update(attId, payload);
      localStorage.removeItem(`pending_sync_${student?.id}_${roomId}`);
      lastWriteTimeRef.current = Date.now();
      return res;
    } catch (err: any) {
      setSyncError(true);
      safeSetItem(`pending_sync_${student?.id}_${roomId}`, "true");
      throw err;
    } finally {
      const elapsed = Date.now() - startTime;
      if (elapsed < 800) await new Promise(r => setTimeout(r, 800 - elapsed));
      setIsSyncing(false);
    }
  };

  const syncAllLocalData = useCallback(async () => {
    if (!isOnline || !student?.id) return;
    try {
      await syncPendingDataLocked(pb!, student.id);
      setSyncError(false);
    } catch (e) {
      setSyncError(true);
    }
  }, [isOnline, student?.id]);

  useEffect(() => {
    if (!isOnline) return;

    // JITTER: sebar waktu sinkronisasi 1–30 detik secara acak.
    // Tanpa ini, seluruh perangkat yang jaringan-nya pulih bersamaan akan
    // mengirim antrean pada detik yang sama -> retry storm -> SQLite terkunci.
    const delay = syncJitter(1000, 30000);
    const timer = setTimeout(() => {
      syncAllLocalData();
    }, delay);

    return () => clearTimeout(timer);
  }, [isOnline, syncAllLocalData]);

  const handleAnswerSelect = (questionId: string, value: any) => {
    const currentAttempt = attemptRef.current || attempt;
    if (isExamOver || isLocked || !currentAttempt) return;
    setAnswers(p => {
      const curMeta = (p as any)?.__meta || {};
      // Nomor revisi jawaban: naik +1 tiap ada perubahan jawaban.
      // Dipakai hook server untuk menolak tulisan basi (stale write) yang tiba
      // terlambat, mis. autosave in-flight yang mendarat setelah request submit.
      const prevRev = Number((curMeta as any)?.rev) || 0;
      const u = {
        ...p,
        [questionId]: value,
        __activeQuestionId__: questionId,
        __meta: {
          ...curMeta,
          rev: prevRev + 1,
          activeQuestionId: questionId,
          activeQuestionIndex: currentQuestionIndex,
          lastAnsweredAt: new Date().toISOString(),
        }
      };
      answersRef.current = u;

      // 1. SIMPAN KE HP INSTAN (0 DETIK) - tidak berubah
      if (student && roomId) {
        safeSetItem(`offline_answers_${student.id}_${roomId}`, JSON.stringify(u));
      }

      // 2. BACKUP KE SERVER - dynamic berdasarkan ukuran room
      if (isLargeRoom) {
        // LARGE ROOM (>1000 siswa): batch setiap 10 jawaban untuk full answers
        answerCountRef.current += 1;
        pendingAnswersRef.current[questionId] = value;
        // Simpan juga meta terbaru
        pendingAnswersRef.current.__meta = (u as any)?.__meta || {};
        pendingAnswersRef.current.__activeQuestionId__ = questionId;

        if (answerCountRef.current % 10 === 0) {
          // Sync semua pending answers ke server
          const pendingToSync = { ...pendingAnswersRef.current };
          pendingAnswersRef.current = {};
          setIsSyncing(true);
          safeUpdateAttempt(currentAttempt.id, {
            answers: {
              ...pendingToSync,
              __delta: true,
            },
            isOnline: getOnlineFlag(),
            lastHeartbeat: new Date().toISOString()
          }).catch((err: any) => {
            if (isKicked) return;
            if (err?.status === 404) {
              sessionStorage.removeItem("activeCBTRoomId");
              setIsSubmitModalOpen(false);
              setIsResetModalOpen(true);
            } else if (err?.status === 403) {
              setIsSubmitModalOpen(false);
              setIsSessionExpiredModalOpen(true);
            } else if (err?.status === 409) {
              // Attempt sudah dikunci server (auto-finish): hentikan sesi
              // agar siswa tidak terus menjawab ke attempt yang tertutup.
              setIsExamOver(true);
            }
          });
        }

        // JALUR RINGAN (realtime monitoring): kirim answeredCount saja.
        // Timer terpisah — tidak saling clear dengan batch answers di atas.
        // Debounce 4 detik menggabungkan jawaban beruntun, DITAMBAH throttle
        // keras: maksimal 1 kiriman per 30 detik per siswa. Tanpa throttle,
        // pada pace rapat debounce lolos setelah hampir tiap jawaban dan
        // progress sync membanjiri jalur tulis server (terbukti jenuh pada
        // load test 5.000 siswa, 30 Nov 2026). Bila debounce jatuh di dalam
        // jendela throttle, kiriman dijadwalkan ulang ke sisa jendela
        // (trailing) agar hitungan terbaru tetap terkirim.
        if (progressTimeoutRef.current) clearTimeout(progressTimeoutRef.current);
        const scheduleProgressSync = (delay: number) => {
          progressTimeoutRef.current = setTimeout(() => {
            if (lastProgressAttemptRef.current !== currentAttempt.id) {
              lastProgressAttemptRef.current = currentAttempt.id;
              lastProgressSyncAtRef.current = 0;
            }
            const elapsed = Date.now() - lastProgressSyncAtRef.current;
            if (elapsed < 30000) {
              scheduleProgressSync(30000 - elapsed + syncJitter(250, 1250));
              return;
            }
            lastProgressSyncAtRef.current = Date.now();
            const count = countAnsweredAnswers(answersRef.current);
            safeUpdateAttempt(currentAttempt.id, {
              answeredCount: count,
              isOnline: getOnlineFlag(),
              lastHeartbeat: new Date().toISOString()
            }).catch(() => { /* progress sync gagal: diabaikan, batch answers tetap jalan */ });
          }, delay);
        };
        scheduleProgressSync(syncJitter(4000, 5000));
      } else {
        // SMALL ROOM (≤1000 siswa): debounce 4 detik + jitter 0-1 detik (sebar beban).
        // Perubahan diakumulasi dulu: hanya kirim delta jawaban yang berubah sejak
        // sync terakhir (bukan full answers), agar jawaban cepat beruntun tidak hilang
        // saat timer debounce di-reset.
        pendingSmallRef.current[questionId] = value;
        pendingSmallRef.current.__meta = (u as any)?.__meta || {};
        pendingSmallRef.current.__activeQuestionId__ = questionId;
        if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = setTimeout(() => {
          const toSync = { ...pendingSmallRef.current };
          pendingSmallRef.current = {};
          setIsSyncing(true);
          safeUpdateAttempt(currentAttempt.id, {
            // Delta update: kirim hanya jawaban yang berubah + meta, server merge
            answers: {
              ...toSync,
              __delta: true,
            },
            // Progres monitoring ikut di payload yang sama (tanpa request
            // tambahan) — tanpa ini kolom MONITORING selalu 0 di ruang kecil.
            answeredCount: countAnsweredAnswers(answersRef.current),
            isOnline: getOnlineFlag(),
            lastHeartbeat: new Date().toISOString()
          }).catch((err: any) => {
            if (isKicked) return;
            if (err?.status === 404) {
              // Jika attempt sudah dihapus/reset oleh admin
              sessionStorage.removeItem("activeCBTRoomId");
              setIsSubmitModalOpen(false);
              setIsResetModalOpen(true);
            } else if (err?.status === 403) {
              // Sesi token expired atau invalid
              setIsSubmitModalOpen(false);
              setIsSessionExpiredModalOpen(true);
            } else if (err?.status === 409) {
              // Attempt sudah dikunci server (auto-finish): hentikan sesi
              // agar siswa tidak terus menjawab ke attempt yang tertutup.
              setIsExamOver(true);
            }
          });
        }, syncJitter(4000, 5000)); // Debounce 4 detik + jitter 0-1 detik (sebar beban, cegah thundering herd)
      }
      return u;
    });
  };

  const isEssayQuestion = (q: Question | undefined) => {
    const t = q?.type || "pilihan_ganda";
    return t === "uraian";
  };

  const isQuestionAnswered = useCallback((qId: string) => {
    const q = questions.find(item => item.id === qId);
    if (!q) return false;
    return getQuestionStatus(q, answers[qId]).isComplete;
  }, [questions, answers]);

  const isQuestionPartiallyAnswered = useCallback((qId: string) => {
    const q = questions.find(item => item.id === qId);
    if (!q) return false;
    return getQuestionStatus(q, answers[qId]).isPartiallyAnswered;
  }, [questions, answers]);

  const goToQuestion = (index: number) => {
    if (index === currentQuestionIndex) return;
    // Blokir navigasi ke soal essay jika objektif belum semua dijawab
    const targetQ = questions[index];
    if (isEssayQuestion(targetQ)) {
      const objQs = questions.filter(q => !isEssayQuestion(q));
      const allObjDone = objQs.every(q => isQuestionAnswered(q.id));
      if (!allObjDone) return; // diam saja — tombol essay sudah disembunyikan di UI
    }
    setTargetIndex(null); setCurrentQuestionIndex(index);
    sessionStorage.setItem(`currentIndex_${student?.nisn}_${roomId}`, index.toString());

    if (targetQ?.id && (attemptRef.current?.id || attempt?.id)) {
      setAnswers(p => {
        const curMeta = (p as any)?.__meta || {};
        const u = {
          ...p,
          __activeQuestionId__: targetQ.id,
          __meta: {
            ...curMeta,
            activeQuestionId: targetQ.id,
            activeQuestionIndex: index,
          }
        };
        answersRef.current = u;
        return u;
      });
    }
  };

  const handleNextClick = () => {
    if (currentQuestionIndex < questions.length - 1) {
      const nextQ = questions[currentQuestionIndex + 1];
      // Jika soal berikutnya essay tapi objektif belum selesai, skip diam
      if (isEssayQuestion(nextQ)) {
        const objQs = questions.filter(q2 => !isEssayQuestion(q2));
        const allObjDone = objQs.every(q2 => isQuestionAnswered(q2.id));
        if (!allObjDone) return;
      }
      goToQuestion(currentQuestionIndex + 1);
    }
  };

  const handleNavClick = (idx: number) => {
    goToQuestion(idx);
    setIsNavModalOpen(false);
  };

  useEffect(() => {
    const handleFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  const goFullscreen = () => {
    try {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => { });
      }
    } catch (e) { }
  };

  const loadExamData = useCallback(async () => {
    if (!student || !roomId || !pb) return;
    const pendingWarmup = loadWarmupState(student.id, roomId);
    if (pendingWarmup && pendingWarmup.stage !== "done") {
      setWarmupState(pendingWarmup);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const rData = await pb.collection("exam_rooms").getOne(roomId, { expand: "examId,examId.subjectId,examId.teacherId" });
      if (rData.status === "archive" || rData.isActive === false) throw new Error("Nonaktif/Arsip");

      const ex = rData.expand?.examId;
      setRoomData({ ...rData, examTitle: rData.room_name || ex?.title || "CBT", subject: ex?.expand?.subjectId?.name || "Ujian", teacherName: ex?.expand?.teacherId?.name || "-" });

      // Hitung total siswa aktif di SELURUH tenant untuk dynamic autosave: >1000 = batch mode.
      // Ambang 1000 dipilih cari aman (keputusan pemilik 2026-11-21): load test 2C/2GB
      // membuktikan mode per-jawaban nyaman sampai 1000 siswa bahkan pada pace ekstrem
      // 10 menit; durasi ujian nyata >= 40 menit lajunya jauh lebih rendah.
      // Sengaja per-tenant (bukan per-room): 8 room x 500 siswa tetap 4000 write konkuren ke 1 DB SQLite.
      try {
        const activeAttempts = await pb.collection("attempts").getFullList({
          filter: 'status="ongoing"',
          fields: "id"
        });
        setIsLargeRoom(activeAttempts.length > 1000);
      } catch (e) {
        setIsLargeRoom(false);
      }

      const qRecord = await pb.collection("questions").getFullList({ filter: `examId = "${rData.examId}"`, sort: "order,created" });
      const loaded: Question[] = qRecord.map(q => {
        const tM: any = { "multiple_choice": "pilihan_ganda", "complex_multiple_choice": "pilihan_ganda_kompleks", "complex_choice": "pilihan_ganda_kompleks", "short_answer": "isian_singkat", "essay": "uraian", "matching": "menjodohkan", "ordering": "urutkan", "sequence": "urutkan", "true_false": "benar_salah", "drag_drop": "drag_drop", "klasifikasi": "klasifikasi", "hotspot": "hotspot", "isian_rumpang": "isian_rumpang", "matriks": "matriks", "pilihan_ganda": "pilihan_ganda", "pilihan_ganda_kompleks": "pilihan_ganda_kompleks", "isian_singkat": "isian_singkat", "uraian": "uraian", "menjodohkan": "menjodohkan", "urutkan": "urutkan", "benar_salah": "benar_salah" };

        let qImg = q.imageUrl || "";
        if (qImg && !qImg.startsWith('http') && !qImg.startsWith('data:')) {
          qImg = pb.files.getUrl(q, qImg);
        }

        // Parse options (might be string from PocketBase)
        let rawOptions = q.options || {};
        if (typeof rawOptions === 'string') {
          try { rawOptions = JSON.parse(rawOptions); } catch (e) { rawOptions = {}; }
        }

        const mappedType = tM[q.field || q.type] || "pilihan_ganda";

        // For choice-based types, options IS the choices object {a:{...}, b:{...}}
        // For menjodohkan, options = {pairs: [...]}
        // For urutkan/drag_drop, options = {items: [...]}
        // For benar_salah, options = {statements: [...]}
        let choices: any = {};
        let pairs: any = undefined;
        let items: any = undefined;
        let statements: any = undefined;
        let columns: any = undefined;
        let blanks: any = undefined;
        let rumpangText: string = "";
        let hotspotImageUrl: string = "";
        let hotspotMode: string = "any";

        if (mappedType === "menjodohkan") {
          pairs = rawOptions.pairs || [];
        } else if (mappedType === "urutkan" || mappedType === "drag_drop") {
          items = rawOptions.items || [];
        } else if (mappedType === "benar_salah") {
          statements = (rawOptions.statements || []).map((st: any) => {
            const rawImg = st?.imageUrl || st?.image_url || "";
            const resolvedImg = rawImg && !rawImg.startsWith("http") && !rawImg.startsWith("data:")
              ? pb.files.getUrl(q, rawImg)
              : rawImg;
            return resolvedImg ? { ...st, imageUrl: resolvedImg } : st;
          });
          // Fallback jika format legacy (hanya punya pilihan a dan b)
          if ((!statements || statements.length === 0) && (rawOptions.a || rawOptions.b)) {
            choices = { ...rawOptions };
          }
        } else if (mappedType === "matriks") {
          statements = rawOptions.statements || [];
          columns = rawOptions.columns || [];
        } else if (mappedType === "klasifikasi") {
          statements = rawOptions.statements || [];
          columns = rawOptions.categories || [];
        } else if (mappedType === "isian_rumpang") {
          blanks = rawOptions.blanks || [];
          rumpangText = rawOptions.text || "";
        } else if (mappedType === "hotspot") {
          hotspotImageUrl = rawOptions.imageUrl || "";
          hotspotMode = rawOptions.mode || "any";
        } else {
          // Choice-based types: options = {a: {text, isCorrect, imageUrl}, b: {...}, ...}
          choices = { ...rawOptions };
          Object.keys(choices).forEach(id => {
            if (choices[id] && typeof choices[id] === 'object' && choices[id].imageUrl && !choices[id].imageUrl.startsWith('http') && !choices[id].imageUrl.startsWith('data:')) {
              choices[id].imageUrl = pb.files.getUrl(q, choices[id].imageUrl);
            }
          });
        }

        return { id: q.id, type: mappedType, text: q.text, imageUrl: qImg, groupId: q.groupId, groupText: q.groupText, choices, pairs, items, statements, columns, blanks, rumpangText, hotspotImageUrl, hotspotMode, shuffleStatements: rawOptions.shuffleStatements !== false, answerKey: q.answerKey || q.correctAnswer };
      });

      const pr = `${student.nisn}_${roomId}`;
      const localAnswers = localStorage.getItem(`offline_answers_${student.id}_${roomId}`);
      const localAttData = localStorage.getItem(`local_attempt_${student.id}_${roomId}`);

      const isRandom = rData.randomize_questions !== false;
      const maxQ = Number(rData.max_questions) || 0;
      const curIds = loaded.map(q => q.id);

      // Helper pembuat acakan opsi & pasangan soal
      const generateChoicesAndItemOrders = () => {
        const nC: Record<string, string[]> = {};
        const nI: Record<string, string[]> = {};
        const nM: Record<string, string[]> = {};
        const nK: Record<string, string[]> = {};

        loaded.forEach((q: any) => {
          if (q.choices) {
            const k = Object.keys(q.choices);
            if (isRandom) {
              for (let i = k.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [k[i], k[j]] = [k[j], k[i]];
              }
            }
            nC[q.id] = k;
          }
          if (q.items && (q.type === "urutkan" || q.type === "drag_drop")) {
            const ids = q.items.map((it: any) => it.id);
            if (isRandom) {
              for (let i = ids.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [ids[i], ids[j]] = [ids[j], ids[i]];
              }
            }
            nI[q.id] = ids;
          }
          if (q.pairs && q.type === "menjodohkan") {
            const rO = Array.from(new Set((q.pairs as any[]).map(p => p.right)));
            if (isRandom) {
              for (let i = rO.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [rO[i], rO[j]] = [rO[j], rO[i]];
              }
            }
            nM[q.id] = rO as string[];
          }
          if (q.statements && q.type === "klasifikasi" && q.shuffleStatements !== false) {
            const sIds = q.statements.map((s: any) => s.id);
            if (isRandom) {
              for (let i = sIds.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [sIds[i], sIds[j]] = [sIds[j], sIds[i]];
              }
            }
            nK[q.id] = sIds;
          }
        });
        return { nC, nI, nM, nK };
      };

      // Helper pengacak cluster kelompok literasi
      const clusterShuffle = (list: string[]): string[] => {
        const g: Record<string, string[]> = {};
        const s: string[] = [];
        list.forEach(id => {
          const q = loaded.find(x => x.id === id);
          if (q?.groupId) {
            if (!g[q.groupId]) g[q.groupId] = [];
            g[q.groupId].push(id);
          } else {
            s.push(id);
          }
        });
        const col: (string | string[])[] = [...s, ...Object.values(g)];
        for (let i = col.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [col[i], col[j]] = [col[j], col[i]];
        }
        return col.flat();
      };

      // Helper penentu urutan soal
      const generateQuestionOrder = (): string[] => {
        let poolIds = curIds;
        if (maxQ > 0 && maxQ < curIds.length) {
          if (isRandom) {
            const groups: Record<string, string[]> = {};
            const singles: string[] = [];
            loaded.forEach(q => {
              if (q.groupId) {
                if (!groups[q.groupId]) groups[q.groupId] = [];
                groups[q.groupId].push(q.id);
              } else {
                singles.push(q.id);
              }
            });
            const units: string[][] = [...Object.values(groups), ...singles.map(id => [id])];
            for (let i = units.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1));
              [units[i], units[j]] = [units[j], units[i]];
            }
            const selectedIds: string[] = [];
            for (const u of units) {
              if (selectedIds.length + u.length <= maxQ || selectedIds.length === 0) {
                selectedIds.push(...u);
              } else if (selectedIds.length < maxQ) {
                const rem = maxQ - selectedIds.length;
                selectedIds.push(...u.slice(0, rem));
              }
              if (selectedIds.length >= maxQ) break;
            }
            poolIds = selectedIds;
          } else {
            poolIds = curIds.slice(0, maxQ);
          }
        }

        const obj = poolIds.filter(id => { const q = loaded.find(x => x.id === id); return q?.type !== "uraian"; });
        const es = poolIds.filter(id => { const q = loaded.find(x => x.id === id); return q?.type === "uraian"; });

        let ord: string[] = [];
        if (isRandom) {
          ord = [...clusterShuffle(obj), ...es];
        } else {
          ord = [...obj, ...es];
        }
        return Array.from(new Set(ord));
      };

      let att: any = null;
      let order: string[] = [];

      // Resilience Retry Helper dengan Exponential Backoff & Jitter
      // Mencegah error 'database is locked' / 500 saat antrean transaksi SQLite padat
      const retryWithBackoff = async <T,>(fn: () => Promise<T>, maxRetries = 3, baseDelay = 600): Promise<T> => {
        let attemptNum = 0;
        while (true) {
          try {
            return await fn();
          } catch (err: any) {
            attemptNum++;
            if (attemptNum > maxRetries) throw err;
            const jitterMs = Math.floor(Math.random() * 400);
            const delay = Math.min(baseDelay * Math.pow(1.5, attemptNum) + jitterMs, 6000);
            console.warn(`[CBT Start] SQLite busy/timeout, retry ke-${attemptNum} dalam ${delay}ms...`, err?.message || err);
            await new Promise(r => setTimeout(r, delay));
          }
        }
      };

      try {
        const existingAttempts = await retryWithBackoff(() =>
          pb.collection("attempts").getFullList({
            filter: `studentId = "${student.id}" && examRoomId = "${roomId}"`,
            sort: "-created"
          })
        );

        if (existingAttempts.length > 0) {
          // ==============================================
          // KASUS 1: SISWA MELANJUTKAN UJIAN (RESUME/RELOAD)
          // ==============================================
          att = existingAttempts[0];
          const status = att.status || (att as any).status;
          if (status === "finished" || status === "submitted") {
            isExplicitTerminalExitRef.current = true;
            clearCheatTracking(att.id);
            sessionStorage.removeItem("activeCBTRoomId");
            const pr = `${student.nisn}_${roomId}`;
            sessionStorage.removeItem(`order_${pr}`);
            sessionStorage.removeItem(`currentIndex_${pr}`);
            window.location.href = "/exam";
            return;
          }
          if (status === "LOCKED") {
            clearCheatTracking(att.id);
            setIsLocked(true);
            sessionStorage.removeItem("activeCBTRoomId");
          }

          let mergedAnswers = att.answers || {};
          let hasNewLocalAnswers = false;

          if (localAnswers) {
            try {
              const parsedLocal = JSON.parse(localAnswers);
              for (const [k, v] of Object.entries(parsedLocal)) {
                if (k.startsWith("__")) continue;
                if (JSON.stringify(v) !== JSON.stringify(mergedAnswers[k])) {
                  hasNewLocalAnswers = true;
                  break;
                }
              }
              // MERGE per-soal: jangan `spread` mentah — spread akan menghapus
              // jawaban yang hanya ada di server (mis. dari perangkat lain).
              mergedAnswers = mergeAnswers(mergedAnswers, parsedLocal);
            } catch (e) { }
          }
          setAnswers(mergedAnswers);
          answersRef.current = mergedAnswers;

          // HANYA update ke server jika benar-benar ada perbedaan jawaban lokal yang belum tersinkron
          // Mengeliminasi penumpukan write jika siswa sekadar refresh halaman
          if (hasNewLocalAnswers) {
            // DEDUP realtime: cegah write balik akibat event realtime sendiri,
            // dan cegah menimpa jawaban dari perangkat lain.
            const srvAns = (att?.answers && typeof att.answers === "object") ? att.answers : {};
            const toSend = mergeAnswers(srvAns, mergedAnswers);
            if (!isEqual(srvAns, toSend)) {
              safeUpdateAttempt(att.id, {
                answers: toSend,
                isOnline: getOnlineFlag(),
                lastHeartbeat: new Date().toISOString()
              });
            }
          }

          // Restore urutan soal dari att.answers atau sessionStorage
          let sO = sessionStorage.getItem(`order_${pr}`);
          if (!sO && att?.answers) {
            const fromAtt = (att.answers as any).__order__ || (att.answers as any)?.__meta?.questionOrder;
            if (Array.isArray(fromAtt) && fromAtt.length > 0) {
              sO = JSON.stringify(fromAtt);
            }
          }

          if (sO) {
            try {
              order = JSON.parse(sO).filter((id: string) => curIds.includes(id));
              order = Array.from(new Set(order));
              if (maxQ > 0 && order.length > maxQ) {
                order = order.slice(0, maxQ);
              } else if ((maxQ > 0 && order.length < maxQ) || (maxQ === 0 && order.length < curIds.length)) {
                const targetTotal = maxQ > 0 ? maxQ : curIds.length;
                const remaining = curIds.filter(id => !order.includes(id));
                if (isRandom) {
                  for (let i = remaining.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
                  }
                }
                const needed = targetTotal - order.length;
                order = [...order, ...remaining.slice(0, needed)];
              }
              const objOrder = order.filter(id => { const q = loaded.find(x => x.id === id); const t = q?.type || "pilihan_ganda"; return t !== "uraian"; });
              const essOrder = order.filter(id => { const q = loaded.find(x => x.id === id); const t = q?.type || "pilihan_ganda"; return t === "uraian"; });
              order = Array.from(new Set([...objOrder, ...essOrder]));
              sessionStorage.setItem(`order_${pr}`, JSON.stringify(order));
            } catch (e) { }
          }

          if (order.length === 0) {
            order = generateQuestionOrder();
            sessionStorage.setItem(`order_${pr}`, JSON.stringify(order));
          }

          // Sinkronkan __order__ ke server jika ada soal baru yang ditambahkan guru ke bank soal
          const dbOrder = (att?.answers as any)?.__order__ || (att?.answers as any)?.__meta?.questionOrder;
          if (Array.isArray(order) && order.length > 0 && (!Array.isArray(dbOrder) || order.length !== dbOrder.length)) {
            const updatedAnswers = {
              ...mergedAnswers,
              __order__: order,
              __meta: {
                ...((mergedAnswers as any)?.__meta || {}),
                questionOrder: order,
                totalQuestions: order.length,
              }
            };
            const srvAns2 = (att?.answers && typeof att.answers === "object") ? att.answers : {};
            const sendOrder = mergeAnswers(srvAns2, updatedAnswers);
            answersRef.current = sendOrder;
            setAnswers(sendOrder);
            if (!isEqual(srvAns2, sendOrder)) {
              safeUpdateAttempt(att.id, { answers: sendOrder, isOnline: getOnlineFlag(), lastHeartbeat: new Date().toISOString() });
            }
          }

          // Restore acakan opsi pilihan
          let sC = sessionStorage.getItem(`choices_${pr}`);
          let sI = sessionStorage.getItem(`items_${pr}`);
          let sM = sessionStorage.getItem(`match_${pr}`);
          let sK = sessionStorage.getItem(`klasifikasi_${pr}`);

          if (!sC && att?.answers?.__choices__) {
            try { sC = JSON.stringify(att.answers.__choices__); sessionStorage.setItem(`choices_${pr}`, sC); } catch (e) { }
          }
          if (!sI && att?.answers?.__items__) {
            try { sI = JSON.stringify(att.answers.__items__); sessionStorage.setItem(`items_${pr}`, sI); } catch (e) { }
          }
          if (!sM && att?.answers?.__match__) {
            try { sM = JSON.stringify(att.answers.__match__); sessionStorage.setItem(`match_${pr}`, sM); } catch (e) { }
          }
          if (!sK && att?.answers?.__klasifikasi__) {
            try { sK = JSON.stringify(att.answers.__klasifikasi__); sessionStorage.setItem(`klasifikasi_${pr}`, sK); } catch (e) { }
          }

          const nCRestored: Record<string, string[]> = {};
          const nIRestored: Record<string, string[]> = {};
          const nMRestored: Record<string, string[]> = {};
          const nKRestored: Record<string, string[]> = {};
          if (sC) try { Object.assign(nCRestored, JSON.parse(sC)); } catch (e) { }
          if (sI) try { Object.assign(nIRestored, JSON.parse(sI)); } catch (e) { }
          if (sM) try { Object.assign(nMRestored, JSON.parse(sM)); } catch (e) { }
          if (sK) try { Object.assign(nKRestored, JSON.parse(sK)); } catch (e) { }

          // Sinkronkan opsi menjodohkan / pilihan jika guru memperbarui butir soal saat ujian sudah berjalan
          let matchUpdated = false;
          let choicesUpdated = false;
          let itemsUpdated = false;
          let klasifikasiUpdated = false;

          const shuffleArr = <T,>(arr: T[]): T[] => {
            const copy = [...arr];
            if (isRandom) {
              for (let i = copy.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [copy[i], copy[j]] = [copy[j], copy[i]];
              }
            }
            return copy;
          };

          loaded.forEach((q: any) => {
            if (q.pairs && q.type === "menjodohkan") {
              const expectedRights = Array.from(new Set((q.pairs as any[]).map((p) => p.right)));
              const cachedRights = nMRestored[q.id];
              const isSameSet =
                Array.isArray(cachedRights) &&
                cachedRights.length === expectedRights.length &&
                expectedRights.every((r) => cachedRights.includes(r));
              if (!isSameSet) {
                nMRestored[q.id] = shuffleArr(expectedRights);
                matchUpdated = true;
              }
            }
            if (q.choices) {
              const expectedKeys = Object.keys(q.choices);
              const cachedKeys = nCRestored[q.id];
              if (!Array.isArray(cachedKeys) || cachedKeys.length !== expectedKeys.length || !expectedKeys.every((k) => cachedKeys.includes(k))) {
                nCRestored[q.id] = shuffleArr(expectedKeys);
                choicesUpdated = true;
              }
            }
            if (q.items && (q.type === "urutkan" || q.type === "drag_drop")) {
              const expectedItemIds = q.items.map((it: any) => it.id);
              const cachedItemIds = nIRestored[q.id];
              if (!Array.isArray(cachedItemIds) || cachedItemIds.length !== expectedItemIds.length || !expectedItemIds.every((id: string) => cachedItemIds.includes(id))) {
                nIRestored[q.id] = shuffleArr(expectedItemIds);
                itemsUpdated = true;
              }
            }
            if (q.statements && q.type === "klasifikasi" && q.shuffleStatements !== false) {
              const expectedStmtIds = q.statements.map((s: any) => s.id);
              const cachedStmtIds = nKRestored[q.id];
              if (!Array.isArray(cachedStmtIds) || cachedStmtIds.length !== expectedStmtIds.length || !expectedStmtIds.every((id: string) => cachedStmtIds.includes(id))) {
                nKRestored[q.id] = shuffleArr(expectedStmtIds);
                klasifikasiUpdated = true;
              }
            }
          });

          if (matchUpdated) { try { sessionStorage.setItem(`match_${pr}`, JSON.stringify(nMRestored)); } catch {} }
          if (choicesUpdated) { try { sessionStorage.setItem(`choices_${pr}`, JSON.stringify(nCRestored)); } catch {} }
          if (itemsUpdated) { try { sessionStorage.setItem(`items_${pr}`, JSON.stringify(nIRestored)); } catch {} }
          if (klasifikasiUpdated) { try { sessionStorage.setItem(`klasifikasi_${pr}`, JSON.stringify(nKRestored)); } catch {} }

          setChoicesOrder(nCRestored);
          setItemsOrder(nIRestored);
          setKlasifikasiOrder(nKRestored);
          setMatchingOptions(nMRestored);

        } else {
          // ==============================================
          // KASUS 2: SISWA PERTAMA KALI MULAI UJIAN (07:30)
          // ==============================================
          const roomEnd = parseSafeDate(rData.end_time);
          if (roomEnd && Date.now() > roomEnd.getTime()) {
            sessionStorage.removeItem("activeCBTRoomId");
            alert("Batas waktu akses ruang ujian ini telah berakhir.");
            window.location.href = "/exam";
            return;
          }

          if (isCreatingRef.current) return;
          isCreatingRef.current = true;

          try {
            // Bersihkan sisa sesi lama
            sessionStorage.removeItem(`flags_${pr}`);
            sessionStorage.removeItem(`order_${pr}`);
            sessionStorage.removeItem(`choices_${pr}`);
            sessionStorage.removeItem(`items_${pr}`);
            sessionStorage.removeItem(`match_${pr}`);
            sessionStorage.removeItem(`currentIndex_${pr}`);
            sessionStorage.removeItem(`confirmed_${pr}`);
            localStorage.removeItem(`offline_answers_${student.id}_${roomId}`);

            // 1. Hitung acakan opsi dan urutan soal SEBELUM create attempt
            setLoadingMessage("Mempersiapkan lembar soal...");
            const { nC, nI, nM, nK } = generateChoicesAndItemOrders();
            order = generateQuestionOrder();

            sessionStorage.setItem(`choices_${pr}`, JSON.stringify(nC));
            sessionStorage.setItem(`items_${pr}`, JSON.stringify(nI));
            sessionStorage.setItem(`match_${pr}`, JSON.stringify(nM));
            sessionStorage.setItem(`klasifikasi_${pr}`, JSON.stringify(nK));
            sessionStorage.setItem(`order_${pr}`, JSON.stringify(order));

            setChoicesOrder(nC);
            setItemsOrder(nI);
            setMatchingOptions(nM);
            setKlasifikasiOrder(nK);

            const initialAnswers = {
              __order__: order,
              __choices__: nC,
              __items__: nI,
              __match__: nM,
              __klasifikasi__: nK,
              __meta: {
                questionOrder: order,
                totalQuestions: order.length,
                startedAt: new Date().toISOString(),
              }
            };

            setAnswers(initialAnswers);
            answersRef.current = initialAnswers;

            // 2. STAGGERED JITTER DELAY (Mitigasi Thundering Herd)
            // Sebarkan pembuatan record attempt acak antara 200ms s.d 3800ms
            // agar 600 siswa tidak menembak SQLite pada milidetik yang sama
            setLoadingMessage("Menghubungkan ke ruang ujian...");
            const startJitter = Math.floor(Math.random() * 3600) + 200;
            await new Promise(r => setTimeout(r, startJitter));

            // 3. ATOMIC SINGLE-WRITE dengan Auto-Retry
            att = await retryWithBackoff(async () => {
              // Jalur cepat: endpoint native start-attempt (1 request ringan,
              // dedupe attempt ongoing dikerjakan server dalam 1 transaksi).
              try {
                const res: any = await pb.send("/api/student/start-attempt", {
                  method: "POST",
                  body: {
                    examRoomId: roomId,
                    answers: initialAnswers,
                    startedAt: new Date().toISOString()
                  }
                });
                if (res?.record) return res.record;
                throw new Error("start-attempt: respons tidak dikenal");
              } catch (nativeErr) {
                // Endpoint belum tersedia (tenant versi lama / server offline
                // yang gerbang lisensinya di jalur lama) -> jalur lama di bawah.
              }

              // Cek ulang untuk mencegah duplikasi jika double-click/multi-tab
              const secondCheck = await pb.collection("attempts").getFullList({
                filter: `studentId = "${student.id}" && examRoomId = "${roomId}"`
              });
              if (secondCheck.length > 0) return secondCheck[0];

              return await pb.collection("attempts").create({
                examRoomId: roomId,
                studentId: student.id,
                status: "ongoing",
                cheatCount: 0,
                answers: initialAnswers,
                startedAt: new Date().toISOString(),
                isOnline: getOnlineFlag(),
                lastHeartbeat: new Date().toISOString()
              });
            });
          } finally {
            isCreatingRef.current = false;
          }
        }
      } catch (err) {
        if (!isOnline && localAttData) {
          try {
            att = JSON.parse(localAttData);
            setAnswers(att.answers || {});
            answersRef.current = att.answers || {};
          } catch (e) { throw err; }
        } else {
          throw err;
        }
      }

      // Simpan attempt ke React state dan localStorage agar siswa bisa memilih jawaban
      if (att) {
        safeSetItem(`local_attempt_${student.id}_${roomId}`, JSON.stringify(att));
        setAttempt(att);
        attemptRef.current = att;
      }

      // Deduplicate order sebelum set state — cegah soal muncul 2x di questions
      const uniqueOrder = Array.from(new Set(order));
      const finalQuestions = uniqueOrder.map(id => loaded.find(x => x.id === id)).filter(x => !!x) as Question[];
      setQuestions(finalQuestions);
      const sIndexStored = sessionStorage.getItem(`currentIndex_${pr}`);
      if (sIndexStored && !isIndexRestored.current) {
        const idx = parseInt(sIndexStored, 10);
        if (idx >= 0 && idx < finalQuestions.length) {
          setCurrentQuestionIndex(idx);
        } else {
          setCurrentQuestionIndex(Math.max(0, finalQuestions.length - 1));
        }
      } else {
        setCurrentQuestionIndex(prev => prev >= finalQuestions.length ? Math.max(0, finalQuestions.length - 1) : prev);
      }
      isIndexRestored.current = true;

      const stD = parseSafeDate(att.startTime || att.startedAt || att.created) || new Date();
      const dur = (rData.duration || 60) * 60000;
      const targetEnd = new Date(stD.getTime() + dur);
      const diff = Math.floor((targetEnd.getTime() - Date.now()) / 1000);
      if (diff <= 0) setIsExamOver(true); setTimeLeft(Math.max(0, diff));
      setSubmitUnlockRemainingSec(computeSubmitUnlockRemainingSec(att, rData, diff <= 0));
      const sFlagStored = sessionStorage.getItem(`flags_${pr}`); if (sFlagStored) try { setFlaggedQuestions(JSON.parse(sFlagStored)); } catch (e) { }
      const attStatus = att?.status || (att as any)?.status;
      const hasPersistedLeave = !!(att?.id && localStorage.getItem(getCheatLeftStorageKey(att.id)));
      const sConfirmed = sessionStorage.getItem(`confirmed_${pr}`);
      const doneWarmup = loadWarmupState(student.id, roomId)?.stage === "done";
      if (sConfirmed === "true" || doneWarmup || (attStatus === "ongoing" && hasPersistedLeave)) {
        sessionStorage.setItem(`confirmed_${pr}`, "true");
        setIsConfirmed(true);
      }
    } catch (e) { console.error(e); } finally { setLoading(false); }
  }, [student?.id, student?.nisn, roomId, navigate, refreshTrigger]);

  useEffect(() => {
    if (!isInWarmup) {
      loadExamData();
    }
  }, [isInWarmup, loadExamData]);

  // Preload SEMUA gambar ujian (gambar utama soal, gambar pilihan, hotspot,
  // dan gambar inline di dalam teks soal/pilihan) segera setelah soal dimuat.
  // Gambar diunduh bertahap di latar belakang dan disimpan di cache browser,
  // sehingga saat siswa membuka soal mana pun gambarnya muncul seketika —
  // tidak lagi menunggu unduhan di tengah ujian. Urutan prioritas dimulai
  // dari soal yang sedang aktif.
  const preloadedImagesRef = useRef<HTMLImageElement[]>([]);
  useEffect(() => {
    if (!questions || questions.length === 0) return;
    const urls = new Set<string>();
    const collectFromHtml = (html?: string) => {
      if (!html) return;
      const re = /<img[^>]+src=["']([^"']+)["']/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(html)) !== null) urls.add(m[1]);
    };
    const ordered = [
      ...questions.slice(currentQuestionIndex),
      ...questions.slice(0, currentQuestionIndex),
    ];
    ordered.forEach((q) => {
      if (q.imageUrl) urls.add(q.imageUrl);
      if (q.hotspotImageUrl) urls.add(q.hotspotImageUrl);
      collectFromHtml(q.text);
      collectFromHtml(q.groupText);
      collectFromHtml(q.rumpangText);
      if (q.choices) {
        Object.values(q.choices).forEach((c) => {
          if (c?.imageUrl) urls.add(c.imageUrl);
          collectFromHtml(c?.text);
        });
      }
      if (q.items) {
        q.items.forEach((it) => {
          if (it?.imageUrl) urls.add(it.imageUrl);
          collectFromHtml(it?.text);
        });
      }
      if (q.pairs) {
        q.pairs.forEach((p) => {
          collectFromHtml(p?.left);
          collectFromHtml(p?.right);
        });
      }
      if (q.statements) {
        q.statements.forEach((s) => {
          if (s?.imageUrl) urls.add(s.imageUrl);
          collectFromHtml(s?.text);
        });
      }
    });
    const list = Array.from(urls).filter(
      (u) => u && (u.startsWith("http") || u.startsWith("/"))
    );
    if (list.length === 0) return;
    let cancelled = false;
    const timers: number[] = [];
    const BATCH = 6;
    for (let i = 0; i < list.length; i += BATCH) {
      const batch = list.slice(i, i + BATCH);
      const t = window.setTimeout(() => {
        if (cancelled) return;
        batch.forEach((u) => {
          const img = new Image();
          img.src = u;
          preloadedImagesRef.current.push(img);
        });
      }, 400 + Math.floor(i / BATCH) * 300);
      timers.push(t);
    }
    return () => {
      cancelled = true;
      timers.forEach((t) => clearTimeout(t));
    };
    // Hanya bergantung pada daftar soal; currentQuestionIndex dibaca sekali
    // sebagai titik awal prioritas saat effect pertama berjalan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questions]);

  // Keep latest state in refs to avoid resubscribing when they change
  const attemptRef = useRef(attempt);
  const roomDataRef = useRef(roomData);
  const isCheatWarningOpenRef = useRef(isCheatWarningOpen);

  useEffect(() => {
    attemptRef.current = attempt;
  }, [attempt]);

  useEffect(() => {
    roomDataRef.current = roomData;
  }, [roomData]);

  useEffect(() => {
    isCheatWarningOpenRef.current = isCheatWarningOpen;
  }, [isCheatWarningOpen]);

  useEffect(() => {
    if (!roomId || !attempt?.id || !pb) return;
    const pbClient = pb;   // FIX #6: alias stabil untuk dipakai di dalam closure
    const rId = roomId;
    const attId = attempt.id;

    // 1. Subscribe ke Room saja (Questions tidak perlu disubscribe during exam)
    const unsubRoom = pb.collection("exam_rooms").subscribe(rId, (e) => {
      if (e.action === "update") {
        setRoomData((prev: any) => ({ ...prev, ...e.record }));
        const isOff = e.record.isDisabled === true || e.record.status === "archive";
        if (isOff) {
          sessionStorage.removeItem("activeCBTRoomId");
          window.location.href = "/exam";
        }
      }
    });

    // 2. Subscribe ke Attempt
    const unsubAttempt = pb.collection("attempts").subscribe(attId, (e) => {
      if (e.action === "delete") {
        isExplicitTerminalExitRef.current = true;
        clearCheatTracking(attId);
        sessionStorage.removeItem("activeCBTRoomId");
        setIsSubmitModalOpen(false);
        setIsResetModalOpen(true);
        setTimeout(() => { window.location.href = "/"; }, 2500);
      }
      else if (e.action === "update") {
        const oldS = attemptRef.current?.status;
        const newS = (e.record as any).status;
        const srvMeta = (e.record as any)?.answers?.__meta;
        if (srvMeta && typeof srvMeta === "object" && answersRef.current && typeof answersRef.current === "object") {
          const curMeta = (answersRef.current as any).__meta || {};
          answersRef.current = {
            ...answersRef.current,
            __meta: {
              ...curMeta,
              ...srvMeta,
              cheatBaseline: Math.max(Number(curMeta.cheatBaseline) || 0, Number(srvMeta.cheatBaseline) || 0),
              unlockCount: Math.max(Number(curMeta.unlockCount) || 0, Number(srvMeta.unlockCount) || 0),
            },
          };
        }
        setAttempt(e.record as any);
        attemptRef.current = e.record as any;

        if (newS === "LOCKED") {
          clearCheatTracking(attId);
          setIsLocked(true);
          sessionStorage.removeItem("activeCBTRoomId");
        } else if (newS === "ongoing") {
          setIsLocked(false);
          localStorage.removeItem(`lock_time_${attId}`);
          if (oldS === "LOCKED") {
            isExplicitTerminalExitRef.current = true;
            clearCheatTracking(attId);
            sessionStorage.removeItem("activeCBTRoomId");
            window.location.href = "/";
          }
        } else if ((newS === "finished" || newS === "submitted") && !isSubmittingRef.current) {
          isExplicitTerminalExitRef.current = true;
          clearCheatTracking(attId);
          sessionStorage.removeItem("activeCBTRoomId");
          setIsAdminFinishedModalOpen(true);
        }
      }
    });

    // FIX #6: Tandai bahwa subscription ini masih "hidup". Dipakai untuk
    // mencegah race saat effect re-run cepat (mis. navigasi kilat).
    let cancelled = false;

    // FIX #6: Resync status attempt segera setelah subscribe terpasang.
    // Menutup celah event yang terlewat selama jendela unsubscribe.
    (async () => {
      try {
        const fresh = await pbClient.collection("attempts").getOne(attId);
        if (cancelled) return;
        setAttempt(fresh as any);
        const st = (fresh as any).status;
        if (st === "LOCKED") {
          clearCheatTracking(attId);
          setIsLocked(true);
        } else if (st === "finished" || st === "submitted") {
          isExplicitTerminalExitRef.current = true;
          clearCheatTracking(attId);
          if (!isSubmittingRef.current) setIsAdminFinishedModalOpen(true);
        }
      } catch { /* 404 ditangani oleh heartbeat */ }
    })();

    return () => {
      cancelled = true;
      // FIX #6: AWAIT unsubscribe sebelum effect berikutnya memasang
      // subscription baru. Tanpa await, unsub yang telat bisa membunuh
      // subscription BARU -> device berhenti menerima perintah pengawas.
      Promise.allSettled([
        Promise.resolve(unsubRoom).then(u => u && u()),
        Promise.resolve(unsubAttempt).then(u => u && u()),
      ]);
    };
  }, [roomId, attempt?.id, pb, navigate]);

  useEffect(() => {
    if (!attempt || !roomData) return;
    setSubmitUnlockRemainingSec(computeSubmitUnlockRemainingSec(attempt, roomData, isExamOver));
  }, [attempt?.startTime, attempt?.startedAt, attempt?.created, roomData?.submit_window, isExamOver]);

  useEffect(() => {
    if (loading || isExamOver || !roomData || !attempt) return;
    const timer = setInterval(() => {
      const st = parseSafeDate(attempt.startTime || attempt.startedAt || attempt.created) || new Date();
      const dur = (roomData.duration || 60) * 60000;
      const targetEnd = new Date(st.getTime() + dur);
      const d = Math.floor((targetEnd.getTime() - Date.now()) / 1000);
      if (d <= 0) {
        clearInterval(timer);
        setTimeLeft(0);
        setSubmitUnlockRemainingSec(0);
        setIsExamOver(true);
      } else {
        setTimeLeft(d);
        setSubmitUnlockRemainingSec(computeSubmitUnlockRemainingSec(attempt, roomData, false));
      }
    }, 1000);
    const heartbeat = setInterval(async () => {
      if (attempt?.id && pb) {
        // Skip jika ada write sukses (seperti simpan jawaban) dalam 90 detik terakhir
        if (Date.now() - lastWriteTimeRef.current < 90000) {
          return;
        }
        try {
          await safeUpdateAttempt(attempt.id, { isOnline: getOnlineFlag(), lastHeartbeat: new Date().toISOString() });
        } catch (err: any) {
          if (isKicked) return;
          if (err?.status === 404) {
            // Jika 404 berarti sesi sudah dihapus/reset oleh admin
            isExplicitTerminalExitRef.current = true;
            clearCheatTracking(attempt.id);
            clearInterval(heartbeat);
            clearInterval(timer);
            sessionStorage.removeItem("activeCBTRoomId");
            if (student && roomId) {
              localStorage.removeItem(`offline_answers_${student.id}_${roomId}`);
              localStorage.removeItem(`local_attempt_${student.id}_${roomId}`);
              localStorage.removeItem(`pending_sync_${student.id}_${roomId}`);
              clearWarmupState(student.id, roomId);
            }
            setIsSubmitModalOpen(false);
            setIsResetModalOpen(true);
          } else if (err?.status === 403) {
            // Jika 403 berarti sesi token expired atau invalid
            isExplicitTerminalExitRef.current = true;
            clearCheatTracking(attempt.id);
            clearInterval(heartbeat);
            clearInterval(timer);
            setIsSubmitModalOpen(false);
            setIsSessionExpiredModalOpen(true);
          }
        }
      }
    }, 90000); // Heartbeat setiap 90 detik
    return () => { clearInterval(timer); clearInterval(heartbeat); };
  }, [loading, isExamOver, roomData, attempt]);

  useEffect(() => {
    try {
      window.dispatchEvent(new CustomEvent("app:examLockState", { detail: { locked: isLocked } }));
    } catch {}
    return () => {
      try {
        window.dispatchEvent(new CustomEvent("app:examLockState", { detail: { locked: false } }));
      } catch {}
    };
  }, [isLocked]);

  useEffect(() => {
    if (!attempt?.id || !isConfirmed || isLocked || isExamOver) return;
    const attId = attempt.id;
    const isIosSeB = isIosSafeExamBrowser();
    if (isIosSeB) {
      try {
        sessionStorage.setItem(getSebTabSessionKey(attId), "1");
      } catch {}
    }

    const cancelPenaltyCountdown = () => {
      if (cheatTimerRef.current) {
        clearTimeout(cheatTimerRef.current);
        cheatTimerRef.current = null;
      }
      if (penaltyCountdownIntervalRef.current) {
        clearInterval(penaltyCountdownIntervalRef.current);
        penaltyCountdownIntervalRef.current = null;
      }
      setPenaltyCountdown(null);
    };

    const persistDepartureTime = (mode: "leave" | "unload" = "leave") => {
      if (
        !isConfirmedRef.current ||
        isLockedRef.current ||
        isExamOverRef.current ||
        isKickedRef.current ||
        isSubmittingRef.current ||
        isExplicitTerminalExitRef.current
      ) {
        return;
      }
      const now = Date.now();
      if (!lastLeftTimeRef.current) {
        lastLeftTimeRef.current = now;
      }
      try {
        const key = getCheatLeftStorageKey(attId);
        const modeKey = getCheatLeftModeKey(attId);
        const existingRaw = localStorage.getItem(key);
        const existingTs = existingRaw ? parseInt(existingRaw, 10) || 0 : 0;

        if (!existingTs) {
          localStorage.setItem(key, String(lastLeftTimeRef.current));
          localStorage.setItem(modeKey, mode);
        } else if (mode === "unload" && (isIosSeB || now - existingTs <= 2000)) {
          // Blur/visibilitychange sebelum unload adalah bagian dari refresh halaman
          localStorage.setItem(modeKey, "unload");
        }
      } catch {}
    };

    const consumeDepartureTime = (): {
      ts: number;
      mode: string | null;
      reloadAt: number | null;
    } | null => {
      const memTs = lastLeftTimeRef.current;
      lastLeftTimeRef.current = null;
      let storedTs = 0;
      let mode: string | null = null;
      let reloadAt: number | null = null;
      try {
        const key = getCheatLeftStorageKey(attId);
        const modeKey = getCheatLeftModeKey(attId);
        const reloadKey = getCheatReloadSessionKey(attId);

        storedTs = parseInt(localStorage.getItem(key) || "0", 10) || 0;
        mode = localStorage.getItem(modeKey);
        const reloadRaw = parseInt(sessionStorage.getItem(reloadKey) || "0", 10) || 0;
        reloadAt = reloadRaw > 0 ? reloadRaw : null;

        localStorage.removeItem(key);
        localStorage.removeItem(modeKey);
        sessionStorage.removeItem(reloadKey);
      } catch {}
      const ts = memTs || storedTs;
      return ts > 0 ? { ts, mode, reloadAt } : null;
    };

    const triggerPenalty = async () => {
      if (
        isKickedRef.current ||
        isCheatWarningOpenRef.current ||
        isLockedRef.current ||
        isExamOverRef.current ||
        isNavigatingOrReloadingRef.current ||
        isSubmittingRef.current
      ) {
        return;
      }

      // Hentikan timer, countdown, dan bersihkan akumulasi keluar agar satu insiden tidak dihitung ganda
      cancelPenaltyCountdown();
      clearCheatTracking(attId);
      isCheatWarningOpenRef.current = true; // Kunci ref secara sinkron agar tidak di-override oleh event focus/visibility

      const currentAttempt = attemptRef.current || attempt;
      const currentCheat = currentAttempt?.cheatCount || 0;
      const newCount = currentCheat + 1;
      const currentRoom = roomDataRef.current || roomData;
      const limit = currentRoom?.cheat_limit || 3;
      const { active: activeCheatAfter } = getCheatMeta(
        { ...(currentAttempt || {}), cheatCount: newCount },
        answersRef.current
      );

      // 1. Alarm HANYA berbunyi saat penalti benar-benar dieksekusi (setelah lewat jeda 5 detik)
      try { CheatAlert.startAlarm(); } catch (err) { }

      // 2. Tampilkan dialog peringatan atau kunci seketika secara OPTIMISTIK
      const isNowLocked = activeCheatAfter > limit;
      setAttempt(prev => (prev ? { ...prev, cheatCount: newCount, status: isNowLocked ? "LOCKED" : prev.status } : prev));
      if (isNowLocked) {
        setIsLocked(true);
      } else {
        setIsCheatWarningOpen(true);
      }

      // 3. Sinkronisasikan ke PocketBase di background
      if (currentAttempt?.id) {
        try {
          const res = await safeUpdateAttempt(currentAttempt.id, {
            cheatCount: newCount,
            status: isNowLocked ? "LOCKED" : "ongoing"
          });
          if (res) {
            const nextAtt = {
              ...(res as any),
              answers: (res as any).answers ?? currentAttempt.answers,
            };
            setAttempt(nextAtt);
            attemptRef.current = nextAtt;
          }
        } catch (e) {
          console.warn("Sinkronisasi penalti ke server ditunda, data tersimpan offline", e);
        }
      }
    };

    const startPenaltyCountdown = () => {
      if (
        isKickedRef.current ||
        cheatTimerRef.current ||
        isCheatWarningOpenRef.current ||
        isLockedRef.current ||
        isExamOverRef.current ||
        isSubmittingRef.current
      ) {
        return;
      }

      setPenaltyCountdown(5);
      if (penaltyCountdownIntervalRef.current) clearInterval(penaltyCountdownIntervalRef.current);

      let secLeft = 5;
      penaltyCountdownIntervalRef.current = setInterval(() => {
        secLeft -= 1;
        if (secLeft <= 0) {
          if (penaltyCountdownIntervalRef.current) {
            clearInterval(penaltyCountdownIntervalRef.current);
            penaltyCountdownIntervalRef.current = null;
          }
          setPenaltyCountdown(null);
        } else {
          setPenaltyCountdown(secLeft);
        }
      }, 1000);

      cheatTimerRef.current = setTimeout(async () => {
        cancelPenaltyCountdown();
        // Sebelum eksekusi penalti, pastikan bukan karena layar sedang mati
        if (Capacitor.isNativePlatform()) {
          try {
            const screen = await (CheatAlert as any).getScreenState();
            if (screen?.isScreenOn === false || screen?.wasScreenOffRecently) {
              clearCheatTracking(attId);
              return;
            }
          } catch (_) {}
        }
        triggerPenalty();
      }, 5000);
    };

    const handleDeparture = async (ignoreOrientation = false) => {
      if (
        isKickedRef.current ||
        isNavigatingOrReloadingRef.current ||
        isCheatWarningOpenRef.current ||
        isLockedRef.current ||
        isSubmittingRef.current
      ) {
        return;
      }
      if (!ignoreOrientation && orientationChangeRef.current) return;

      // Cek apakah event terjadi karena layar HP mati (bukan pindah aplikasi)
      if (Capacitor.isNativePlatform()) {
        try {
          const screen = await (CheatAlert as any).getScreenState();
          if (screen?.isScreenOn === false || screen?.wasScreenOffRecently) {
            return;
          }
        } catch (_) {}
      }

      persistDepartureTime();
      // Countdown penalti 5 detik tidak dijalankan di iOS SEB: menu SEB yang terbuka
      // lebih dari 5 detik akan menghukum siswa yang tidak meninggalkan aplikasi.
      // Untuk iOS SEB penalti dinilai dari durasi ketidakhadiran saat kembali.
      if (!isIosSeB) {
        startPenaltyCountdown();
      }
    };

    const handleReturn = async (isInitialLoadCheck = false) => {
      const departure = consumeDepartureTime();
      cancelPenaltyCountdown();

      if (!departure) {
        if (!isCheatWarningOpenRef.current) {
          try { CheatAlert.stopAlarm(); } catch (err) { }
        }
        return;
      }

      let hasSebTabMarker = false;
      if (isIosSeB) {
        try {
          hasSebTabMarker = sessionStorage.getItem(getSebTabSessionKey(attId)) === "1";
        } catch {}
      }

      if (
        isRefreshDeparture({
          isInitialLoadCheck,
          navType: detectNavigationType(),
          navigationOriginMs: getNavigationOriginMs(),
          departureMs: departure.ts,
          mode: departure.mode,
          reloadAtMs: departure.reloadAt,
          isIosSeB,
          hasSebTabMarker,
        })
      ) {
        if (!isCheatWarningOpenRef.current) {
          try { CheatAlert.stopAlarm(); } catch (err) { }
        }
        return;
      }

      const elapsed = Date.now() - departure.ts;
      if (elapsed <= 0 || elapsed > CHEAT_MAX_PERSISTED_AGE_MS) {
        return;
      }

      let wasScreenOff = false;
      if (Capacitor.isNativePlatform()) {
        try {
          const screen = await (CheatAlert as any).getScreenState();
          if (screen?.wasScreenOffRecently || screen?.isScreenOn === false) {
            wasScreenOff = true;
          }
        } catch (_) {}
      }

      if (wasScreenOff) {
        if (!isCheatWarningOpenRef.current) {
          try { CheatAlert.stopAlarm(); } catch (err) { }
        }
        return;
      }

      // Pengecualian iOS SEB: ketidakhadiran singkat hampir selalu berasal dari menu
      // SEB / overlay sistem iOS, bukan pindah aplikasi. Lewati tanpa penalti dan
      // tanpa mengakumulasikannya ke anggaran intip di bawah.
      if (isIosSeB && elapsed < IOS_SEB_GRACE_MS) {
        if (!isCheatWarningOpenRef.current) {
          try { CheatAlert.stopAlarm(); } catch (err) { }
        }
        return;
      }

      // 1. Sekali keluar >= 4,8 detik (termasuk setelah tutup paksa / reload): langsung penalti
      if (elapsed >= CHEAT_SINGLE_PENALTY_MS) {
        triggerPenalty();
        return;
      }

      // 2. Keluar singkat (1,2–4,7 detik): akumulasi agar trik intip cepat berulang tetap kena
      if (elapsed >= CHEAT_SHORT_PEEK_MIN_MS) {
        try {
          const peekKey = getCheatShortPeekStorageKey(attId);
          const prevMs = parseInt(localStorage.getItem(peekKey) || "0", 10) || 0;
          const nextMs = prevMs + elapsed;
          if (nextMs >= CHEAT_SHORT_PEEK_BUDGET_MS) {
            localStorage.removeItem(peekKey);
            setShortPeekNotice(null);
            triggerPenalty();
            return;
          }
          localStorage.setItem(peekKey, String(nextMs));
          setShortPeekNotice({ accumulatedMs: nextMs });
          if (shortPeekNoticeTimerRef.current) clearTimeout(shortPeekNoticeTimerRef.current);
          shortPeekNoticeTimerRef.current = setTimeout(() => {
            setShortPeekNotice(null);
          }, 4000);
        } catch {}
      }

      // Hanya stopAlarm jika modal peringatan kecurangan tidak sedang aktif
      if (!isCheatWarningOpenRef.current) {
        try { CheatAlert.stopAlarm(); } catch (err) { }
      }
    };

    // Evaluasi bila siswa baru saja kembali setelah menutup paksa APK / refresh
    void handleReturn(true);

    const handleCheatDetection = (e: Event) => {
      if (isKickedRef.current || isNavigatingOrReloadingRef.current) return;
      // Khusus iPhone/iOS Safe Exam Browser:
      // Membuka menu samping SEB, toolbar SEB, atau overlay sistem iOS di dalam SEB memicu event `blur`
      // sementara `document.visibilityState` tetap "visible" (aplikasi SEB tidak ditinggalkan).
      if (isIosSeB && e.type === "blur" && document.visibilityState !== "hidden") {
        return;
      }
      if (isIosSeB && e.type === "focus" && document.visibilityState !== "hidden") {
        cancelPenaltyCountdown();
      }
      if (document.visibilityState === "hidden" || e.type === "blur" || e.type === "appWindowBlur") {
        void handleDeparture(false);
      } else {
        void handleReturn(false);
      }
    };

    const handleOrientationChange = () => {
      // Mark orientation is changing so blur events are ignored
      orientationChangeRef.current = true;
      cancelPenaltyCountdown();
      lastLeftTimeRef.current = null;
      try {
        localStorage.removeItem(getCheatLeftStorageKey(attId));
        localStorage.removeItem(getCheatLeftModeKey(attId));
      } catch {}
      if (!isCheatWarningOpenRef.current) {
        try { CheatAlert.stopAlarm(); } catch (err) { }
      }
      setTimeout(() => { orientationChangeRef.current = false; }, 1500);
    };

    // 3. Native Capacitor App State Listener (More reliable for Android/iOS)
    const unsubApp = App.addListener('appStateChange', ({ isActive }) => {
      if (isNavigatingOrReloadingRef.current) return;
      if (!isActive) {
        void handleDeparture(true);
      } else {
        void handleReturn(false);
      }
    });

    const handleBeforeUnload = (e?: Event) => {
      const isPersistedHide = Boolean((e as PageTransitionEvent | undefined)?.persisted);
      if (!isExplicitTerminalExitRef.current && !isSubmittingRef.current && !isPersistedHide) {
        try {
          sessionStorage.setItem(getCheatReloadSessionKey(attId), String(Date.now()));
        } catch {}
        persistDepartureTime("unload");
      }
      isNavigatingOrReloadingRef.current = true;
      try { CheatAlert.stopAlarm(); } catch (err) { }
      cancelPenaltyCountdown();
    };

    const handlePageShow = (e: PageTransitionEvent) => {
      // Pastikan flag reload/navigasi reset saat halaman kembali aktif dari background/bfcache
      isNavigatingOrReloadingRef.current = false;
      void handleReturn(!e.persisted);
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handleBeforeUnload);
    window.addEventListener("pageshow", handlePageShow);

    const graceTimer = setTimeout(() => {
      document.addEventListener("visibilitychange", handleCheatDetection);
      window.addEventListener("blur", handleCheatDetection);
      window.addEventListener("focus", handleCheatDetection);
      window.addEventListener("appWindowBlur", handleCheatDetection);
      window.addEventListener("appWindowFocus", handleCheatDetection);
      window.addEventListener("orientationchange", handleOrientationChange);
      if (window.screen?.orientation) {
        window.screen.orientation.addEventListener("change", handleOrientationChange);
      }
    }, 800);

    return () => {
      clearTimeout(graceTimer);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handleBeforeUnload);
      window.removeEventListener("pageshow", handlePageShow);
      if (!isCheatWarningOpenRef.current) {
        try { CheatAlert.stopAlarm(); } catch (err) { }
      }
      unsubApp.then(h => h.remove());
      document.removeEventListener("visibilitychange", handleCheatDetection);
      window.removeEventListener("blur", handleCheatDetection);
      window.removeEventListener("focus", handleCheatDetection);
      window.removeEventListener("appWindowBlur", handleCheatDetection);
      window.removeEventListener("appWindowFocus", handleCheatDetection);
      window.removeEventListener("orientationchange", handleOrientationChange);
      if (window.screen?.orientation) {
        window.screen.orientation.removeEventListener("change", handleOrientationChange);
      }
      cancelPenaltyCountdown();
    };
  }, [attempt?.id, isConfirmed, isLocked, isExamOver, clearCheatTracking]);

  useEffect(() => {
    const p = (e: Event) => { e.preventDefault(); return false; };
    const k = (e: KeyboardEvent) => { if (e.key === "F12" || (e.ctrlKey && e.shiftKey && e.key === "I") || (e.ctrlKey && e.key === "u") || (e.ctrlKey && e.key === "s") || (e.ctrlKey && e.key === "p")) { e.preventDefault(); return false; } };
    window.addEventListener("contextmenu", p); window.addEventListener("copy", p); window.addEventListener("cut", p); window.addEventListener("paste", p); window.addEventListener("keydown", k);
    return () => { window.removeEventListener("contextmenu", p); window.removeEventListener("copy", p); window.removeEventListener("cut", p); window.removeEventListener("paste", p); window.removeEventListener("keydown", k); };
  }, []);

  const handleSubmitExam = useCallback(async (isAuto = false) => {
    const currentAttempt = attemptRef.current || attempt;
    if (!student || !roomId || !currentAttempt) return;

    if (currentAttempt.status === "finished" || currentAttempt.status === "submitted") {
      isExplicitTerminalExitRef.current = true;
      clearCheatTracking(currentAttempt.id);
      const pr = `${student.nisn}_${roomId}`;
      sessionStorage.removeItem(`order_${pr}`);
      sessionStorage.removeItem(`currentIndex_${pr}`);
      sessionStorage.removeItem("activeCBTRoomId");
      clearWarmupState(student.id, roomId);
      if (student && roomId) {
        localStorage.removeItem(`pending_sync_${student.id}_${roomId}`);
      }
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      window.location.href = "/exam";
      return;
    }

    if ((currentAttempt.status !== "ongoing" && currentAttempt.status !== "LOCKED") || isSubmitting) return;

    const currentRoom = roomDataRef.current || roomData;
    const remainingUnlock = isAuto ? 0 : computeSubmitUnlockRemainingSec(currentAttempt, currentRoom, isExamOverRef.current);
    if (!isAuto && remainingUnlock > 0) {
      setSubmitUnlockRemainingSec(remainingUnlock);
      setIsSubmitModalOpen(true);
      return;
    }

    setIsSubmitting(true);
    isSubmittingRef.current = true;
    setLoading(true);
    try {
      // Flush pending save ke server secara instan (debounce untuk small room, batch untuk large room)
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      // Flush timer progress ringan (large room) agar tidak sync setelah submit
      if (progressTimeoutRef.current) {
        clearTimeout(progressTimeoutRef.current);
        progressTimeoutRef.current = null;
      }
      // Reset batch counter untuk large room (submit mengirim full answers di bawah)
      answerCountRef.current = 0;
      pendingAnswersRef.current = {};
      // Reset akumulasi delta small-room (sudah termasuk di full answers submit)
      pendingSmallRef.current = {};
      // Flush full-answers terpisah SENGAJA dihapus: PATCH final submit di
      // bawah adalah satu-satunya tulisan penuh (membawa answers lengkap +
      // answeredCount + meta skor), jadi tidak ada lagi tulisan berat ganda
      // per siswa pada gelombang submit.

      let objectiveCorrect = 0;
      let objectiveTotal = 0;
      let essayTotal = 0;
      const ovr = currentAttempt.overrides || {};

      questions.forEach((q: any) => {
        const t = q.type || "pilihan_ganda";
        if (t === "uraian") { essayTotal++; return; }
        objectiveTotal++;
        if (ovr[q.id] !== undefined) { if (ovr[q.id] === true) objectiveCorrect++; return; }
        const sa = answersRef.current[q.id]; if (!sa) return;

        if (t === "isian_singkat") {
          if (isShortAnswerMatch(sa, q.answerKey || "")) objectiveCorrect++;
        }
        else if (t === "pilihan_ganda") { 
          if (q.choices?.[sa]?.isCorrect === true) objectiveCorrect++; 
        }
        else if (t === "benar_salah") {
          const sts = q.statements || [];
          if (sts.length > 0) {
            let stCorrect = 0;
            sts.forEach((st: any) => {
              const expected = (st.answer || "benar").toLowerCase();
              const given = (sa?.[st.id] || "").toLowerCase();
              if (given === expected) stCorrect++;
            });
            objectiveCorrect += (stCorrect / sts.length);
          } else if (q.choices?.[sa]?.isCorrect === true) {
            objectiveCorrect++;
          }
        }
        else if (t === "pilihan_ganda_kompleks") { 
          const ck = Object.keys(q.choices || {}).filter(k => q.choices[k].isCorrect).map(k => k.toLowerCase()); 
          const sk = Array.isArray(sa) ? sa.map(k => String(k).toLowerCase()) : []; 
          const correctChosen = sk.filter(k => ck.includes(k));
          const wrongChosen = sk.filter(k => !ck.includes(k));
          const itemScore = ck.length > 0 ? Math.max(0, correctChosen.length - wrongChosen.length) / ck.length : 0;
          objectiveCorrect += itemScore;
        }
        else if (t === "menjodohkan") { 
          const pairs = q.pairs || []; 
          if (pairs.length > 0) {
            let pairCorrect = 0;
            pairs.forEach((p: any) => {
              if (sa[p.id] === p.right) pairCorrect++;
            });
            objectiveCorrect += (pairCorrect / pairs.length);
          }
        }
        else if (t === "urutkan" || t === "drag_drop") { const co = (q.items || []).map((it: any) => it.id); if (Array.isArray(sa) && sa.length === co.length && sa.every((v, index) => v === co[index])) objectiveCorrect++; }
        else if (t === "matriks") {
          const sts = q.statements || [];
          if (sts.length > 0 && sa !== null && typeof sa === "object" && !Array.isArray(sa)) {
            let mCorrect = 0;
            sts.forEach((st: any) => {
              const sid = String(st.id != null ? st.id : "");
              if (!sid) return;
              if (String(sa[sid] != null ? sa[sid] : "") === String(st.answer != null ? st.answer : "")) mCorrect++;
            });
            objectiveCorrect += (mCorrect / sts.length);
          }
        }
        else if (t === "klasifikasi") {
          const sts = q.statements || [];
          if (sts.length > 0 && sa !== null && typeof sa === "object" && !Array.isArray(sa)) {
            let kCorrect = 0;
            sts.forEach((st: any) => {
              const sid = String(st.id != null ? st.id : "");
              if (!sid) return;
              if (String(sa[sid] != null ? sa[sid] : "") === String(st.answer != null ? st.answer : "")) kCorrect++;
            });
            objectiveCorrect += (kCorrect / sts.length);
          }
        }
        else if (t === "isian_rumpang") {
          // Skoring client: hanya untuk preview, server adalah source of truth
          // (blanks[].answers di-strip dari server, jadi kunci tidak tersedia di client)
          // Kita tidak bisa hitung skor akurat di client tanpa kunci, jadi skip (0)
          // Server akan hitung yang benar saat submit
        }
        else if (t === "hotspot") {
          // SKIP skoring client: areas di-strip dari server (kunci jawaban),
          // tidak ada data untuk hitung di client. Beri 0, andalkan server.
        }
      });

      const totalQuestions = objectiveTotal + essayTotal;
      // score yang disimpan = murni nilai objektif (100%), essay dinilai terpisah oleh guru
      const objectiveScore = objectiveTotal > 0 ? Math.round((objectiveCorrect / objectiveTotal) * 100) : 0;
      const score = objectiveScore;
      const st = currentAttempt.startedAt || currentAttempt.startTime || currentAttempt.start_time || currentAttempt.created;
      const startDate = parseSafeDate(st);
      const usedTime = startDate ? Math.max(0, Math.floor((Date.now() - startDate.getTime()) / 1000)) : 0;
      const submittedAt = new Date().toISOString();

      // Gabungkan answers + status finished dalam SATU request — atomic, tidak bisa setengah-setengah
      // Simpan objectiveScore & essayTotal sebagai metadata di dalam answers (tidak perlu field baru)
      const currentOrder = questions.map(q => q.id);
      const answersWithMeta = {
        ...answersRef.current,
        __order__: currentOrder,
        __meta: {
          ...((answersRef.current as any)?.__meta || {}),
          objectiveScore,
          objectiveCorrect: Math.floor(objectiveCorrect),
          objectiveTotal,
          essayTotal,
          questionOrder: currentOrder,
          totalQuestions,
        }
      };

      const finalPayload: Record<string, any> = {
        answers: answersWithMeta,
        answeredCount: countAnsweredAnswers(answersRef.current),
        isOnline: getOnlineFlag(),
        lastHeartbeat: submittedAt,
        score,
        correct: Math.floor(objectiveCorrect),
        total: totalQuestions,
        usedTime: Math.max(0, usedTime),
        status: "finished",
        submittedAt,
        submitTime: submittedAt,
      };

      // Simpan ke localStorage sebagai fallback SEBELUM kirim ke server
      if (student && roomId) {
        safeSetItem(`offline_answers_${student.id}_${roomId}`, JSON.stringify(answersRef.current));
        const localAtt = { ...(currentAttempt || {}), ...finalPayload, id: currentAttempt.id };
        safeSetItem(`local_attempt_${student.id}_${roomId}`, JSON.stringify(localAtt));
      }
      // Thundering Herd mitigation
      if (isAuto) {
        // Delay random antara 100ms s.d 8000ms (1 - 8 detik) untuk auto-submit
        const jitter = Math.floor(Math.random() * 8000) + 100;
        await new Promise(resolve => setTimeout(resolve, jitter));
      } else {
        // Delay acak saat manual submit; diperlebar bila memakai jendela Kumpul Dibuka agar beban puncak terserap
        const hasSubmitWindow = (Number(currentRoom?.submit_window) || 0) > 0;
        const maxJitter = hasSubmitWindow ? 4500 : 1900;
        const jitter = Math.floor(Math.random() * maxJitter) + 100;
        await new Promise(resolve => setTimeout(resolve, jitter));
      }

      try {
        await pb!.collection("attempts").update(currentAttempt.id, finalPayload);
        // Berhasil — hapus pending sync flag & jejak anti-cheat
        isExplicitTerminalExitRef.current = true;
        clearCheatTracking(currentAttempt.id);
        if (student && roomId) {
          localStorage.removeItem(`pending_sync_${student.id}_${roomId}`);
        }
      } catch (serverErr: any) {
        // Gagal kirim ke server — tandai pending sync agar di-retry saat online
        if (student && roomId) {
          safeSetItem(`pending_sync_${student.id}_${roomId}`, "true");
        }
        if (isKicked) return;
        // Jika 404 (attempt dihapus admin), jangan tampilkan error submit biasa
        if (serverErr?.status === 404) {
          isExplicitTerminalExitRef.current = true;
          clearCheatTracking(currentAttempt.id);
          setIsSubmitModalOpen(false);
          setIsResetModalOpen(true);
          return;
        } else if (serverErr?.status === 403) {
          isExplicitTerminalExitRef.current = true;
          clearCheatTracking(currentAttempt.id);
          setIsSubmitModalOpen(false);
          setIsSessionExpiredModalOpen(true);
          return;
        }

        // Gagal karena jaringan/koneksi lambat -> tampilkan info error, jangan navigate agar bisa kumpulkan kembali
        setIsSubmitting(false);
        isSubmittingRef.current = false;
        setLoading(false);
        setErrorMessage("Koneksi internet lambat atau terputus. Ujian gagal dikirim ke server. Silakan periksa jaringan Anda dan kumpulkan kembali.");
        setIsErrorModalOpen(true);
        return;
      }

      isExplicitTerminalExitRef.current = true;
      clearCheatTracking(currentAttempt.id);
      const pr = `${student.nisn}_${roomId}`;
      sessionStorage.removeItem(`order_${pr}`);
      sessionStorage.removeItem(`currentIndex_${pr}`);
      sessionStorage.removeItem("activeCBTRoomId");
      clearWarmupState(student.id, roomId);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      window.location.href = "/exam";
    } catch (e) {
      console.error(e);
      setIsSubmitting(false);
      isSubmittingRef.current = false;
      setLoading(false);
    }
  }, [student, roomId, attempt, questions, answers, navigate, isSubmitting]);

  useEffect(() => {
    if (!isLocked || !attempt?.id) { setGimmickTimer(0); return; }
    const lockKey = `lock_time_${attempt.id}`;
    let startTime = parseInt(localStorage.getItem(lockKey) || "0");
    if (!startTime) {
      startTime = Date.now();
      localStorage.setItem(lockKey, startTime.toString());
    }
    const updateTimer = () => {
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      const remaining = Math.max(0, 600 - elapsed);
      setGimmickTimer(remaining);
    };
    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [isLocked, attempt?.id]);

  useEffect(() => {
    // Selalu jebak event popstate agar gesture swipe back browser tidak meninggalkan halaman ujian
    const handlePopState = () => {
      window.history.pushState(null, "", window.location.href);
    };
    window.history.pushState(null, "", window.location.href);
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => { if (isExamOver && !loading && (attempt?.status === "ongoing" || attempt?.status === "LOCKED")) handleSubmitExam(true); }, [isExamOver, loading, attempt?.status, handleSubmitExam]);

  if (isInWarmup && warmupState) {
    return (
      <ExamWarmupFlow
        roomMeta={
          warmupState.roomMeta || {
            id: roomId || "",
            room_name: roomData?.room_name,
            subject: roomData?.subject,
            teacherName: roomData?.teacherName,
            duration: roomData?.duration,
            cheat_limit: roomData?.cheat_limit,
          }
        }
        student={student}
        initialState={warmupState}
        studentLabel={terminology.student.toUpperCase()}
        idLabel={terminology.id}
        onCancel={() => {
          isExplicitTerminalExitRef.current = true;
          clearWarmupState(student?.id, roomId || undefined);
          sessionStorage.removeItem("activeCBTRoomId");
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          }
          navigate("/exam", { replace: true });
        }}
        onLogout={() => {
          isExplicitTerminalExitRef.current = true;
          clearWarmupState(student?.id, roomId || undefined);
          logoutStudent();
        }}
        onConfirmStart={() => {
          if (student?.id && roomId) {
            const latest = loadWarmupState(student.id, roomId) || warmupState;
            const doneState: CBTWarmupState = { ...latest, stage: "done" };
            saveWarmupState(student.id, roomId, doneState);
            setWarmupState(doneState);
            if (student?.nisn) {
              sessionStorage.setItem(`confirmed_${student.nisn}_${roomId}`, "true");
            }
            document.documentElement.requestFullscreen?.().catch(() => {});
            setLoading(true);
            setIsConfirmed(true);
          }
        }}
      />
    );
  }

  if (loading) {
    return (
      <div
        className={CBT_SHELL_CLASS}
        style={{ height: cbtLayout.viewportHeight ? `${cbtLayout.viewportHeight}px` : "100dvh" }}
      >
        <header ref={cbtLayout.setHeaderEl} className={cbtLayout.headerClassName}>
          <Skeleton className="h-10 w-24 sm:w-32 rounded-2xl" />
          <div className="hidden sm:flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/50 text-emerald-700 dark:text-emerald-300 text-xs font-bold tracking-wide animate-pulse">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
            {loadingMessage}
          </div>
          <div className="flex items-center gap-3">
            <div className="flex flex-col items-end gap-1">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-2 w-12" />
            </div>
            <Skeleton className="h-10 w-10 sm:h-12 sm:w-12 rounded-2xl" />
          </div>
        </header>

        <div
          className="fixed inset-x-0 flex flex-col lg:flex-row overflow-hidden"
          style={{
            top: `${cbtLayout.headerHeight}px`,
            ...(cbtLayout.middleHeight ? { height: `${cbtLayout.middleHeight}px` } : { bottom: "0px" }),
          }}
        >
          <div
            data-cbt-scroll="true"
            className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4 sm:space-y-6 overscroll-y-contain"
            style={{ WebkitOverflowScrolling: "touch", touchAction: "pan-y" }}
          >
            <div className="bg-white dark:bg-slate-900 rounded-[25px] sm:rounded-[40px] border border-slate-100 dark:border-slate-800 p-6 sm:p-10 space-y-8 shadow-sm">
              <div className="flex items-center gap-4">
                <Skeleton className="h-12 w-12 sm:h-16 sm:w-16 rounded-[1.5rem] sm:rounded-[2rem]" />
                <Skeleton className="h-5 w-32 sm:w-48" />
              </div>
              <div className="space-y-4">
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-[90%]" />
                <Skeleton className="h-5 w-[40%]" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 sm:pt-8 border-t border-slate-50 dark:border-slate-800">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 sm:h-20 rounded-2xl" />
                ))}
              </div>
            </div>
          </div>

          <div className="lg:w-[320px] xl:w-[380px] bg-white dark:bg-slate-900 border-l border-slate-100 dark:border-slate-800 flex flex-col p-6 gap-6 shadow-2xl relative z-20">
            <div className="flex items-center justify-between">
              <Skeleton className="h-6 w-32" />
              <Skeleton className="h-6 w-12 rounded-full" />
            </div>
            <div className="grid grid-cols-5 gap-2 sm:gap-3">
              {Array.from({ length: 40 }).map((_, i) => (
                <Skeleton key={i} className="aspect-square rounded-lg sm:rounded-xl" />
              ))}
            </div>
            <div className="mt-auto pt-6 border-t border-slate-100 dark:border-slate-800">
              <Skeleton className="h-12 sm:h-14 w-full rounded-2xl" />
            </div>
          </div>
        </div>
      </div>
    );
  }
  if (isLocked) return (
    <div className="flex items-center justify-center min-h-screen bg-slate-50 dark:bg-slate-950 p-4">
      <div className="bg-white dark:bg-slate-900 p-8 rounded-[2.5rem] shadow-2xl text-center max-w-sm border border-red-100 dark:border-red-900/30 relative overflow-hidden group">
        <div className="absolute top-0 left-0 w-full h-2 bg-red-600"></div>
        <div className="relative z-10">
          <div className="w-20 h-20 bg-red-100 dark:bg-red-950/30 rounded-3xl flex items-center justify-center mx-auto mb-6"><ShieldAlert className="w-10 h-10 text-red-600 animate-pulse" /></div>
          <h2 className="text-2xl font-black text-red-600 mb-3 uppercase tracking-tighter">Ujian Terkunci!</h2>
          <p className="text-slate-600 dark:text-slate-400 text-[13px] font-bold leading-relaxed mb-6">
            Anda sudah melewati batas yang diizinkan. Mohon jangan curang ya! <br />
            <span className="text-red-600 dark:text-red-400">Jika alasan tidak terbukti / tidak jelas / berbohong, maka tidak ada akses untuk melanjutkan ujian ini.</span>
          </p>

          <div className="bg-slate-50 dark:bg-slate-800/50 p-6 rounded-[2rem] border border-slate-100 dark:border-slate-800 mb-8">
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-3">Penalti Waktu Keamanan</p>
            <div className="font-extrabold text-[#f33a3a] text-6xl sm:text-7xl mb-2 sm:mb-4 animate-pulse tabular-nums -tracking-widest">
              {(() => {
                const { active } = getCheatMeta(attempt, answersRef.current);
                const baseLimit = roomData?.cheat_limit || 3;
                return `${active} / ${baseLimit}`;
              })()}
            </div>
            {(() => {
              const { total, baseline } = getCheatMeta(attempt, answersRef.current);
              return baseline > 0 ? (
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                  Total riwayat pelanggaran: {total}x
                </p>
              ) : null;
            })()}
            <div className="text-4xl font-black text-slate-900 dark:text-white tabular-nums tracking-tighter mb-2">
              {gimmickTimer > 0 ? (
                `${Math.floor(gimmickTimer / 60).toString().padStart(2, '0')}:${(gimmickTimer % 60).toString().padStart(2, '0')}`
              ) : "00:00"}
            </div>
            <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
              <div className={`h-full transition-all duration-1000 ${gimmickTimer > 0 ? "bg-red-500" : "bg-emerald-500"}`} style={{ width: gimmickTimer > 0 ? `${(gimmickTimer / 600) * 100}%` : "100%" }}></div>
            </div>
            {gimmickTimer > 0 ? (
              <p className="text-[9px] font-bold text-red-500 uppercase mt-4 tracking-widest animate-pulse">Sesi Anda Dibekukan Sementara</p>
            ) : (
              <div className="mt-4 space-y-1">
                <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">Penalti Waktu Selesai</p>
                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Silakan Melapor ke Pengawas</p>
              </div>
            )}
          </div>


        </div>
      </div>
    </div>
  );

  const currentQuestion = questions[currentQuestionIndex];

  // Check if all objective questions are answered (gate for essay)
  const objectiveQuestions = questions.filter(q => { const t = q.type || "pilihan_ganda"; return t !== "uraian"; });
  const allObjectiveAnswered = objectiveQuestions.every(q => isQuestionAnswered(q.id));
  const isCurrentEssay = currentQuestion && currentQuestion.type === "uraian";
  const isEssayLocked = isCurrentEssay && !allObjectiveAnswered;

  const unansweredCount = questions.filter((q) => !isQuestionAnswered(q.id)).length;
  const isAllAnswered = unansweredCount === 0;

  // ═══ Halaman Konfirmasi Sebelum Mulai ═══
  if (!isConfirmed) {
    const choiceCount = questions.filter(q => {
      const t = q.type || "pilihan_ganda";
      return t !== "uraian";
    }).length;
    const essayCount = questions.length - choiceCount;
    const duration = roomData?.duration || 60;
    const cheatLimit = roomData?.cheat_limit || 3;

    return (
      <div
        className="fixed inset-x-0 top-0 bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 overflow-hidden"
        style={{ height: cbtLayout.viewportHeight ? `${cbtLayout.viewportHeight}px` : "100dvh" }}
      >
        <div
          data-cbt-scroll="true"
          className="w-full max-w-lg max-h-full bg-white dark:bg-slate-900 rounded-[2.5rem] shadow-2xl border border-slate-100 dark:border-slate-800 overflow-y-auto overscroll-y-contain"
          style={{ WebkitOverflowScrolling: "touch", touchAction: "pan-y" }}
        >
          {/* Header */}
          <div className="bg-emerald-600 p-6 sm:p-8 text-center relative overflow-hidden">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.1),transparent)]"></div>
            <div className="relative z-10">
              <h1 className="text-xl sm:text-2xl font-black text-white uppercase tracking-tight">{roomData?.examTitle || "Ujian"}</h1>
              <p className="text-emerald-100 text-xs font-bold mt-1">{roomData?.subject || ""} {roomData?.teacherName ? `• ${roomData.teacherName}` : ""}</p>
            </div>
          </div>

          {/* Info Ujian */}
          <div className="p-6 sm:p-8 space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-2xl p-4 text-center border border-slate-100 dark:border-slate-800">
                <Clock className="w-5 h-5 text-emerald-600 mx-auto mb-1.5" />
                <p className="text-lg font-black text-slate-800 dark:text-white">{duration} menit</p>
                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Durasi</p>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-2xl p-4 text-center border border-slate-100 dark:border-slate-800">
                <HelpCircle className="w-5 h-5 text-emerald-600 mx-auto mb-1.5" />
                <p className="text-lg font-black text-slate-800 dark:text-white">{questions.length} soal</p>
                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Total</p>
              </div>
              {essayCount > 0 && (
                <div className="bg-amber-50 dark:bg-amber-950/20 rounded-2xl p-4 text-center border border-amber-100 dark:border-amber-800/40">
                  <FileText className="w-5 h-5 text-amber-600 mx-auto mb-1.5" />
                  <p className="text-lg font-black text-amber-700 dark:text-amber-400">{essayCount}</p>
                  <p className="text-[9px] font-bold text-amber-500 uppercase tracking-widest">Uraian/Isian</p>
                </div>
              )}
              <div className="bg-red-50 dark:bg-red-950/20 rounded-2xl p-4 text-center border border-red-100 dark:border-red-800/40">
                <ShieldAlert className="w-5 h-5 text-red-500 mx-auto mb-1.5" />
                <p className="text-lg font-black text-red-600 dark:text-red-400">{cheatLimit}x</p>
                <p className="text-[9px] font-bold text-red-400 uppercase tracking-widest">Batas Pelanggaran</p>
              </div>
            </div>

            {/* Syarat & Ketentuan */}
            <div className="bg-slate-50 dark:bg-slate-800/30 rounded-2xl p-5 border border-slate-100 dark:border-slate-800">
              <h3 className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-3">Syarat & Ketentuan</h3>
              <ul className="space-y-2.5 text-xs text-slate-600 dark:text-slate-400 font-medium leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                  <span>Ujian harus dikerjakan dalam <strong>mode layar penuh</strong> (fullscreen).</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                  <span>Dilarang berpindah aplikasi/tab. Pelanggaran akan tercatat otomatis.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                  <span>Jawaban tersimpan otomatis. Jika koneksi terputus, jawaban tetap aman di perangkat.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                  <span>Waktu berjalan sejak ujian dimulai dan tidak bisa di-pause.</span>
                </li>
                {essayCount > 0 && (
                  <li className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                    <span>Soal uraian/isian muncul setelah soal pilihan selesai dan dinilai terpisah oleh guru.</span>
                  </li>
                )}
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
                  <span>Jika melebihi <strong>{cheatLimit}x pelanggaran</strong>, sesi akan <strong>terkunci</strong> dan memerlukan izin pengawas.</span>
                </li>
              </ul>
            </div>

            {/* Tombol Mulai */}
            <Button
              onClick={() => {
                const pr = `${student?.nisn}_${roomId}`;
                sessionStorage.setItem(`confirmed_${pr}`, "true");
                setIsConfirmed(true);
              }}
              className="w-full h-14 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black uppercase tracking-widest text-xs shadow-lg shadow-emerald-600/20 active:scale-95 transition-all"
            >
              <Zap className="w-4 h-4 mr-2" />
              Saya Mengerti, Mulai Ujian
            </Button>

            <button
              onClick={() => {
                sessionStorage.removeItem("activeCBTRoomId");
                navigate("/");
              }}
              className="w-full text-center text-[11px] font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 uppercase tracking-widest transition-colors py-2"
            >
              Kembali ke Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={CBT_SHELL_CLASS}
      style={{ height: cbtLayout.viewportHeight ? `${cbtLayout.viewportHeight}px` : "100dvh" }}
      onContextMenu={(e) => e.preventDefault()}
      onClickCapture={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest("a[href], area[href]")) {
          e.preventDefault();
        }
      }}
      onAuxClickCapture={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest("img, a, area")) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onDragStartCapture={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest("img, a, area")) {
          e.preventDefault();
        }
      }}
    >
      {canFullscreen && !isExamBrowser && !isFullscreen && !loading && !isLocked && (
        <div className="fixed inset-0 z-[45] bg-slate-900/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-in fade-in duration-300">
          <div className="w-20 h-20 bg-amber-100/20 rounded-3xl flex items-center justify-center mb-6 border border-amber-500/30">
            <Maximize2 className="w-10 h-10 text-amber-500 animate-pulse" />
          </div>
          <h2 className="text-2xl font-black text-white mb-4 uppercase tracking-tighter">Mode Fokus Diperlukan</h2>
          <p className="text-slate-300 text-sm font-medium max-w-xs mb-8 leading-relaxed">
            Untuk menjaga integritas ujian, Anda harus berada dalam mode layar penuh (Full Screen).
          </p>
          <Button
            onClick={goFullscreen}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-8 h-14 rounded-2xl font-black uppercase tracking-widest text-xs shadow-lg shadow-emerald-900/20"
          >
            Masuk Mode Full Screen
          </Button>
        </div>
      )}

      {/* Per-Room Exambro Enforcement */}
      {roomData?.is_exambro && !isExamBrowser && !loading && !isLocked && (
        <div className="fixed inset-0 z-[60] bg-slate-950 flex flex-col items-center justify-center p-6 text-center animate-in zoom-in-95 duration-500">
          <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-red-600 via-orange-500 to-red-600 animate-gradient-x"></div>
          <div className="w-24 h-24 bg-red-100/10 rounded-[35%] flex items-center justify-center mb-8 border border-red-500/30 shadow-2xl shadow-red-500/20">
            <ShieldAlert className="w-12 h-12 text-red-500 animate-bounce" />
          </div>
          <h2 className="text-3xl font-black text-white mb-4 uppercase tracking-tighter">Akses Ruangan Terkunci</h2>
          <p className="text-slate-400 text-sm font-bold max-w-sm mb-10 leading-relaxed">
            Ruangan <span className="text-white">"{roomData?.room_name}"</span> membutuhkan aplikasi <span className="text-red-500">EXAMBRO</span> resmi untuk dapat diakses.
          </p>

          <div className="bg-white/5 border border-white/10 rounded-3xl p-6 mb-10 w-full max-w-sm text-left">
            <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-3">Info Perangkat:</p>
            <div className="text-[10px] text-slate-300 font-mono break-all opacity-60 leading-normal">
              {navigator.userAgent}
            </div>
          </div>

          <div className="flex flex-col gap-4 w-full max-w-xs">
            <Button
              onClick={() => window.location.reload()}
              className="bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-white h-14 rounded-2xl font-black uppercase tracking-widest text-xs shadow-xl"
            >
              Muat Ulang Halaman
            </Button>
            <button
              onClick={() => {
                sessionStorage.removeItem("activeCBTRoomId");
                navigate("/");
              }}
              className="text-slate-500 hover:text-white text-[11px] font-bold uppercase tracking-widest transition-colors"
            >
              Kembali ke Dashboard
            </button>
          </div>
        </div>
      )}
      <header ref={cbtLayout.setHeaderEl} className={cbtLayout.headerClassName}>
        <div className="flex items-center gap-1.5 sm:gap-4">
          <div className="flex items-center gap-1.5 sm:gap-3 bg-slate-100 dark:bg-slate-800 px-2 sm:px-4 py-1 sm:py-2 rounded-xl sm:rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
            {/* Mobile: sync icon replaces clock when syncing */}
            {isSyncing ? (
              <Cloud className="h-3.5 w-3.5 sm:h-5 sm:w-5 text-emerald-500 animate-pulse sm:hidden" />
            ) : !isOnline ? (
              <WifiOff className="h-3.5 w-3.5 sm:h-5 sm:w-5 text-rose-500 sm:hidden" />
            ) : (
              <Clock className={`h-3.5 w-3.5 sm:hidden ${timeLeft < 300 ? "text-rose-500 animate-pulse" : "text-emerald-500 dark:text-emerald-400"}`} />
            )}
            {/* Desktop: always show clock */}
            <Clock className={`hidden sm:block h-5 w-5 ${timeLeft < 300 ? "text-rose-500 animate-pulse" : "text-emerald-500 dark:text-emerald-400"}`} />
            <span className={`font-mono font-black text-xs sm:text-lg tracking-wider ${timeLeft < 300 ? "text-rose-600" : "text-emerald-600 dark:text-emerald-400"}`}>
              {Math.floor(timeLeft / 60).toString().padStart(2, "0")}:{(timeLeft % 60).toString().padStart(2, "0")}
            </span>
          </div>
          {/* Sync status — hidden on mobile, visible on desktop */}
          <div className="hidden sm:flex items-center justify-center gap-1 sm:gap-2 px-1 sm:px-3 py-1.5 sm:py-2 rounded-2xl bg-white/50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 min-w-[40px] sm:min-w-[110px] shrink-0 overflow-hidden">
            {!isOnline ? (
              <div className="flex items-center gap-1.5">
                <WifiOff className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-500 shrink-0" />
                <span className="hidden sm:inline text-[9px] font-black text-rose-600 uppercase tracking-widest">Offline</span>
              </div>
            ) : isSyncing ? (
              <div className="flex items-center gap-1.5">
                <RefreshCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-500 animate-spin shrink-0" />
                <span className="hidden sm:inline text-[9px] font-black text-emerald-600 uppercase tracking-widest">Syncing</span>
              </div>
            ) : syncError || localStorage.getItem(`pending_sync_${student?.id}_${roomId}`) ? (
              <div className="flex items-center gap-1.5 animate-pulse">
                <CloudOff className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-500 shrink-0" />
                <span className="hidden sm:inline text-[9px] font-black text-amber-600 uppercase tracking-widest">Pending</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-500 shrink-0" />
                <span className="hidden sm:inline text-[9px] font-black text-emerald-600 uppercase tracking-widest">Connected</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex-1 text-center min-w-0 px-2 sm:px-4">
          <p className="font-black text-slate-800 dark:text-white uppercase tracking-tight truncate text-[9px] sm:text-base leading-tight">{roomData?.subject}</p>
          <p className="text-[7.5px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest leading-none mt-0.5 sm:mt-1">{roomData?.room_name}</p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-4 ml-auto relative z-10">
          {/* Refresh Button (PC only) — soft refresh without leaving fullscreen */}
          <button onClick={() => {
            isNavigatingOrReloadingRef.current = true;
            clearCheatTracking(attempt?.id);
            try { CheatAlert.stopAlarm(); } catch (err) { }
            if (cheatTimerRef.current) {
              clearTimeout(cheatTimerRef.current);
              cheatTimerRef.current = null;
            }
            setLoading(true);
            setRefreshTrigger(p => p + 1);
            setTimeout(() => { isNavigatingOrReloadingRef.current = false; }, 1000);
          }} className="hidden sm:flex w-8 h-8 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-emerald-600 border border-slate-200 dark:border-slate-700 transition-colors" title="Refresh data">
            <RefreshCcw className="w-4 h-4" />
          </button>

          {/* Desktop Zoom Controls — next to name */}
          <div className="hidden lg:flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
            <button onClick={() => setFontSize(p => Math.max(0.8, p - 0.1))} className="w-7 h-7 flex items-center justify-center rounded-lg bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-emerald-600 transition-colors shadow-sm disabled:opacity-30" disabled={fontSize <= 0.8}><ZoomOut className="w-3.5 h-3.5" /></button>
            <div className="px-1 text-[9px] font-black text-slate-500 dark:text-slate-400 w-[32px] text-center">{Math.round(fontSize * 100)}%</div>
            <button onClick={() => setFontSize(p => Math.min(1.5, p + 0.1))} className="w-7 h-7 flex items-center justify-center rounded-lg bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-emerald-600 transition-colors shadow-sm disabled:opacity-30" disabled={fontSize >= 1.5}><ZoomIn className="w-3.5 h-3.5" /></button>
          </div>

          <div className="flex items-center gap-x-1.5 sm:gap-4 ml-1 sm:ml-4 border-l border-slate-100 dark:border-slate-800 pl-1.5 sm:pl-4">
            {/* Nama & Kelas */}
            <div className="text-right min-w-0">
              <p className="font-black text-slate-800 dark:text-white text-[9px] sm:text-sm uppercase tracking-tight leading-tight truncate max-w-[60px] sm:max-w-none">
                {student?.name?.split(" ")[0]}
              </p>
              <p className="text-[7.5px] sm:text-[9px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest mt-0.5 leading-none">
                {student?.className}
              </p>
            </div>

            {/* Icon Profil (Dropdown) */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <div className="w-7 h-7 sm:w-11 sm:h-11 bg-emerald-50 dark:bg-emerald-950/30 rounded-lg sm:rounded-2xl flex items-center justify-center border border-emerald-100/50 dark:border-emerald-800/50 shadow-sm group cursor-pointer hover:bg-emerald-100 transition-all outline-none overflow-hidden">
                  {student?.photo ? (
                    <img src={student.photo} alt={student.name} className="w-full h-full object-cover" />
                  ) : (
                    <User className="h-3.5 w-3.5 sm:h-5 sm:w-5 text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform" />
                  )}
                </div>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 p-2 rounded-2xl border-slate-100 dark:border-slate-800 shadow-2xl z-[100]">
                <DropdownMenuLabel className="px-3 py-2 flex flex-col gap-0.5">
                  <span className="text-xs font-black text-slate-800 dark:text-white uppercase truncate">{student?.name}</span>
                  <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">{terminology.student.toUpperCase()} • {student?.className} • {terminology.id} {student?.nisn}</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator className="my-2 bg-slate-50 dark:bg-slate-800" />
                <DropdownMenuItem onClick={() => setIsProfileOpen(true)} className="px-3 py-2.5 rounded-xl text-slate-700 dark:text-slate-200 focus:bg-emerald-50 dark:focus:bg-emerald-950/40 focus:text-emerald-700 dark:focus:text-emerald-300 flex items-center gap-3 cursor-pointer transition-colors group">
                  <div className="p-1.5 bg-slate-100 dark:bg-slate-800 rounded-lg group-focus:bg-emerald-100 dark:group-focus:bg-emerald-900/40 transition-colors">
                    <User className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <span className="text-xs font-black uppercase tracking-widest">Profil Saya</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="my-2 bg-slate-50 dark:bg-slate-800" />
                <div className="px-3 py-2 flex flex-col gap-2">
                  <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest text-center">Personalisasi Tema</span>
                  <div className="flex items-center justify-between p-1 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-100 dark:border-slate-800">
                    <button onClick={() => setTheme("light")} className={`flex-1 flex items-center justify-center p-2 rounded-lg transition-all ${theme === 'light' ? 'bg-white dark:bg-slate-800 text-emerald-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}>
                      <Sun className="h-4 w-4" />
                    </button>
                    <button onClick={() => setTheme("dark")} className={`flex-1 flex items-center justify-center p-2 rounded-lg transition-all ${theme === 'dark' ? 'bg-white dark:bg-slate-800 text-emerald-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}>
                      <Moon className="h-4 w-4" />
                    </button>
                    <button onClick={() => setTheme("system")} className={`flex-1 flex items-center justify-center p-2 rounded-lg transition-all ${theme === 'system' ? 'bg-white dark:bg-slate-800 text-emerald-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}>
                      <Monitor className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <DropdownMenuSeparator className="my-2 bg-slate-50 dark:bg-slate-800" />
                <DropdownMenuItem onClick={logoutStudent} className="px-3 py-2.5 rounded-xl text-rose-500 focus:text-rose-600 focus:bg-rose-50 dark:focus:bg-rose-950/30 flex items-center gap-3 cursor-pointer transition-colors group">
                  <div className="p-1.5 bg-rose-50 dark:bg-rose-900/30 rounded-lg group-focus:bg-rose-100/50 transition-colors">
                    <LogOut className="h-4 w-4" />
                  </div>
                  <span className="text-xs font-black uppercase tracking-widest">Keluar Ujian / Logout</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <div
        className="fixed inset-x-0 flex flex-col lg:flex-row overflow-hidden"
        style={{
          top: `${cbtLayout.headerHeight}px`,
          ...(cbtLayout.middleHeight
            ? { height: `${cbtLayout.middleHeight}px` }
            : { bottom: `${cbtLayout.footerHeight}px` }),
        }}
      >
        <div
          data-cbt-scroll="true"
          className="flex-1 min-h-0 overflow-y-auto p-2 pb-6 sm:p-6 space-y-2.5 sm:space-y-6 text-slate-800 overscroll-y-contain"
          onClick={(e) => {
            const target = e.target as HTMLElement;
            if (target.closest("a, area")) {
              e.preventDefault();
            }
            // Only handle clicks on images inside MathText/rich-text content (not SmartImage or hotspot)
            if (
              target.tagName === 'IMG' &&
              target.closest('.html-segment, .math-content') &&
              !target.closest('[data-smart-image]') &&
              !target.closest('[data-hotspot-container]')
            ) {
              e.preventDefault();
              e.stopPropagation();
              const img = target as HTMLImageElement;
              const src = img.currentSrc || img.src;
              if (src) setPreviewImage(src);
            }
          }}
          onContextMenu={(e) => {
            e.preventDefault();
          }}
          style={{
            fontSize: `${fontSize === 1 ? 'inherit' : `${fontSize * 100}%`}`,
            WebkitUserSelect: 'none',
            userSelect: 'none',
            WebkitOverflowScrolling: 'touch',
            touchAction: 'pan-y'
          }}
        >
          {!loading && questions.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full space-y-6 animate-in fade-in zoom-in duration-500">
              <div className="w-24 h-24 bg-slate-50 dark:bg-slate-900 rounded-[35%] flex items-center justify-center border border-slate-100 dark:border-slate-800 shadow-inner">
                <FileText className="w-12 h-12 text-slate-300" />
              </div>
              <div className="text-center space-y-2">
                <h3 className="text-lg font-black text-slate-800 dark:text-white uppercase tracking-tight">Daftar Soal Kosong</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xs mx-auto">Tidak ditemukan pertanyaan dalam paket soal ini. Silakan hubungi proktor.</p>
              </div>
              <Button onClick={() => {
                isExplicitTerminalExitRef.current = true;
                clearCheatTracking(attempt?.id);
                clearWarmupState(student?.id, roomId || undefined);
                sessionStorage.removeItem("activeCBTRoomId");
                if (student && roomId) {
                  const pr = `${student.nisn}_${roomId}`;
                  sessionStorage.removeItem(`order_${pr}`);
                  sessionStorage.removeItem(`currentIndex_${pr}`);
                }
                if (document.fullscreenElement) {
                  document.exitFullscreen().catch(() => {});
                }
                window.location.href = "/exam";
              }} variant="outline" className="rounded-2xl h-12 px-8 font-black uppercase text-[10px] tracking-widest border-2 dark:border-slate-700 dark:text-slate-300">Kembali ke Dashboard</Button>
            </div>
          )}

          {!loading && questions.length > 0 && isExamOver && (
            <div className="flex flex-col items-center justify-center h-full space-y-6 animate-in fade-in zoom-in duration-500">
              <div className="w-24 h-24 bg-rose-50 dark:bg-rose-950/20 rounded-[35%] flex items-center justify-center border border-rose-100 dark:border-rose-900/30 shadow-inner">
                <Clock className="w-12 h-12 text-rose-500 animate-pulse" />
              </div>
              <div className="text-center space-y-2">
                <h3 className="text-lg font-black text-rose-600 dark:text-rose-400 uppercase tracking-tight">Waktu Ujian Berakhir</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xs mx-auto">Sesi Anda telah selesai karena batas waktu pengerjaan telah habis.</p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <Button onClick={() => handleSubmitExam()} className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl h-12 px-8 font-black uppercase text-[10px] tracking-widest shadow-lg shadow-emerald-500/20">Selesaikan Ujian</Button>
                <Button onClick={() => {
                  isExplicitTerminalExitRef.current = true;
                  clearCheatTracking(attempt?.id);
                  clearWarmupState(student?.id, roomId || undefined);
                  sessionStorage.removeItem("activeCBTRoomId");
                  if (student && roomId) {
                    const pr = `${student.nisn}_${roomId}`;
                    sessionStorage.removeItem(`order_${pr}`);
                    sessionStorage.removeItem(`currentIndex_${pr}`);
                  }
                  if (document.fullscreenElement) {
                    document.exitFullscreen().catch(() => {});
                  }
                  window.location.href = "/exam";
                }} variant="outline" className="rounded-2xl h-12 px-8 font-black uppercase text-[10px] tracking-widest border-2 dark:border-slate-700 dark:text-slate-300">Ke Dashboard</Button>
              </div>
            </div>
          )}

          {currentQuestion && !isExamOver && (
            <QuestionRenderer
              key={currentQuestion.id}
              question={currentQuestion}
              questionNumber={currentQuestionIndex + 1}
              questions={questions}
              answer={answers[currentQuestion.id]}
              onAnswer={(v) => handleAnswerSelect(currentQuestion.id, v)}
              fontSize={fontSize}
              choicesOrder={choicesOrder[currentQuestion.id]}
              itemsOrder={itemsOrder[currentQuestion.id]}
              klasifikasiOrder={klasifikasiOrder[currentQuestion.id]}
              matchingOptions={matchingOptions[currentQuestion.id]}
              essayLock={isEssayLocked ? { locked: true, remaining: objectiveQuestions.filter((q) => !isQuestionAnswered(q.id)).length } : null}
              onPreviewImage={setPreviewImage}
              bookmarkButton={(
            <button
              onClick={() => toggleFlag(currentQuestion.id)}
              className={`h-8 w-8 sm:h-14 sm:w-14 flex items-center justify-center rounded-xl sm:rounded-3xl transition-all active:scale-90 ${flaggedQuestions[currentQuestion.id] ? "bg-amber-500 text-white" : "bg-white dark:bg-slate-800 text-slate-400 border border-slate-100 dark:border-slate-700"}`}
            >
              <Bookmark className={`w-4 h-4 sm:w-6 sm:h-6 ${flaggedQuestions[currentQuestion.id] ? "fill-white" : ""}`} />
            </button>
              )}
            />
          )}
        </div>
        <aside className="hidden lg:flex w-[320px] bg-white dark:bg-slate-900 border-l border-slate-100 dark:border-slate-800 flex-col shadow-sm relative z-10 overflow-hidden">
          {/* Header Navigasi */}
          <div className="p-5 pb-3">
            <div className="flex items-center justify-between mb-2 px-1">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 bg-emerald-600 rounded-full animate-pulse" />
                <h3 className="text-[11px] font-black text-emerald-600 uppercase tracking-[0.2em]">Navigasi Soal</h3>
              </div>
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {questions.filter(q => isQuestionAnswered(q.id)).length} / {questions.length}
              </span>
            </div>
            <div className="flex items-center gap-3 px-1 text-[9px] font-bold text-slate-400">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" /> Lengkap</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500 inline-block" /> Kurang</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-700 inline-block" /> Kosong</span>
            </div>
          </div>

          {/* List Nomor Soal (Scrollable) */}
          <div className="flex-1 overflow-y-auto px-5 py-2 custom-scrollbar">
            <div className="grid grid-cols-5 gap-2 content-start">
              {(() => {
                let separatorShown = false;
                return questions.map((q, i) => {
                  const t = q.type || "pilihan_ganda";
                  const isEssay = t === "uraian";
                  const showSeparator = isEssay && !separatorShown;
                  if (isEssay) separatorShown = true;

                  // Hide essay questions entirely if objectives not done
                  if (isEssay && !allObjectiveAnswered) {
                    if (showSeparator) {
                      return (
                        <React.Fragment key={q.id}>
                          <div className="col-span-5 flex items-center gap-2 py-2 my-1">
                            <div className="flex-1 h-px bg-amber-200 dark:bg-amber-800/40"></div>
                            <span className="text-[8px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest whitespace-nowrap flex items-center gap-1"><Lock className="w-3 h-3" /> Terkunci</span>
                            <div className="flex-1 h-px bg-amber-200 dark:bg-amber-800/40"></div>
                          </div>
                        </React.Fragment>
                      );
                    }
                    return null; // Hide essay buttons
                  }

                  return (
                    <React.Fragment key={q.id}>
                      {showSeparator && (
                        <div className="col-span-5 flex items-center gap-2 py-2 my-1">
                          <div className="flex-1 h-px bg-amber-200 dark:bg-amber-800/40"></div>
                          <span className="text-[8px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest whitespace-nowrap">Uraian / Isian</span>
                          <div className="flex-1 h-px bg-amber-200 dark:bg-amber-800/40"></div>
                        </div>
                      )}
                      <button
                        onClick={() => handleNavClick(i)}
                        className={`aspect-square rounded-xl flex items-center justify-center font-black text-xl border-2 transition-all active:scale-[0.85] outline-none focus:outline-none relative ${i === currentQuestionIndex
                          ? "bg-emerald-700 border-emerald-700 text-white shadow-lg shadow-emerald-700/30"
                          : flaggedQuestions[q.id]
                            ? "bg-amber-500 border-amber-600 text-white shadow-lg shadow-amber-500/20"
                            : isQuestionAnswered(q.id)
                              ? "bg-emerald-500 border-emerald-500 text-white shadow-md shadow-emerald-500/20"
                              : isQuestionPartiallyAnswered(q.id)
                                ? "bg-amber-50 dark:bg-amber-950/40 border-2 border-dashed border-amber-500 text-amber-700 dark:text-amber-300 shadow-sm"
                                : isEssay
                                  ? "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/40 text-amber-500 dark:text-amber-400"
                                  : "bg-slate-50 dark:bg-slate-800/50 border-slate-100 dark:border-slate-800 text-slate-400 dark:text-slate-500"
                          }`}
                      >
                        {i + 1}
                        {isQuestionPartiallyAnswered(q.id) && !flaggedQuestions[q.id] && i !== currentQuestionIndex && (
                          <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900" />
                        )}
                      </button>
                    </React.Fragment>
                  );
                });
              })()}
            </div>
          </div>

          {/* Footer Tombol (Fixed at Bottom) */}
          <div className="p-5 pt-6 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={currentQuestionIndex === 0}
                onClick={() => setCurrentQuestionIndex(prev => prev - 1)}
                className="h-16 rounded-2xl font-black uppercase tracking-widest text-[12px] border-2 border-emerald-500/40 text-emerald-700 dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/30 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50 active:bg-emerald-200/70 dark:active:bg-emerald-900/80 disabled:opacity-30 disabled:border-slate-200 dark:disabled:border-slate-800 disabled:text-slate-400 disabled:bg-slate-50 dark:disabled:bg-slate-900 transition-all active:scale-95 flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <ChevronLeft className="w-4 h-4" />
                Back
              </button>
              <button
                type="button"
                onClick={() => currentQuestionIndex === questions.length - 1 ? setIsSubmitModalOpen(true) : handleNextClick()}
                className="h-16 text-white font-black uppercase tracking-widest text-[12px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 dark:active:bg-emerald-700 active:scale-95 shadow-lg shadow-emerald-600/25 transition-all flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                {currentQuestionIndex === questions.length - 1 ? (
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

      <div ref={cbtLayout.setFooterEl} className={CBT_MOBILE_FOOTER_CLASS}>
        <button
          type="button"
          disabled={currentQuestionIndex === 0}
          onClick={() => setCurrentQuestionIndex(p => p - 1)}
          className="rounded-xl h-11 px-4 sm:h-14 sm:px-6 font-black uppercase text-[10px] sm:text-[12px] tracking-[0.15em] border-2 border-emerald-500/40 bg-emerald-50/50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100/70 active:scale-95 transition-all flex items-center gap-1 focus:outline-none"
        >
          <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          Back
        </button>
        <button
          type="button"
          className="font-black text-emerald-800 dark:text-emerald-100 uppercase tracking-[0.2em] text-[13px] sm:text-[16px] px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus:outline-none"
          onClick={() => setIsNavModalOpen(true)}
        >
          {currentQuestionIndex + 1} / {questions.length}
        </button>
        <button
          type="button"
          onClick={() => currentQuestionIndex === questions.length - 1 ? setIsSubmitModalOpen(true) : handleNextClick()}
          className="rounded-xl h-11 px-4 sm:h-14 sm:px-6 text-white font-black uppercase text-[10px] sm:text-[12px] tracking-[0.15em] bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 active:scale-90 transition-all shadow-md shadow-emerald-600/25 flex items-center gap-1 focus:outline-none"
        >
          {currentQuestionIndex === questions.length - 1 ? (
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

      <Dialog open={isNavModalOpen} onOpenChange={setIsNavModalOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] rounded-3xl p-8 pointer-events-auto border-none bg-white dark:bg-slate-950 shadow-2xl">
          <div className="flex items-center justify-between mb-6">
            <DialogTitle className="text-xl font-black text-emerald-800 dark:text-emerald-400 uppercase tracking-tighter">Navigasi Soal</DialogTitle>

            {/* Mobile Zoom Controls */}
            <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 sm:hidden">
              <button onClick={() => setFontSize(p => Math.max(0.5, p - 0.1))} className="min-h-[40px] min-w-[40px] w-10 h-10 flex items-center justify-center rounded-xl bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 active:bg-emerald-50 dark:active:bg-emerald-950 shadow-sm disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500" disabled={fontSize <= 0.5} title="Kecilkan teks"><ZoomOut className="w-4 h-4" /></button>
              <div className="px-2 text-xs font-black text-slate-600 dark:text-slate-300 uppercase w-[38px] text-center">{Math.round(fontSize * 100)}%</div>
              <button onClick={() => setFontSize(p => Math.min(1.5, p + 0.1))} className="min-h-[40px] min-w-[40px] w-10 h-10 flex items-center justify-center rounded-xl bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 active:bg-emerald-50 dark:active:bg-emerald-950 shadow-sm disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500" disabled={fontSize >= 1.5} title="Perbesar teks"><ZoomIn className="w-4 h-4" /></button>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-3 sm:gap-4 overflow-y-auto max-h-[60vh] pr-2">
            {(() => {
              let separatorShown = false;
              return questions.map((q, i) => {
                const t = q.type || "pilihan_ganda";
                const isEssay = t === "uraian";
                const showSeparator = isEssay && !separatorShown;
                if (isEssay) separatorShown = true;
                const isQuestionAnswered = (id: string) => {
                  const ans = answers[id];
                  if (ans === undefined || ans === null) return false;
                  if (typeof ans === 'string') return ans.trim().length > 0;
                  if (Array.isArray(ans)) return ans.length > 0;
                  if (typeof ans === 'object') return Object.keys(ans).length > 0;
                  return true;
                };

                // Hide essay if objectives not done
                if (isEssay && !allObjectiveAnswered) {
                  if (showSeparator) {
                    return (
                      <React.Fragment key={q.id}>
                        <div className="col-span-5 flex items-center gap-2 py-2 my-1">
                          <div className="flex-1 h-px bg-amber-200 dark:bg-amber-800/40"></div>
                          <span className="text-[9px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest whitespace-nowrap flex items-center gap-1"><Lock className="w-3 h-3" /> Terkunci</span>
                          <div className="flex-1 h-px bg-amber-200 dark:bg-amber-800/40"></div>
                        </div>
                      </React.Fragment>
                    );
                  }
                  return null;
                }
                return (
                  <React.Fragment key={q.id}>
                    {showSeparator && (
                      <div className="col-span-5 flex items-center gap-2 py-2 my-1">
                        <div className="flex-1 h-px bg-amber-200 dark:bg-amber-800/40"></div>
                        <span className="text-[9px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest whitespace-nowrap">Uraian / Isian</span>
                        <div className="flex-1 h-px bg-amber-200 dark:bg-amber-800/40"></div>
                      </div>
                    )}
                    <button onClick={() => { setCurrentQuestionIndex(i); setIsNavModalOpen(false); }} className={`aspect-square rounded-2xl flex items-center justify-center font-black text-xl border-2 transition-all active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 relative ${i === currentQuestionIndex
                      ? "bg-emerald-700 border-emerald-700 text-white shadow-2xl"
                      : flaggedQuestions[q.id]
                        ? "bg-amber-500 border-amber-600 text-white shadow-xl shadow-amber-500/20"
                        : isQuestionAnswered(q.id)
                          ? "bg-emerald-500 border-emerald-500 text-white shadow-md shadow-emerald-500/20"
                          : isQuestionPartiallyAnswered(q.id)
                            ? "bg-amber-50 dark:bg-amber-950/40 border-2 border-dashed border-amber-500 text-amber-700 dark:text-amber-300 shadow-sm"
                            : isEssay
                              ? "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/40 text-amber-500 dark:text-amber-400"
                              : "bg-slate-50 dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-400 dark:text-slate-500"
                      }`}>
                      {i + 1}
                      {isQuestionPartiallyAnswered(q.id) && !flaggedQuestions[q.id] && i !== currentQuestionIndex && (
                        <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900" />
                      )}
                    </button>
                  </React.Fragment>
                );
              });
            })()}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-center gap-3 text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Lengkap</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Belum Lengkap</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" /> Ditandai</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-slate-700 inline-block" /> Kosong</span>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!isKicked && isResetModalOpen} onOpenChange={() => { }}><DialogContent className="max-w-md rounded-2xl p-6 text-center pointer-events-auto bg-white dark:bg-slate-950 border-none shadow-2xl"><AlertCircle className="w-12 h-12 text-red-600 mx-auto mb-2 animate-bounce" /><DialogTitle className="text-lg font-bold dark:text-white">Sesi Ujian Di-Reset</DialogTitle><p className="text-slate-500 dark:text-slate-400 text-sm mt-1">Sesi Anda telah di-reset oleh Pengawas. Silakan login kembali.</p><Button onClick={() => { isExplicitTerminalExitRef.current = true; clearCheatTracking(attempt?.id); logoutStudent(); }} className="w-full bg-red-600 hover:bg-red-700 text-white rounded-xl h-11 mt-4"><LogOut className="w-4 h-4 mr-2" /> Keluar & Login Ulang</Button></DialogContent></Dialog>

      <Dialog open={!isKicked && isSessionExpiredModalOpen} onOpenChange={() => { }}>
        <DialogContent className="max-w-md rounded-2xl p-6 text-center pointer-events-auto bg-white dark:bg-slate-950 border-none shadow-2xl">
          <AlertCircle className="w-12 h-12 text-amber-500 mx-auto mb-2 animate-bounce" />
          <DialogTitle className="text-lg font-bold dark:text-white">Sesi Login Berakhir</DialogTitle>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">
            Sesi masuk Anda telah berakhir atau tidak valid. Tenang, jawaban Anda aman di penyimpanan lokal. Silakan login kembali untuk melanjutkan ujian.
          </p>
          <Button onClick={() => { isExplicitTerminalExitRef.current = true; clearCheatTracking(attempt?.id); logoutStudent(); }} className="w-full bg-amber-500 hover:bg-amber-600 text-white rounded-xl h-11 mt-4">
            <LogOut className="w-4 h-4 mr-2" /> Login Kembali
          </Button>
        </DialogContent>
      </Dialog>

      <Dialog open={!isKicked && isErrorModalOpen} onOpenChange={setIsErrorModalOpen}>
        <DialogContent className="max-w-md rounded-2xl p-6 text-center pointer-events-auto bg-white dark:bg-slate-950 border-none shadow-2xl">
          <AlertCircle className="w-12 h-12 text-red-600 mx-auto mb-2 animate-pulse" />
          <DialogTitle className="text-lg font-bold dark:text-white">Gagal Mengumpulkan Ujian</DialogTitle>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-2">{errorMessage}</p>
          <div className="mt-6 flex flex-col gap-2">
            <Button
              onClick={() => {
                setIsErrorModalOpen(false);
                handleSubmitExam();
              }}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl h-11 font-bold"
            >
              Coba Kumpulkan Lagi
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setIsErrorModalOpen(false);
                logoutStudent();
              }}
              className="w-full border-red-200 hover:bg-red-50 text-red-600 dark:border-red-900/30 dark:hover:bg-red-950/30 rounded-xl h-11 font-bold"
            >
              Keluar Ujian / Logout
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Custom Preview Image Overlay - Full Screen with Zoom */}
      {previewImage && (
        <ImageZoomOverlay src={previewImage} onClose={() => setPreviewImage(null)} />
      )}

      <Dialog open={!isKicked && isSubmitModalOpen} onOpenChange={setIsSubmitModalOpen}>
        <DialogContent className="max-w-lg rounded-2xl p-6 pointer-events-auto text-center bg-white dark:bg-slate-950 border-none shadow-2xl">
          {(() => {
            const questionStatuses = questions.map((q, idx) => ({
              ...getQuestionStatus(q, answers[q.id]),
              index: idx,
              number: idx + 1,
              id: q.id,
            }));

            const incompleteList = questionStatuses.filter(s => s.isPartiallyAnswered);
            const unansweredList = questionStatuses.filter(s => s.isUnanswered);
            const pendingList = [...incompleteList, ...unansweredList];

            // Calculate flagged questions
            const flaggedQuestionNumbers = questions
              .map((q, idx) => ({ id: q.id, number: idx + 1 }))
              .filter(q => flaggedQuestions[q.id])
              .map(q => q.number);
            const flaggedCount = flaggedQuestionNumbers.length;

            if (pendingList.length > 0) {
              // Has incomplete or unanswered questions
              return (
                <>
                  <div className="mx-auto w-12 h-12 bg-amber-50 dark:bg-amber-950/40 rounded-full flex items-center justify-center mb-2">
                    <AlertCircle className="w-6 h-6 text-amber-600 dark:text-amber-500" />
                  </div>
                  <DialogTitle className="text-lg sm:text-xl font-black text-slate-800 dark:text-white uppercase tracking-tight">
                    Jawaban Belum Lengkap
                  </DialogTitle>
                  <p className="text-slate-500 dark:text-slate-400 text-xs sm:text-sm mt-1">
                    {incompleteList.length > 0 && unansweredList.length > 0 ? (
                      <>Ada <span className="font-bold text-amber-600 dark:text-amber-400">{incompleteList.length} soal belum lengkap</span> dan <span className="font-bold text-amber-600 dark:text-amber-400">{unansweredList.length} soal belum dijawab</span>.</>
                    ) : incompleteList.length > 0 ? (
                      <>Ada <span className="font-bold text-amber-600 dark:text-amber-400">{incompleteList.length} soal belum lengkap</span> dijawab.</>
                    ) : (
                      <>Ada <span className="font-bold text-amber-600 dark:text-amber-400">{unansweredList.length} soal belum dijawab</span>.</>
                    )}
                    {" "}Pilih nomor soal di bawah untuk langsung melengkapinya:
                  </p>

                  <div className="bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-2 sm:p-2.5 mt-4 max-h-[260px] overflow-y-auto space-y-1.5 text-left">
                    {pendingList.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setIsSubmitModalOpen(false);
                          if (item.index !== currentQuestionIndex) {
                            goToQuestion(item.index);
                          }
                        }}
                        className="w-full flex items-center justify-between gap-3 p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-500 dark:hover:border-emerald-500 hover:shadow-sm transition-all group text-left outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span
                            className={`w-7 h-7 sm:w-8 sm:h-8 shrink-0 rounded-lg font-black text-xs flex items-center justify-center border ${
                              item.isPartiallyAnswered
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                                : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {item.number}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                                Soal No. {item.number}
                              </span>
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider ${
                                  item.isPartiallyAnswered
                                    ? "bg-amber-100/80 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/60 dark:border-amber-700/60"
                                    : "bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                                }`}
                              >
                                {item.typeLabel}
                              </span>
                            </div>
                            <p
                              className={`text-[11px] truncate mt-0.5 ${
                                item.isPartiallyAnswered
                                  ? "text-amber-700 dark:text-amber-400 font-medium"
                                  : "text-slate-400 dark:text-slate-500"
                              }`}
                            >
                              {item.missingDetail}
                            </p>
                          </div>
                        </div>
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5 shrink-0 group-hover:translate-x-0.5 transition-transform">
                          Lengkapi <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="mt-5">
                    <Button
                      type="button"
                      onClick={() => {
                        setIsSubmitModalOpen(false);
                        const firstPending = pendingList[0];
                        if (firstPending && firstPending.index !== currentQuestionIndex) {
                          goToQuestion(firstPending.index);
                        }
                      }}
                      className="w-full bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold h-11 text-xs uppercase tracking-wider shadow-md shadow-amber-600/20"
                    >
                      Lengkapi Soal Sekarang
                    </Button>
                  </div>
                </>
              );
            } else if (flaggedCount > 0) {
              // All answered but has flagged questions
              const isSubmitLockedByWindow = submitUnlockRemainingSec > 0 && !isExamOver;
              return (
                <>
                  <AlertCircle className="w-12 h-12 text-amber-500 mx-auto mb-2" />
                  <DialogTitle className="text-lg font-bold dark:text-white">Soal Ditandai</DialogTitle>
                  <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">
                    Ada {flaggedCount} soal yang masih ditandai:
                  </p>
                  <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 rounded-xl p-3 mt-3 max-h-[120px] overflow-y-auto">
                    <div className="flex flex-wrap gap-2 justify-center">
                      {flaggedQuestionNumbers.map((num) => (
                        <span
                          key={num}
                          className="inline-flex items-center justify-center w-8 h-8 bg-amber-500 text-white font-bold text-sm rounded-lg"
                        >
                          {num}
                        </span>
                      ))}
                    </div>
                  </div>
                  {isSubmitLockedByWindow ? (
                    <div className="mt-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 text-left flex items-center gap-2.5">
                      <Lock className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />
                      <div className="text-xs text-amber-900 dark:text-amber-200 leading-snug">
                        <span className="font-bold">Kumpul dibuka pada menit ke-{roomData?.submit_window}.</span>{" "}
                        Terbuka dalam <span className="font-mono font-bold tabular-nums">{formatCountdownMMSS(submitUnlockRemainingSec)}</span>.
                      </div>
                    </div>
                  ) : (
                    <p className="text-slate-600 dark:text-slate-400 text-xs mt-3">
                      Ingin cek ulang atau tetap kumpulkan?
                    </p>
                  )}
                  <div className="mt-4 flex gap-2">
                    <Button
                      variant="outline"
                      onClick={() => setIsSubmitModalOpen(false)}
                      className="flex-1 min-h-[44px] rounded-xl dark:border-slate-800 dark:text-slate-300"
                    >
                      Cek Ulang
                    </Button>
                    <Button
                      disabled={isSyncing || isSubmitLockedByWindow}
                      onClick={() => {
                        setIsSubmitModalOpen(false);
                        handleSubmitExam();
                      }}
                      className={`flex-1 min-h-[44px] rounded-xl font-bold ${
                        isSubmitLockedByWindow
                          ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-not-allowed opacity-90"
                          : "bg-emerald-600 hover:bg-emerald-700 text-white"
                      }`}
                    >
                      {isSyncing
                        ? "Menyimpan..."
                        : isSubmitLockedByWindow
                        ? `Tunggu ${formatCountdownMMSS(submitUnlockRemainingSec)}`
                        : "Tetap Kumpulkan"}
                    </Button>
                  </div>
                </>
              );
            } else {
              // All answered and no flagged questions
              const isSubmitLockedByWindow = submitUnlockRemainingSec > 0 && !isExamOver;
              return (
                <>
                  {isSubmitLockedByWindow ? (
                    <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700/60 flex items-center justify-center mx-auto mb-2">
                      <Lock className="w-6 h-6 text-amber-700 dark:text-amber-300" />
                    </div>
                  ) : (
                    <CheckCircle2 className="w-12 h-12 text-green-600 mx-auto mb-2" />
                  )}
                  <DialogTitle className="text-lg font-bold dark:text-white">
                    {isSubmitLockedByWindow ? "Kumpul Belum Dibuka" : "Kumpulkan Ujian?"}
                  </DialogTitle>
                  {isSubmitLockedByWindow ? (
                    <div className="mt-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                      <p>
                        Kumpul ujian baru dibuka pada <span className="font-bold">menit ke-{roomData?.submit_window}</span>.
                      </p>
                      <p className="mt-1 font-mono font-bold text-sm tabular-nums text-amber-950 dark:text-amber-100">
                        Sisa waktu tunggu: {formatCountdownMMSS(submitUnlockRemainingSec)}
                      </p>
                    </div>
                  ) : (
                    <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">
                      Yakin ingin mengakhiri sekarang?
                    </p>
                  )}
                  <div className="mt-6 flex gap-2">
                    <Button
                      variant="outline"
                      onClick={() => setIsSubmitModalOpen(false)}
                      className="flex-1 min-h-[44px] rounded-xl dark:border-slate-800 dark:text-slate-300"
                    >
                      Batal
                    </Button>
                    <Button
                      disabled={isSyncing || isSubmitLockedByWindow}
                      onClick={() => {
                        setIsSubmitModalOpen(false);
                        handleSubmitExam();
                      }}
                      className={`flex-1 min-h-[44px] rounded-xl font-bold ${
                        isSubmitLockedByWindow
                          ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-not-allowed opacity-90"
                          : "bg-emerald-600 hover:bg-emerald-700 text-white"
                      }`}
                    >
                      {isSyncing
                        ? "Menyimpan..."
                        : isSubmitLockedByWindow
                        ? `Tunggu ${formatCountdownMMSS(submitUnlockRemainingSec)}`
                        : "Kumpulkan"}
                    </Button>
                  </div>
                </>
              );
            }
          })()}
        </DialogContent>
      </Dialog>
      <Dialog open={!isKicked && isAdminFinishedModalOpen} onOpenChange={() => { }}>
        <DialogContent className="max-w-md rounded-[2.5rem] p-8 text-center pointer-events-auto bg-white dark:bg-slate-950 border-none shadow-2xl">
          <div className="w-20 h-20 bg-amber-100 dark:bg-amber-900/20 rounded-3xl flex items-center justify-center mx-auto mb-6">
            <ShieldAlert className="w-10 h-10 text-amber-600 animate-pulse" />
          </div>
          <DialogTitle className="text-2xl font-black text-slate-800 dark:text-white uppercase tracking-tighter mb-4">Ujian Selesai!</DialogTitle>
          <div className="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 mb-6">
            <p className="text-slate-600 dark:text-slate-400 text-sm font-bold leading-relaxed">
              Sesi ujian Anda telah diselesaikan oleh <span className="text-emerald-600">Admin/Pengawas</span>.
              <br /><br />
              Semua jawaban Anda telah tersimpan dengan aman ke sistem.
            </p>
          </div>
          <Button
            onClick={() => {
              isExplicitTerminalExitRef.current = true;
              clearCheatTracking(attempt?.id);
              setIsAdminFinishedModalOpen(false);
              const pr = `${student?.nisn}_${roomId}`;
              sessionStorage.removeItem(`order_${pr}`);
              sessionStorage.removeItem(`currentIndex_${pr}`);
              sessionStorage.removeItem("activeCBTRoomId");
              if (student && roomId) {
                localStorage.removeItem(`pending_sync_${student.id}_${roomId}`);
              }
              if (document.fullscreenElement) {
                document.exitFullscreen().catch(() => {});
              }
              window.location.href = "/exam";
            }}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl h-14 font-black uppercase tracking-widest text-xs shadow-lg shadow-emerald-500/20 active:scale-95 transition-all"
          >
            Selesai & Lihat Hasil
          </Button>
        </DialogContent>
      </Dialog>

      {/* Peringatan Akumulasi Keluar Singkat (< 4.8 detik, batas 10 detik) */}
      {!isKicked && shortPeekNotice !== null && penaltyCountdown === null && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-[9998] pointer-events-none px-4 w-full max-w-md"
          style={{ top: `${Math.max(12, cbtLayout.headerHeight + 8)}px` }}
        >
          <div className="bg-amber-600 text-white rounded-2xl shadow-xl p-3.5 border border-amber-400/40 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center flex-shrink-0 font-black text-xs tabular-nums text-white border border-white/30">
              {(shortPeekNotice.accumulatedMs / 1000).toFixed(1)}s
            </div>
            <div className="flex-1 min-w-0 text-left">
              <p className="font-black text-xs uppercase tracking-wider text-amber-100 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-white shrink-0" /> Peringatan Keluar Singkat
              </p>
              <p className="text-[11px] font-semibold text-white/95 leading-tight mt-0.5">
                Akumulasi di luar layar {(shortPeekNotice.accumulatedMs / 1000).toFixed(1)}d / {(CHEAT_SHORT_PEEK_BUDGET_MS / 1000).toFixed(0)}d. Keluar berulang akan dicatat sebagai pelanggaran.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Peringatan Hitung Mundur Penalti 5 Detik */}
      {!isKicked && penaltyCountdown !== null && (
        <div className="fixed inset-0 z-[9999] pointer-events-none flex items-start justify-center p-4 sm:p-6 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-rose-600 text-white rounded-2xl shadow-2xl p-4 sm:p-5 max-w-md w-full border border-rose-400/30 flex items-center gap-4 animate-bounce pointer-events-auto">
            <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center flex-shrink-0 font-black text-2xl tabular-nums text-white border border-white/30 shadow-inner">
              {penaltyCountdown}s
            </div>
            <div className="flex-1 min-w-0 text-left">
              <p className="font-black text-sm uppercase tracking-wider text-rose-100 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-white animate-pulse" /> Peringatan Keamanan
              </p>
              <p className="text-xs font-semibold text-white/90 leading-tight mt-0.5">
                Kembali ke lembar ujian sekarang! Penalti pelanggaran akan dicatat dalam {penaltyCountdown} detik.
              </p>
            </div>
          </div>
        </div>
      )}

      <Dialog
        open={!isKicked && isCheatWarningOpen}
        onOpenChange={(open) => {
          // Jangan izinkan modal ditutup oleh klik luar atau tombol escape
          if (!open) return;
          setIsCheatWarningOpen(open);
        }}
      >
        <DialogContent
          hideClose
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
          className="max-w-xs rounded-[2rem] p-6 text-center border-none shadow-2xl pointer-events-auto bg-white dark:bg-slate-950 z-[10000]"
        >
          <AlertCircle className="w-16 h-16 text-red-600 mx-auto mb-4 animate-pulse" />
          <DialogTitle className="text-xl font-black text-red-600 uppercase tracking-tighter">Pelanggaran!</DialogTitle>
          <div className="space-y-3 mt-2">
            <p className="text-slate-500 dark:text-slate-400 text-xs font-bold leading-relaxed">DILARANG pindah aplikasi atau membuka tab lain selama ujian!</p>
            <div className="bg-red-50 dark:bg-red-950/20 p-3 rounded-2xl border border-red-100 dark:border-red-900/30">
              <span className="text-[10px] uppercase font-black text-red-700 dark:text-red-400 tracking-widest block mb-1">Pelanggaran Anda</span>
              <span className="text-2xl font-black text-red-600 dark:text-red-500">
                {(() => {
                  const { active } = getCheatMeta(attempt, answersRef.current);
                  const baseLimit = roomData?.cheat_limit || 3;
                  return `${active} / ${baseLimit}`;
                })()}
              </span>
              {(() => {
                const { total, baseline } = getCheatMeta(attempt, answersRef.current);
                return baseline > 0 ? (
                  <span className="block text-[10px] font-bold text-slate-400 mt-1">
                    Total riwayat: {total}x
                  </span>
                ) : null;
              })()}
            </div>
          </div>
          <Button onClick={() => {
            setIsCheatWarningOpen(false);
            isCheatWarningOpenRef.current = false;
            try { CheatAlert.stopAlarm(); } catch (err) { }
          }} className="w-full bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-black uppercase tracking-widest h-12 rounded-2xl mt-6 transition-colors shadow-lg shadow-emerald-600/20">SAYA MENGERTI</Button>
        </DialogContent>
      </Dialog>

      {/* Student Profile Dialog */}
      <StudentProfileDialog
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
      />

      {/* Modal Blokir Mode Game (Game Turbo / Game Booster) */}
      <Dialog open={isGameModeBlocked} onOpenChange={() => {}}>
        <DialogContent className="max-w-sm rounded-[2rem] p-6 text-center border-none shadow-2xl pointer-events-auto bg-white dark:bg-slate-950">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto mb-4">
            <GamepadIcon className="w-8 h-8 animate-bounce" />
          </div>
          <DialogTitle className="text-xl font-black text-amber-600 dark:text-amber-400 uppercase tracking-tight">
            Mode Game Terdeteksi!
          </DialogTitle>
          <div className="space-y-3 mt-2 text-left">
            <p className="text-slate-600 dark:text-slate-300 text-xs font-medium leading-relaxed">
              Perangkat Anda mendeteksi <strong>Mode Game / Game Turbo / Game Booster</strong> aktif. Demi integritas ujian, fitur ini <strong>dilarang</strong> karena dapat memicu floating window / macro.
            </p>
            <div className="bg-amber-50 dark:bg-amber-950/30 p-3 rounded-xl border border-amber-200 dark:border-amber-900/40 text-[11px] text-amber-800 dark:text-amber-300 space-y-1">
              <p className="font-bold">Langkah Penonaktifan:</p>
              <p>1. Buka aplikasi <strong>Keamanan / Game Space / Pengaturan Game</strong> di HP Anda.</p>
              <p>2. Cari <strong>Game Turbo / Game Booster</strong>, lalu <strong>hapus / nonaktifkan</strong> aplikasi ujian ini dari daftar game.</p>
              <p>3. Muat ulang halaman ujian dengan menekan tombol di bawah.</p>
            </div>
          </div>
          <Button
            onClick={() => {
              isExplicitTerminalExitRef.current = true;
              clearCheatTracking(attempt?.id);
              window.location.reload();
            }}
            className="w-full bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white font-black uppercase tracking-widest h-12 rounded-2xl mt-5 transition-colors shadow-lg shadow-amber-600/20"
          >
            PERIKSA ULANG & MUAT ULANG
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default CBTPage;
