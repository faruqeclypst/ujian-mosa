export interface WarmupRoomMeta {
  id: string;
  room_name?: string;
  examTitle?: string;
  subject?: string;
  teacherName?: string;
  duration?: number;
  cheat_limit?: number;
}

export interface CBTWarmupState {
  stage: "simulation" | "countdown" | "done";
  simIndex: number;
  answers: Record<string, any>;
  flagged: Record<string, boolean>;
  simDeadline: number;
  countdownDeadline: number | null;
  isAgreed: boolean;
  roomMeta?: WarmupRoomMeta;
  updatedAt: number;
}

export const SIMULATION_DURATION_SECONDS = 180;
export const CONFIRM_WAIT_SECONDS = 30;
const WARMUP_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function getWarmupStorageKey(studentId: string, roomId: string): string {
  return `cbt_warmup_${studentId}_${roomId}`;
}

export function getActiveRoomFallbackKey(studentId: string): string {
  return `cbt_active_room_${studentId}`;
}

export function extractWarmupRoomMeta(room: any): WarmupRoomMeta {
  return {
    id: String(room?.id || ""),
    room_name: room?.room_name || room?.examTitle || room?.name || "Ruang Ujian",
    examTitle: room?.examTitle || room?.room_name || room?.name || "Ujian",
    subject: room?.subject || room?.subjectName || room?.subject_name || "Ujian",
    teacherName: room?.teacherName || "",
    duration: Number(room?.duration) || 60,
    cheat_limit: Number(room?.cheat_limit) || 3,
  };
}

export function createInitialWarmupState(
  room?: any,
  stage: CBTWarmupState["stage"] = "simulation"
): CBTWarmupState {
  const now = Date.now();
  return {
    stage,
    simIndex: 0,
    answers: {},
    flagged: {},
    simDeadline: now + SIMULATION_DURATION_SECONDS * 1000,
    countdownDeadline: stage === "countdown" ? now + CONFIRM_WAIT_SECONDS * 1000 : null,
    isAgreed: false,
    roomMeta: room ? extractWarmupRoomMeta(room) : undefined,
    updatedAt: now,
  };
}

export function loadWarmupState(studentId?: string, roomId?: string): CBTWarmupState | null {
  if (typeof window === "undefined" || !studentId || !roomId) return null;
  try {
    const raw = localStorage.getItem(getWarmupStorageKey(studentId, roomId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CBTWarmupState;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.updatedAt && Date.now() - parsed.updatedAt > WARMUP_MAX_AGE_MS) {
      localStorage.removeItem(getWarmupStorageKey(studentId, roomId));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveWarmupState(
  studentId: string | undefined,
  roomId: string | undefined,
  state: CBTWarmupState
): void {
  if (typeof window === "undefined" || !studentId || !roomId) return;
  try {
    const next: CBTWarmupState = {
      ...state,
      updatedAt: Date.now(),
    };
    localStorage.setItem(getWarmupStorageKey(studentId, roomId), JSON.stringify(next));
  } catch {
    // Ignore storage quota issues cleanly
  }
}

export function clearWarmupState(studentId?: string, roomId?: string): void {
  if (typeof window === "undefined" || !studentId) return;
  try {
    if (roomId) {
      localStorage.removeItem(getWarmupStorageKey(studentId, roomId));
    }
    localStorage.removeItem(getActiveRoomFallbackKey(studentId));
  } catch {
    // Ignore storage issues cleanly
  }
}

/**
 * Mengunci scroll level-dokumen (html, body, #root) saat mode CBT / Simulasi aktif
 * agar WKWebView iOS (termasuk Safe Exam Browser) tidak menggeser/memantul seluruh
 * halaman naik-turun dan header/footer tetap diam pada posisinya.
 */
export function lockViewportDocumentScroll(): () => void {
  if (typeof document === "undefined") return () => {};
  const html = document.documentElement;
  const body = document.body;
  const root = document.getElementById("root");
  const prev = {
    htmlOverflow: html.style.overflow,
    htmlHeight: html.style.height,
    htmlOverscroll: html.style.overscrollBehavior,
    bodyOverflow: body.style.overflow,
    bodyPosition: body.style.position,
    bodyInset: body.style.inset,
    bodyWidth: body.style.width,
    bodyHeight: body.style.height,
    bodyOverscroll: body.style.overscrollBehavior,
    rootHeight: root?.style.height ?? "",
    rootOverflow: root?.style.overflow ?? "",
  };

  html.style.overflow = "hidden";
  html.style.height = "100%";
  html.style.overscrollBehavior = "none";

  body.style.overflow = "hidden";
  body.style.position = "fixed";
  body.style.inset = "0";
  body.style.width = "100%";
  body.style.height = "100%";
  body.style.overscrollBehavior = "none";

  if (root) {
    root.style.height = "100%";
    root.style.overflow = "hidden";
  }

  window.scrollTo(0, 0);

  return () => {
    html.style.overflow = prev.htmlOverflow;
    html.style.height = prev.htmlHeight;
    html.style.overscrollBehavior = prev.htmlOverscroll;
    body.style.overflow = prev.bodyOverflow;
    body.style.position = prev.bodyPosition;
    body.style.inset = prev.bodyInset;
    body.style.width = prev.bodyWidth;
    body.style.height = prev.bodyHeight;
    body.style.overscrollBehavior = prev.bodyOverscroll;
    if (root) {
      root.style.height = prev.rootHeight;
      root.style.overflow = prev.rootOverflow;
    }
  };
}
