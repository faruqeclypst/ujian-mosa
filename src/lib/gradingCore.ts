export type CanonicalQuestionType =
  | "pilihan_ganda"
  | "pilihan_ganda_kompleks"
  | "benar_salah"
  | "menjodohkan"
  | "isian_singkat"
  | "uraian"
  | "urutkan"
  | "drag_drop"
  | "klasifikasi"
  | "matriks"
  | "isian_rumpang"
  | "hotspot";

export const QUESTION_TYPE_MAP: Record<string, CanonicalQuestionType> = {
  multiple_choice: "pilihan_ganda",
  pilihan_ganda: "pilihan_ganda",
  complex_multiple_choice: "pilihan_ganda_kompleks",
  complex_choice: "pilihan_ganda_kompleks",
  pilihan_ganda_kompleks: "pilihan_ganda_kompleks",
  short_answer: "isian_singkat",
  isian_singkat: "isian_singkat",
  isian: "isian_singkat",
  essay: "uraian",
  uraian: "uraian",
  true_false: "benar_salah",
  benar_salah: "benar_salah",
  matching: "menjodohkan",
  menjodohkan: "menjodohkan",
  ordering: "urutkan",
  sequence: "urutkan",
  urutkan: "urutkan",
  drag_drop: "drag_drop",
  klasifikasi: "klasifikasi",
  matriks: "matriks",
  isian_rumpang: "isian_rumpang",
  cloze: "isian_rumpang",
  fill_blank: "isian_rumpang",
  fill_in_the_blank: "isian_rumpang",
  rumpang: "isian_rumpang",
  hotspot: "hotspot",
};

const FRACTION_MAP: Record<string, string> = {
  "½": "1/2",
  "⅓": "1/3",
  "⅔": "2/3",
  "¼": "1/4",
  "¾": "3/4",
  "⅕": "1/5",
  "⅖": "2/5",
  "⅗": "3/5",
  "⅘": "4/5",
  "⅙": "1/6",
  "⅚": "5/6",
  "⅛": "1/8",
  "⅜": "3/8",
  "⅝": "5/8",
  "⅞": "7/8",
};

const APOSTROPHE_RE = /['’‘`ʼʻˈ′]/g;
const EDGE_PUNCTUATION_RE = /^[.,;:!?"“”„]+|[.,;:!?"“”„]+$/g;

/** Strip HTML tags and common entities into plain text. */
export const stripHtmlToPlain = (raw: unknown): string => {
  if (raw === null || raw === undefined) return "";
  return String(raw)
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
};

/**
 * Light deterministic normalization for short-answer and cloze blanks:
 * trims whitespace, strips edge punctuation and apostrophe/hamzah variants,
 * maps Unicode vulgar fractions (e.g. ½ -> 1/2), and tightens spaces in a/b.
 */
export const normalizeShortText = (raw: unknown, caseSensitive = false): string => {
  if (raw === null || raw === undefined) return "";
  let s = stripHtmlToPlain(raw);
  if (!s) return "";

  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    out += FRACTION_MAP[ch] ?? ch;
  }

  s = out
    .replace(APOSTROPHE_RE, "")
    .replace(/(\d)\s*\/\s*(\d)/g, "$1/$2")
    .replace(/\s+/g, " ")
    .trim()
    .replace(EDGE_PUNCTUATION_RE, "")
    .trim();

  return caseSensitive ? s : s.toLowerCase();
};

/**
 * Split comma/semicolon/pipe-separated accepted answers while preserving
 * decimal or thousand commas strictly between digits (e.g. "2,5" or "1.000,50").
 */
