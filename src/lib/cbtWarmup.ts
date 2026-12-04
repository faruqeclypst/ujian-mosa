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

export function getCheatLeftModeKey(attemptId: string): string {
  return `cbt_left_mode_${attemptId}`;
}

export function getCheatReloadSessionKey(attemptId: string): string {
  return `cbt_reload_at_${attemptId}`;
}

export function getSebTabSessionKey(attemptId: string): string {
  return `cbt_seb_tab_${attemptId}`;
}

export function isIosSafeExamBrowser(
  uaOverride?: string,
  hasSebGlobalOverride?: boolean
): boolean {
  if (uaOverride === undefined && typeof navigator === "undefined") return false;
  const ua = uaOverride ?? (navigator.userAgent || "");
  const maxTouchPoints =
    typeof navigator !== "undefined" ? navigator.maxTouchPoints || 0 : 0;
  const isIOSDevice =
    /iPhone|iPad|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  const hasSebGlobal =
    hasSebGlobalOverride ??
    Boolean(typeof window !== "undefined" && (window as { SafeExamBrowser?: unknown }).SafeExamBrowser);
  const isSEB = /SafeExamBrowser|\bSEB\//i.test(ua) || hasSebGlobal;
  return isIOSDevice && isSEB;
}

export function detectNavigationType(): string {
  if (typeof window === "undefined" || typeof performance === "undefined") return "navigate";
  try {
    const entries = performance.getEntriesByType?.("navigation") as
      | PerformanceNavigationTiming[]
      | undefined;
    if (entries && entries.length > 0 && entries[0]?.type) {
      return entries[0].type;
    }
    const legacyNav = (performance as unknown as { navigation?: { type?: number } }).navigation;
    if (legacyNav?.type === 1) return "reload";
  } catch {}
  return "navigate";
}

export function getNavigationOriginMs(): number {
  if (typeof performance === "undefined") return Date.now();
  if (typeof performance.timeOrigin === "number" && performance.timeOrigin > 0) {
    return performance.timeOrigin;
  }
  const legacyTiming = (performance as unknown as { timing?: { navigationStart?: number } }).timing;
  if (legacyTiming?.navigationStart && legacyTiming.navigationStart > 0) {
    return legacyTiming.navigationStart;
  }
  return Date.now();
}

/**
 * Membedakan refresh halaman murni (F5 / tombol reload browser / reload SEB)
 * dengan aksi keluar-masuk tab/aplikasi atau tutup paksa APK.
 */
export function isRefreshDeparture(params: {
  isInitialLoadCheck: boolean;
  navType: string;
  navigationOriginMs: number;
  departureMs: number;
  mode: string | null;
  reloadAtMs: number | null;
  isIosSeB?: boolean;
  hasSebTabMarker?: boolean;
}): boolean {
  const {
    isInitialLoadCheck,
    navType,
    navigationOriginMs,
    departureMs,
    mode,
    reloadAtMs,
    isIosSeB,
    hasSebTabMarker,
  } = params;
  if (!isInitialLoadCheck) {
    return false;
  }
  const isReloadNav = navType === "reload";
  const hasReloadSession = !!(reloadAtMs && reloadAtMs > 0);
  // Di iOS SEB (WKWebView), tombol Reload SEB dapat melaporkan navType "navigate"
  // atau memakan waktu >2.5 detik di jaringan lambat, namun sessionStorage bertahan
  // selama reload di tab SEB yang sama (sedangkan force-close SEB menghapus sessionStorage).
  if (isIosSeB && (isReloadNav || hasReloadSession || hasSebTabMarker)) {
    return true;
  }
  if (!isReloadNav && !hasReloadSession) {
    return false;
  }
  if (mode === "unload" && (!navigationOriginMs || departureMs <= navigationOriginMs + 1000)) {
    return true;
  }
  const msBeforeOrigin = navigationOriginMs - departureMs;
  const rightBeforeOrigin =
    navigationOriginMs > 0 && msBeforeOrigin >= -500 && msBeforeOrigin <= 2500;
  const msBeforeUnload = reloadAtMs ? reloadAtMs - departureMs : Infinity;
  const rightBeforeUnload =
    !!(reloadAtMs && reloadAtMs > 0 && msBeforeUnload >= -200 && msBeforeUnload <= 2500);
  return isReloadNav && (rightBeforeOrigin || rightBeforeUnload);
}

let activeViewportLocks = 0;
let releaseViewportLockImpl: (() => void) | null = null;

/**
 * Mengunci scroll level-dokumen (html, body, #root) serta mencegah rubber-band
 * WKWebView iOS (termasuk Safe Exam Browser) tanpa memakai position:fixed pada body
 * agar posisi header & bottom bar fixed tetap stabil terhadap viewport.
 */
