export interface CheatMetaSummary {
  total: number;
  baseline: number;
  active: number;
  unlockCount: number;
}

function parseTimestampMs(raw: unknown): number | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const isoCandidate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(trimmed)
    ? trimmed.replace(" ", "T") + (trimmed.includes("Z") || trimmed.includes("+") ? "" : "Z")
    : trimmed;
  const ms = new Date(isoCandidate).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function isAttemptFinishedStatus(status?: string): boolean {
  return status === "finished" || status === "submitted" || status === "graded";
}

export function getAttemptStartMs(attempt: any): number | null {
  if (!attempt) return null;
  return (
    parseTimestampMs(attempt.startedAt) ??
    parseTimestampMs(attempt.startTime) ??
    parseTimestampMs(attempt.start_time) ??
    parseTimestampMs(attempt.created)
  );
}

export function getAttemptEndMs(attempt: any): number | null {
  if (!attempt) return null;
  const explicitEnd =
    parseTimestampMs(attempt.submitTime) ?? parseTimestampMs(attempt.submittedAt);
  if (explicitEnd !== null) return explicitEnd;
  if (isAttemptFinishedStatus(attempt.status)) {
    return parseTimestampMs(attempt.updated) ?? parseTimestampMs(attempt.created);
  }
  return null;
}

/**
 * Menghitung durasi pengerjaan yang terpakai (ms) dari waktu mulai hingga selesai/sekarang.
 */
export function getAttemptUsedMs(attempt: any, room?: any, nowMs: number = Date.now()): number | null {
  if (!attempt) return null;
  const startMs = getAttemptStartMs(attempt);
  const durationMs = (Number(room?.duration) || 0) * 60 * 1000;

  if (isAttemptFinishedStatus(attempt.status)) {
    const endMs = getAttemptEndMs(attempt);
    if (startMs !== null && endMs !== null && endMs >= startMs) {
      const diff = endMs - startMs;
      return durationMs > 0 ? Math.min(diff, durationMs) : diff;
    }
    const recordedUsedSec = Number(attempt.usedTime);
    if (Number.isFinite(recordedUsedSec) && recordedUsedSec > 0) {
      const ms = recordedUsedSec * 1000;
      return durationMs > 0 ? Math.min(ms, durationMs) : ms;
    }
    if (startMs !== null && endMs !== null) {
      return Math.max(0, endMs - startMs);
    }
    return null;
  }

  if (attempt.status === "ongoing" || attempt.status === "LOCKED") {
    if (startMs === null) return null;
    const diff = Math.max(0, nowMs - startMs);
    return durationMs > 0 ? Math.min(diff, durationMs) : diff;
  }

  return null;
}

/**
 * Menghitung sisa waktu ujian siswa (ms) untuk status ongoing, terkunci, maupun selesai.
 */
export function getAttemptRemainingMs(attempt: any, room?: any, nowMs: number = Date.now()): number | null {
  if (!attempt) return null;
  const durationMs = (Number(room?.duration) || 0) * 60 * 1000;
  if (durationMs <= 0) return null;

  if (attempt.status === "ongoing" || attempt.status === "LOCKED") {
    const startMs = getAttemptStartMs(attempt);
    if (startMs === null) return null;
    return Math.max(0, startMs + durationMs - nowMs);
  }

  if (isAttemptFinishedStatus(attempt.status)) {
    const usedMs = getAttemptUsedMs(attempt, room, nowMs);
    if (usedMs === null) return null;
    return Math.max(0, durationMs - usedMs);
  }

  return null;
}

export function formatClockDuration(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  return hrs > 0
    ? `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
    : `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatShortDurationId(ms: number): string {
  const totalSecs = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  return hrs > 0 ? `${hrs}j ${mins}m ${secs}d` : `${mins}m ${secs}d`;
}

/**
 * Membaca total riwayat pelanggaran (`cheatCount` yang selalu dipertahankan)
 * sekaligus jumlah pelanggaran aktif di siklus kunci saat ini setelah dibuka pengawas.
 */
export function getCheatMeta(attempt: any, fallbackAnswers?: any): CheatMetaSummary {
  const total = Math.max(0, Number(attempt?.cheatCount) || 0);
  const meta =
    (attempt?.answers && typeof attempt.answers === "object" ? attempt.answers.__meta : null) ||
    (fallbackAnswers && typeof fallbackAnswers === "object" ? fallbackAnswers.__meta : null) ||
    {};
  const rawBaseline = Number(meta?.cheatBaseline) || 0;
  const baseline = Math.min(total, Math.max(0, rawBaseline));
  const unlockCount = Math.max(0, Number(meta?.unlockCount) || 0);
  const active = Math.max(0, total - baseline);
  return { total, baseline, active, unlockCount };
}

export function formatCheatExcelLabel(attempt: any): string | number {
  if (!attempt) return "-";
  const { total, unlockCount } = getCheatMeta(attempt);
  if (total <= 0) return 0;
  const notes: string[] = [];
  if (unlockCount > 0) notes.push(`Dibuka ${unlockCount}x`);
  if (attempt.status === "LOCKED") notes.push("Terkunci");
  return notes.length > 0 ? `${total}x (${notes.join(", ")})` : `${total}x`;
}

export function formatUsedExcel(attempt: any, room?: any, nowMs: number = Date.now()): string {
  const usedMs = getAttemptUsedMs(attempt, room, nowMs);
  return usedMs === null ? "-" : formatShortDurationId(usedMs);
}

export function formatRemainingExcel(attempt: any, room?: any, nowMs: number = Date.now()): string {
  const remMs = getAttemptRemainingMs(attempt, room, nowMs);
  if (remMs === null) return "-";
  return remMs <= 0 ? "0m 0d (Habis)" : formatShortDurationId(remMs);
}

/**
 * Membangun payload update saat pengawas membuka kunci atau mereset batas cheat:
 * `cheatCount` TIDAK pernah di-nol-kan agar riwayat pelanggaran tetap tercatat permanen,
 * melainkan `answers.__meta.cheatBaseline` digeser ke `cheatCount` saat ini.
 */
export function buildUnlockCheatPatch(
  attempt: any,
  options?: {
    newStatus?: string;
    incrementUnlock?: boolean;
    extraFields?: Record<string, any>;
  }
): Record<string, any> {
  const currentCheat = Math.max(0, Number(attempt?.cheatCount) || 0);
  const rawAnswers =
    attempt?.answers && typeof attempt.answers === "object" && !Array.isArray(attempt.answers)
      ? attempt.answers
      : {};
  const prevMeta =
    rawAnswers.__meta && typeof rawAnswers.__meta === "object" ? rawAnswers.__meta : {};
  const prevUnlocks = Math.max(0, Number(prevMeta.unlockCount) || 0);
  const shouldIncrementUnlock =
    options?.incrementUnlock ?? (attempt?.status === "LOCKED");

  const nextMeta = {
    ...prevMeta,
    cheatBaseline: currentCheat,
    unlockCount: shouldIncrementUnlock ? prevUnlocks + 1 : prevUnlocks,
    lastUnlockedAt: new Date().toISOString(),
  };

  return {
    ...(options?.newStatus ? { status: options.newStatus } : {}),
    answers: {
      ...rawAnswers,
      __meta: nextMeta,
    },
    ...(options?.extraFields || {}),
  };
}