export const splitAnswerAlternatives = (raw: string | string[] | null | undefined): string[] => {
  if (raw === null || raw === undefined) return [];
  if (Array.isArray(raw)) {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of raw) {
      const subParts = splitAnswerAlternatives(String(item ?? ""));
      for (const token of subParts) {
        if (token && !seen.has(token)) {
          seen.add(token);
          result.push(token);
        }
      }
    }
    return result;
  }

  const text = String(raw).trim();
  if (!text) return [];

  const parts: string[] = [];
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const isDelimiter = ch === ";" || ch === "|";
    const prevIsDigit = i > 0 && text[i - 1] >= "0" && text[i - 1] <= "9";
    const nextIsDigit = i + 1 < text.length && text[i + 1] >= "0" && text[i + 1] <= "9";
    const isSeparatorComma = ch === "," && !(prevIsDigit && nextIsDigit);

    if (isDelimiter || isSeparatorComma) {
      const token = current.trim();
      if (token) parts.push(token);
      current = "";
    } else {
      current += ch;
    }
  }
  const tail = current.trim();
  if (tail) parts.push(tail);

  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const p of parts) {
    if (!seen.has(p)) {
      seen.add(p);
      deduped.push(p);
    }
  }
  return deduped;
};

/** Match student answer against accepted answer key string or array using light normalization. */
export const isShortAnswerMatch = (
  studentAns: unknown,
  expectedKey: string | string[] | null | undefined,
  caseSensitive = false
): boolean => {
  const given = normalizeShortText(studentAns, caseSensitive);
  if (!given) return false;

  const alternatives = splitAnswerAlternatives(expectedKey);
  if (typeof expectedKey === "string" && expectedKey.trim()) {
    const whole = expectedKey.trim();
    if (!alternatives.includes(whole)) alternatives.unshift(whole);
  }

  for (const alt of alternatives) {
    const exp = normalizeShortText(alt, caseSensitive);
    if (exp && given === exp) return true;
  }
  return false;
};

/** Parse boolean or fractional [0..1] override value into a clamped score, or null if unset. */
export const parseOverrideScore = (overrideVal: unknown): number | null => {
  if (overrideVal === undefined || overrideVal === null) return null;
  if (typeof overrideVal === "boolean") return overrideVal ? 1 : 0;
  if (typeof overrideVal === "number" && !Number.isNaN(overrideVal)) {
    const normalized = overrideVal > 1 && overrideVal <= 100 ? overrideVal / 100 : overrideVal;
    return Math.max(0, Math.min(1, Math.round(normalized * 1000) / 1000));
  }
  return null;
};

/** Merge overrides from attempt.overrides and attempt.answers.__overrides__. */
export const extractOverrides = (attempt: any): Record<string, any> => {
  if (!attempt) return {};
  let fromField: Record<string, any> = {};
  try {
    fromField = typeof attempt.overrides === "string"
      ? JSON.parse(attempt.overrides)
      : (attempt.overrides || {});
  } catch {
    fromField = {};
  }
  let answersObj: Record<string, any> = {};
  try {
    answersObj = typeof attempt.answers === "string"
      ? JSON.parse(attempt.answers)
      : (attempt.answers || {});
  } catch {
    answersObj = {};
  }
  const fromAnswers = (answersObj as any)?.__overrides__ || {};
  return { ...fromAnswers, ...fromField };
};

/** Resolve canonical question type from question object. */
export const getCanonicalQuestionType = (q: any): CanonicalQuestionType => {
  const raw = String(q?.type || q?.field || "pilihan_ganda").toLowerCase().trim();
  return QUESTION_TYPE_MAP[raw] || "pilihan_ganda";
};

/** Only uraian/essay requires subjective manual/AI grading; all others (incl. isian_singkat) are objective. */
export const isEssayQuestion = (q: any): boolean => getCanonicalQuestionType(q) === "uraian";

/** Retrieve per-blank override map (`${q.id}__blanks`) for a cloze question. */
export const getBlankOverrides = (
  overrides: Record<string, any> | undefined,
  qId: string
): Record<string, boolean> => {
  const raw = overrides?.[`${qId}__blanks`];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, boolean>;
};