export function lockViewportDocumentScroll(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  activeViewportLocks += 1;
  if (activeViewportLocks > 1) {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      activeViewportLocks = Math.max(0, activeViewportLocks - 1);
      if (activeViewportLocks === 0 && releaseViewportLockImpl) {
        releaseViewportLockImpl();
        releaseViewportLockImpl = null;
      }
    };
  }

  const html = document.documentElement;
  const body = document.body;
  const root = document.getElementById("root");
  const prev = {
    htmlOverflow: html.style.overflow,
    htmlHeight: html.style.height,
    htmlOverscroll: html.style.overscrollBehavior,
    bodyOverflow: body.style.overflow,
    bodyHeight: body.style.height,
    bodyMargin: body.style.margin,
    bodyOverscroll: body.style.overscrollBehavior,
    rootHeight: root?.style.height ?? "",
    rootOverflow: root?.style.overflow ?? "",
  };

  html.style.overflow = "hidden";
  html.style.height = "100%";
  html.style.overscrollBehavior = "none";

  body.style.overflow = "hidden";
  body.style.height = "100%";
  body.style.margin = "0";
  body.style.overscrollBehavior = "none";

  if (root) {
    root.style.height = "100%";
    root.style.overflow = "hidden";
  }

  let startX = 0;
  let startY = 0;
  let lastY = 0;
  let focusResetTimer: ReturnType<typeof setTimeout> | null = null;

  const isEditingElement = (el: Element | null): boolean => {
    if (!el) return false;
    const htmlEl = el as HTMLElement;
    return (
      el.tagName === "INPUT" ||
      el.tagName === "TEXTAREA" ||
      el.tagName === "SELECT" ||
      htmlEl.isContentEditable
    );
  };

  const resetWindowScroll = () => {
    if (isEditingElement(document.activeElement)) return;
    if (window.scrollY !== 0 || window.scrollX !== 0) {
      window.scrollTo(0, 0);
    }
  };

  const onFocusOut = () => {
    if (focusResetTimer) clearTimeout(focusResetTimer);
    focusResetTimer = setTimeout(resetWindowScroll, 80);
  };

  const resolveElement = (target: EventTarget | null): Element | null => {
    if (target instanceof Element) return target;
    if (target && typeof target === "object" && "parentElement" in target) {
      return (target as Node).parentElement;
    }
    return null;
  };

  const findScrollableY = (target: EventTarget | null): HTMLElement | null => {
    let cur = resolveElement(target);
    let fallbackCbtScroller: HTMLElement | null = null;
    while (cur && cur !== body && cur !== html) {
      if (cur instanceof HTMLElement) {
        if (cur.dataset?.cbtScroll === "true") {
          fallbackCbtScroller = cur;
          if (cur.scrollHeight > cur.clientHeight + 1) {
            return cur;
          }
        } else {
          const oy = window.getComputedStyle(cur).overflowY;
          // Abaikan wrapper horizontal-only (mis. overflow-x-auto di tabel Benar/Salah atau Matriks)
          // yang menurut CSS spec ikut berstatus computed overflowY:"auto" walau scrollHeight === clientHeight.
          if (
            (oy === "auto" || oy === "scroll") &&
            cur.scrollHeight > cur.clientHeight + 1
          ) {
            return cur;
          }
        }
      }
      cur = cur.parentElement;
    }
    return fallbackCbtScroller;
  };

  const findScrollableX = (target: EventTarget | null): HTMLElement | null => {
    let cur = resolveElement(target);
    while (cur && cur !== body && cur !== html) {
      if (cur instanceof HTMLElement) {
        const ox = window.getComputedStyle(cur).overflowX;
        if ((ox === "auto" || ox === "scroll") && cur.scrollWidth > cur.clientWidth + 1) {
          return cur;
        }
      }
      cur = cur.parentElement;
    }
    return null;
  };

  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 1) {
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      lastY = startY;
    }
  };

  const onTouchMove = (e: TouchEvent) => {
    if (e.touches.length !== 1 || !e.cancelable) return;
    const targetEl = resolveElement(e.target);
    if (
      targetEl?.closest(
        "input, textarea, select, [contenteditable='true'], [data-allow-touch-move='true'], .touch-none"
      )
    ) {
      return;
    }

    const currentX = e.touches[0].clientX;
    const currentY = e.touches[0].clientY;
    const totalDx = Math.abs(currentX - startX);
    const totalDy = Math.abs(currentY - startY);
    const deltaY = currentY - lastY;
    lastY = currentY;

    // Izinkan geser horizontal murni pada tabel atau rumus lebar
    if (totalDx > totalDy && findScrollableX(e.target)) {
      return;
    }

    const scroller = findScrollableY(e.target);
    if (!scroller) {
      e.preventDefault();
      return;
    }

    const maxScroll = scroller.scrollHeight - scroller.clientHeight;
    if (maxScroll <= 1) {
      e.preventDefault();
      return;
    }

    if (deltaY > 0 && scroller.scrollTop <= 0) {
      e.preventDefault();
      return;
    }
    if (deltaY < 0 && scroller.scrollTop >= maxScroll - 1) {
      e.preventDefault();
    }
  };

  window.scrollTo(0, 0);
  window.addEventListener("scroll", resetWindowScroll, { passive: true });
  document.addEventListener("focusout", onFocusOut, { passive: true });
  document.addEventListener("touchstart", onTouchStart, { passive: true });
  document.addEventListener("touchmove", onTouchMove, { passive: false });

  releaseViewportLockImpl = () => {
    if (focusResetTimer) clearTimeout(focusResetTimer);
    window.removeEventListener("scroll", resetWindowScroll);
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("touchstart", onTouchStart);
    document.removeEventListener("touchmove", onTouchMove);

    html.style.overflow = prev.htmlOverflow;
    html.style.height = prev.htmlHeight;
    html.style.overscrollBehavior = prev.htmlOverscroll;
    body.style.overflow = prev.bodyOverflow;
    body.style.height = prev.bodyHeight;
    body.style.margin = prev.bodyMargin;
    body.style.overscrollBehavior = prev.bodyOverscroll;
    if (root) {
      root.style.height = prev.rootHeight;
      root.style.overflow = prev.rootOverflow;
    }
  };

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeViewportLocks = Math.max(0, activeViewportLocks - 1);
    if (activeViewportLocks === 0 && releaseViewportLockImpl) {
      releaseViewportLockImpl();
      releaseViewportLockImpl = null;
    }
  };
}