export interface ClozeBlankEval {
  id: string;
  num: number;
  userVal: string;
  expected: string;
  isMatch: boolean;
  isOverridden: boolean;
  overrideVal?: boolean;
}

/** Evaluate every blank in an isian_rumpang question, respecting per-blank overrides. */
export const evaluateClozeBlanks = (
  q: any,
  ans: any,
  overrides?: Record<string, any>
): { items: ClozeBlankEval[]; matchCount: number; score: number } => {
  const blanks = q?.blanks || q?.choices?.blanks || q?.options?.blanks || [];
  if (!Array.isArray(blanks) || blanks.length === 0) {
    return { items: [], matchCount: 0, score: 0 };
  }
  const ansObj = ans !== null && typeof ans === "object" && !Array.isArray(ans) ? ans : {};
  const blankOverrides = getBlankOverrides(overrides, q.id);

  let matchCount = 0;
  const items: ClozeBlankEval[] = blanks.map((bl: any, idx: number) => {
    const bid = String(bl?.id ?? idx);
    const given = String(ansObj[bid] ?? "").trim();
    const cs = bl?.caseSensitive === true;
    const acc = Array.isArray(bl?.answers)
      ? bl.answers
      : bl?.answers != null
        ? [bl.answers]
        : [];
    const hasBlankOvr = blankOverrides[bid] !== undefined;
    const autoMatch = given ? isShortAnswerMatch(given, acc, cs) : false;
    const isMatch = hasBlankOvr ? Boolean(blankOverrides[bid]) : autoMatch;
    if (isMatch) matchCount++;
    return {
      id: bid,
      num: idx + 1,
      userVal: given || "-",
      expected: acc.map((a: any) => String(a)).join(" / ") || "-",
      isMatch,
      isOverridden: hasBlankOvr,
      overrideVal: hasBlankOvr ? Boolean(blankOverrides[bid]) : undefined,
    };
  });

  return {
    items,
    matchCount,
    score: matchCount / blanks.length,
  };
};

/**
 * Compute question score in [0..1], or null for ungraded uraian/essay.
 * Supports whole-question boolean/fractional overrides and per-blank cloze overrides.
 */
export const computeQuestionScoreOrNull = (
  q: any,
  ans: any,
  overrides?: Record<string, any>
): number | null => {
  const type = getCanonicalQuestionType(q);
  const blankOvr = type === "isian_rumpang" ? getBlankOverrides(overrides, q.id) : {};
  const hasBlankOvr = Object.keys(blankOvr).length > 0;

  // Per-blank overrides take precedence over legacy whole-question override for isian_rumpang
  if (type === "isian_rumpang" && hasBlankOvr) {
    return evaluateClozeBlanks(q, ans, overrides).score;
  }

  const wholeOverride = parseOverrideScore(overrides?.[q.id]);
  if (wholeOverride !== null) return wholeOverride;

  if (type === "uraian") return null;
  if (ans === undefined || ans === null) return 0;

  if (type === "pilihan_ganda") {
    const ck = Object.keys(q.choices || {}).find(
      (k) => k.toLowerCase() === String(ans).toLowerCase()
    );
    return ck && q.choices[ck]?.isCorrect === true ? 1 : 0;
  }

  if (type === "benar_salah") {
    const sts = q.statements || (q.choices && q.choices.statements);
    if (Array.isArray(sts) && sts.length > 0) {
      if (typeof ans !== "object" || ans === null || Array.isArray(ans)) return 0;
      let stCorrect = 0;
      sts.forEach((st: any, idx: number) => {
        const expected = String(st.answer || "benar").toLowerCase();
        const userRaw = ans[st.id] !== undefined
          ? ans[st.id]
          : ans[String(idx + 1)] !== undefined
            ? ans[String(idx + 1)]
            : ans[String(idx)] !== undefined
              ? ans[String(idx)]
              : "";
        if (String(userRaw || "").toLowerCase() === expected) stCorrect++;
      });
      return sts.length > 0 ? stCorrect / sts.length : 0;
    }
    const ck = Object.keys(q.choices || {}).find(
      (k) => k.toLowerCase() === String(ans).toLowerCase()
    );
    return ck && q.choices[ck]?.isCorrect === true ? 1 : 0;
  }

  if (type === "pilihan_ganda_kompleks") {
    const correctKeys = Object.keys(q.choices || {})
      .filter((k) => q.choices[k]?.isCorrect)
      .map((k) => k.toLowerCase());
    const studentKeys = Array.isArray(ans)
      ? ans.map((k: any) => String(k).toLowerCase().trim())
      : typeof ans === "string" && ans.trim().length > 0
        ? ans.split(",").map((k: any) => k.toLowerCase().trim())
        : [];
    if (studentKeys.length === 0 || correctKeys.length === 0) return 0;
    const correctChosen = studentKeys.filter((k) => correctKeys.includes(k));
    const wrongChosen = studentKeys.filter((k) => !correctKeys.includes(k));
    return Math.max(0, correctChosen.length - wrongChosen.length) / correctKeys.length;
  }

  if (type === "isian_singkat") {
    return isShortAnswerMatch(ans, q.answerKey ?? q.correctAnswer) ? 1 : 0;
  }

  if (type === "urutkan" || type === "drag_drop") {
    const co = (q.items || []).map((it: any) => it.id);
    return Array.isArray(ans) && ans.length === co.length && ans.every((v: any, i: number) => v === co[i]) ? 1 : 0;
  }

  if (type === "menjodohkan") {
    const pairs = q.pairs || [];
    if (pairs.length > 0 && typeof ans === "object" && ans !== null) {
      const correctCount = pairs.filter((p: any) => ans[p.id] === p.right).length;
      return correctCount / pairs.length;
    }
    return 0;
  }

  if (type === "klasifikasi" || type === "matriks") {
    const stmts = q.statements || (q.choices && q.choices.statements) || [];
    if (Array.isArray(stmts) && stmts.length > 0 && typeof ans === "object" && ans !== null && !Array.isArray(ans)) {
      let kCorr = 0;
      for (const st of stmts) {
        const sid = String(st.id ?? "");
        if (!sid) continue;
        if (String(ans[sid] ?? "") === String(st.answer ?? "")) kCorr++;
      }
      return kCorr / stmts.length;
    }
    return 0;
  }

  if (type === "isian_rumpang") {
    return evaluateClozeBlanks(q, ans, overrides).score;
  }

  if (type === "hotspot") {
    const areas = q.areas || (q.choices && q.choices.areas) || [];
    if (!Array.isArray(areas) || areas.length === 0) return 0;
    const inArea = (px: number, py: number, ar: any) => {
      const ax = Number(ar.x), ay = Number(ar.y), aw = Number(ar.w), ah = Number(ar.h);
      if (isNaN(ax) || isNaN(ay) || isNaN(aw) || isNaN(ah)) return false;
      return px >= ax && px <= ax + aw && py >= ay && py <= ay + ah;
    };
    const hmode = String(q.hotspotMode || q.mode || (q.choices && q.choices.mode) || "any").toLowerCase();
    if (hmode === "all") {
      const pts = Array.isArray(ans) ? ans : [];
      let hit = 0;
      for (const ar of areas) {
        for (const pt of pts) {
          const px = Number(pt?.x), py = Number(pt?.y);
          if (!isNaN(px) && !isNaN(py) && inArea(px, py, ar || {})) { hit++; break; }
        }
      }
      return hit / areas.length;
    }
    let hx = NaN, hy = NaN;
    if (ans !== null && typeof ans === "object" && !Array.isArray(ans)) {
      hx = Number(ans.x);
      hy = Number(ans.y);
    }
    if (isNaN(hx) || isNaN(hy)) return 0;
    for (const ar of areas) {
      if (inArea(hx, hy, ar || {})) return 1;
    }
    return 0;
  }

  return 0;
};

/** Compute question score in [0..1] (ungraded uraian returns 0). */
export const computeQuestionScore = (
  q: any,
  ans: any,
  overrides?: Record<string, any>
): number => {
  return computeQuestionScoreOrNull(q, ans, overrides) ?? 0;
};

export interface AttemptScoreTotals {
  objCorrect: number;
  objTotal: number;
  objScore: number;
  essCorrect: number;
  essTotal: number;
  essScore: number;
  essGraded: number;
  finalScore: number;
}

/**
 * Compute authoritative attempt totals and weighted final score across all views.
 * Before any uraian is graded (essGraded === 0), finalScore equals objScore;
 * once at least 1 uraian is graded, finalScore uses 60% objective + 40% essay.
 */
export const calculateAttemptTotals = (
  targetQuestions: any[],
  answers: Record<string, any> | undefined,
  overrides: Record<string, any> | undefined
): AttemptScoreTotals => {
  const safeAnswers = answers || {};
  const safeOverrides = overrides || {};

  let objCorrect = 0;
  let objTotal = 0;
  let essCorrect = 0;
  let essTotal = 0;
  let essGraded = 0;

  for (const q of targetQuestions) {
    if (isEssayQuestion(q)) {
      essTotal++;
      const ov = parseOverrideScore(safeOverrides[q.id]);
      if (ov !== null) {
        essGraded++;
        essCorrect += ov;
      }
    } else {
      objTotal++;
      objCorrect += computeQuestionScore(q, safeAnswers[q.id], safeOverrides);
    }
  }

  objCorrect = Math.min(objCorrect, objTotal);
  essCorrect = Math.min(essCorrect, essTotal);
  const roundedObjCorrect = Math.round(objCorrect * 100) / 100;
  const roundedEssCorrect = Math.round(essCorrect * 100) / 100;

  const objScore = objTotal > 0 ? Math.round((objCorrect / objTotal) * 100) : 0;
  const essScore = essTotal > 0 ? Math.round((essCorrect / essTotal) * 100) : 0;
  const finalScore = essTotal > 0 && essGraded > 0
    ? Math.round(objScore * 0.6 + essScore * 0.4)
    : objScore;

  return {
    objCorrect: roundedObjCorrect,
    objTotal,
    objScore,
    essCorrect: roundedEssCorrect,
    essTotal,
    essScore,
    essGraded,
    finalScore,
  };
};

/** Build PocketBase attempts update payload for score sync and manual/AI grading. */
export const buildAttemptScoreUpdatePayload = (
  attempt: any,
  targetQuestions: any[],
  newOverrides: Record<string, any>,
  extraAnswersFields?: Record<string, any>
) => {
  const baseAnswers = attempt?.answers || {};
  const totals = calculateAttemptTotals(targetQuestions, baseAnswers, newOverrides);
  const updatedAnswers = {
    ...baseAnswers,
    ...(extraAnswersFields || {}),
    __overrides__: newOverrides,
    __meta: {
      ...(baseAnswers.__meta || {}),
      objectiveScore: totals.objScore,
      objectiveCorrect: totals.objCorrect,
      objectiveTotal: totals.objTotal,
      essayTotal: totals.essTotal,
      essayCorrect: totals.essCorrect,
      essayScore: totals.essScore,
      essayGraded: totals.essGraded,
    },
  };

  return {
    totals,
    payload: {
      overrides: newOverrides,
      answers: updatedAnswers,
      correct: Math.floor(totals.objCorrect + totals.essCorrect),
      total: totals.objTotal + totals.essTotal,
      objectiveCorrect: totals.objCorrect,
      objectiveTotal: totals.objTotal,
      objectiveScore: totals.objScore,
      essayCorrect: totals.essCorrect,
      essayTotal: totals.essTotal,
      essayScore: totals.essScore,
      essayGraded: totals.essGraded,
      score: totals.finalScore,
    },
  };
};
