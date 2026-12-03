import {
  computeQuestionScore as computeQuestionScoreCore,
  evaluateClozeBlanks,
  getBlankOverrides,
  getCanonicalQuestionType,
  isShortAnswerMatch,
  parseOverrideScore,
  stripHtmlToPlain,
} from "../../../../lib/gradingCore";

export interface ExamRoomData {
  id: string;
  examId: string;
  classId: string | null;
  allClasses: boolean;
  token: string;
  start_time: string;
  end_time: string;
  startTime?: string;
  endTime?: string;
  duration: number;
  cheat_limit: number;
  submit_window?: number;
  max_questions?: number;
  randomize_questions?: boolean;
  examTitle?: string;
  className?: string;
  room_code?: string;
  token_updated_at?: string;
  status?: "archive" | null;
  room_name?: string;
  examTeacherId?: string;
  examType?: string;
  isDisabled?: boolean;
  subjectName?: string;
  teacherName?: string;
  show_result?: boolean;
  isActive?: boolean;
}

// 🕒 Real-time Student Timer Component
export const stripHtmlTags = (html: string): string => {
  if (!html) return "";
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
};

// 🛡️ Fuzzy Match Helper for Short Answers
export const isFuzzyMatch = (studentAns: any, correctKey: string) => {
  if (typeof studentAns !== "string" || !correctKey) return false;
  const stripHtml = (s: string) => s.replace(/<[^>]*>/g, '');
  const sAns = stripHtml(studentAns).trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  const cKey = stripHtml(correctKey).trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (sAns === cKey) return true;
  if (!sAns || !cKey) return false;
  if (sAns.includes(cKey) || cKey.includes(sAns)) return true;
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
  const maxLen = Math.max(sAns.length, cKey.length);
  const maxAllowed = maxLen > 10 ? 3 : (maxLen > 6 ? 2 : (maxLen >= 4 ? 1 : 0));
  return dist <= maxAllowed;
};

export const isExactShortAnswerMatch = (studentAns: any, correctKey: string): boolean => {
  return isShortAnswerMatch(studentAns, correctKey);
};

// Helper to get target questions for a student attempt
export const getTargetQuestions = (
  allQuestions: any[],
  answers: Record<string, any>,
  maxQuestions?: number
) => {
  if (!allQuestions || allQuestions.length === 0) return [];
  const studentOrder = (answers as any)?.__order__ || (answers as any)?.__meta?.questionOrder;
  const isRandomSubset = Number(maxQuestions) > 0 && Number(maxQuestions) < allQuestions.length;

  if (Array.isArray(studentOrder) && studentOrder.length > 0) {
    const answeredQIds = Object.keys(answers || {}).filter(k => !k.startsWith("__"));
    const allStudentQIds = Array.from(new Set([...studentOrder, ...answeredQIds]));

    if (isRandomSubset) {
      const filtered = allQuestions.filter((q: any) => allStudentQIds.includes(q.id));
      return filtered.sort((a: any, b: any) => {
        const idxA = studentOrder.indexOf(a.id);
        const idxB = studentOrder.indexOf(b.id);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return 0;
      });
    } else {
      return [...allQuestions].sort((a: any, b: any) => {
        const idxA = studentOrder.indexOf(a.id);
        const idxB = studentOrder.indexOf(b.id);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return (a.order || 0) - (b.order || 0);
      });
    }
  }

  return allQuestions;
};

// Helper to compute question score (delegates to unified gradingCore)
export const computeQuestionScore = (q: any, ans: any, overrides?: Record<string, any>): number => {
  return computeQuestionScoreCore(q, ans, overrides);
};

// Helper for boolean full-credit check
export const checkAns = (q: any, studentAns: any, overrides?: Record<string, any>): boolean => {
  return computeQuestionScore(q, studentAns, overrides) >= 1;
};

export interface QuestionDetailInfo {
  score: number;
  status: "correct" | "partial" | "wrong" | "empty";
  badgeLabel: string;
  breakdown?: any;
}

export const getQuestionDetailInfo = (q: any, ans: any, overrides?: Record<string, any>): QuestionDetailInfo => {
  const type = getCanonicalQuestionType(q);
  const blankOvr = type === "isian_rumpang" ? getBlankOverrides(overrides, q.id) : {};
  const hasBlankOvr = Object.keys(blankOvr).length > 0;

  if (!hasBlankOvr) {
    const ovrScore = parseOverrideScore(overrides?.[q.id]);
    if (ovrScore !== null) {
      if (ovrScore >= 1) {
        return { score: 1, status: "correct", badgeLabel: "Benar (Manual)" };
      }
      if (ovrScore > 0) {
        return {
          score: ovrScore,
          status: "partial",
          badgeLabel: `Parsial (${Math.round(ovrScore * 100)}% Manual)`
        };
      }
      return { score: 0, status: "wrong", badgeLabel: "Salah (Manual)" };
    }
  }

  if (ans === undefined || ans === null) {
    if (type === "isian_rumpang" && hasBlankOvr) {
      const ev = evaluateClozeBlanks(q, {}, overrides);
      const st = ev.score >= 1 ? "correct" : ev.score > 0 ? "partial" : "wrong";
      return {
        score: ev.score,
        status: st,
        badgeLabel: ev.score >= 1 ? "Benar (Manual)" : ev.score > 0 ? `Sebagian (${ev.matchCount}/${ev.items.length})` : "Salah",
        breakdown: { type: "isian_rumpang", items: ev.items },
      };
    }
    return { score: 0, status: "empty", badgeLabel: "Kosong" };
  }

  if (type === "pilihan_ganda") {
    const ck = Object.keys(q.choices || {}).find(k => k.toLowerCase() === String(ans).toLowerCase());
    const isCorrect = ck ? q.choices[ck]?.isCorrect === true : false;
    return {
      score: isCorrect ? 1 : 0,
      status: isCorrect ? "correct" : "wrong",
      badgeLabel: isCorrect ? "Benar" : "Salah"
    };
  }

  if (type === "benar_salah") {
    const sts = q.statements || (q.choices && q.choices.statements);
    if (Array.isArray(sts) && sts.length > 0) {
      if (typeof ans !== "object" || ans === null || Array.isArray(ans)) {
        return { score: 0, status: "empty", badgeLabel: "Kosong" };
      }
      let matchCount = 0;
      const breakdown = sts.map((st: any, idx: number) => {
        const expected = (st.answer || "benar").toLowerCase();
        const userRaw = ans[st.id] !== undefined
          ? ans[st.id]
          : (ans[String(idx + 1)] !== undefined
              ? ans[String(idx + 1)]
              : (ans[String(idx)] !== undefined ? ans[String(idx)] : ""));
        const userVal = String(userRaw || "").toLowerCase();
        const isMatch = userVal === expected;
        if (isMatch) matchCount++;
        return {
          id: st.id || String(idx + 1),
          num: idx + 1,
          text: st.text,
          userVal: userRaw ? (String(userRaw).toLowerCase() === "salah" ? "Salah" : "Benar") : "-",
          expected: expected === "salah" ? "Salah" : "Benar",
          isMatch
        };
      });

      const score = sts.length > 0 ? matchCount / sts.length : 0;
      const status = matchCount === sts.length ? "correct" : (matchCount > 0 ? "partial" : "wrong");
      const badgeLabel = matchCount === sts.length 
        ? "Benar" 
        : (matchCount > 0 ? `Sebagian (${matchCount}/${sts.length} Benar)` : `Salah (0/${sts.length})`);

      return {
        score,
        status,
        badgeLabel,
        breakdown: { type: "benar_salah", items: breakdown }
      };
    } else {
      const ck = Object.keys(q.choices || {}).find(k => k.toLowerCase() === String(ans).toLowerCase());
      const isCorrect = ck ? q.choices[ck]?.isCorrect === true : false;
      return {
        score: isCorrect ? 1 : 0,
        status: isCorrect ? "correct" : "wrong",
        badgeLabel: isCorrect ? "Benar" : "Salah"
      };
    }
  }

  if (type === "pilihan_ganda_kompleks") {
    const correctKeys = Object.keys(q.choices || {}).filter(k => q.choices[k]?.isCorrect).map(k => k.toLowerCase());
    const studentKeys = Array.isArray(ans)
      ? ans.map((k: any) => String(k).toLowerCase().trim())
      : typeof ans === "string" && ans.trim().length > 0
        ? ans.split(",").map((k: any) => k.toLowerCase().trim())
        : [];
    if (studentKeys.length === 0) {
      return { score: 0, status: "empty", badgeLabel: "Kosong" };
    }

    const correctChosen = studentKeys.filter(k => correctKeys.includes(k));
    const wrongChosen = studentKeys.filter(k => !correctKeys.includes(k));
    const missingKeys = correctKeys.filter(k => !studentKeys.includes(k)).map(k => k.toUpperCase());
    const isFull = studentKeys.length === correctKeys.length && wrongChosen.length === 0 && correctKeys.every(k => studentKeys.includes(k));

    const breakdownItems = studentKeys.map(k => ({
      key: k.toUpperCase(),
      isCorrect: correctKeys.includes(k)
    }));

    const score = correctKeys.length > 0 ? Math.max(0, correctChosen.length - wrongChosen.length) / correctKeys.length : 0;
    const status = isFull ? "correct" : (correctChosen.length > 0 ? "partial" : "wrong");
    const badgeLabel = isFull 
      ? "Benar" 
      : (correctChosen.length > 0 ? `Sebagian (${correctChosen.length}/${correctKeys.length} Benar)` : "Salah");

    return {
      score,
      status,
      badgeLabel,
      breakdown: { type: "pilihan_ganda_kompleks", items: breakdownItems, missingKeys }
    };
  }

  if (type === "isian_singkat") {
    const isCorrect = isExactShortAnswerMatch(ans, q.answerKey);
    return {
      score: isCorrect ? 1 : 0,
      status: isCorrect ? "correct" : "wrong",
      badgeLabel: isCorrect ? "Benar" : "Salah"
    };
  }

  if (type === "urutkan" || type === "drag_drop") {
    const co = (q.items || []).map((it: any) => it.id);
    const isCorrect = Array.isArray(ans) && ans.length === co.length && ans.every((v: any, i: number) => v === co[i]);
    return {
      score: isCorrect ? 1 : 0,
      status: isCorrect ? "correct" : "wrong",
      badgeLabel: isCorrect ? "Benar" : "Salah"
    };
  }

  if (type === "menjodohkan") {
    const pairs = q.pairs || [];
    if (pairs.length > 0 && typeof ans === "object" && ans !== null) {
      let matchCount = 0;
      const breakdownItems = pairs.map((p: any) => {
        const isMatch = ans[p.id] === p.right;
        if (isMatch) matchCount++;
        return {
          left: p.left,
          right: p.right,
          userVal: ans[p.id],
          isMatch
        };
      });
      const score = matchCount / pairs.length;
      const status = matchCount === pairs.length ? "correct" : (matchCount > 0 ? "partial" : "wrong");
      const badgeLabel = matchCount === pairs.length 
        ? "Benar" 
        : (matchCount > 0 ? `Sebagian (${matchCount}/${pairs.length} Benar)` : "Salah");

      return {
        score,
        status,
        badgeLabel,
        breakdown: { type: "menjodohkan", items: breakdownItems }
      };
    }
  }

  if (type === "klasifikasi" || type === "matriks") {
    const stmts = q.statements || (q.choices && q.choices.statements) || [];
    const cats = q.categories || q.columns || (q.choices && (q.choices.categories || q.choices.columns)) || [];
    const catMap: Record<string, string> = {};
    if (Array.isArray(cats)) cats.forEach((c: any) => { catMap[String(c.id)] = String(c.text || c.id); });
    if (Array.isArray(stmts) && stmts.length > 0 && typeof ans === "object" && ans !== null && !Array.isArray(ans)) {
      let matchCount = 0;
      const breakdownItems = stmts.map((st: any, idx: number) => {
        const sid = String(st.id ?? idx);
        const userVal = ans[sid] !== undefined ? String(ans[sid]) : "";
        const expected = String(st.answer ?? "");
        const isMatch = userVal === expected && userVal !== "";
        if (isMatch) matchCount++;
        return {
          id: sid,
          num: idx + 1,
          text: st.text,
          userVal: userVal ? (catMap[userVal] || userVal) : "-",
          expected: catMap[expected] || expected || "-",
          isMatch
        };
      });
      const score = matchCount / stmts.length;
      const status = matchCount === stmts.length ? "correct" : (matchCount > 0 ? "partial" : "wrong");
      const badgeLabel = matchCount === stmts.length
        ? "Benar"
        : (matchCount > 0 ? `Sebagian (${matchCount}/${stmts.length} Benar)` : `Salah (0/${stmts.length})`);
      return {
        score,
        status,
        badgeLabel,
        breakdown: { type: "klasifikasi", items: breakdownItems }
      };
    }
    return { score: 0, status: "empty", badgeLabel: "Kosong" };
  }

  if (type === "isian_rumpang") {
    const blanks = q.blanks || (q.choices && q.choices.blanks) || [];
    if (Array.isArray(blanks) && blanks.length > 0 && typeof ans === "object" && ans !== null && !Array.isArray(ans)) {
      const ev = evaluateClozeBlanks(q, ans, overrides);
      const status = ev.matchCount === blanks.length ? "correct" : (ev.matchCount > 0 ? "partial" : "wrong");
      const badgeLabel = ev.matchCount === blanks.length
        ? (hasBlankOvr ? "Benar (Manual)" : "Benar")
        : (ev.matchCount > 0 ? `Sebagian (${ev.matchCount}/${blanks.length} Benar)` : `Salah (0/${blanks.length})`);
      return {
        score: ev.score,
        status,
        badgeLabel,
        breakdown: { type: "isian_rumpang", items: ev.items }
      };
    }
    return { score: 0, status: "empty", badgeLabel: "Kosong" };
  }

  if (type === "uraian") {
    const plain = stripHtmlToPlain(ans);
    if (!plain) return { score: 0, status: "empty", badgeLabel: "Kosong" };
    return { score: 0, status: "empty", badgeLabel: "Perlu Dinilai" };
  }

  if (type === "hotspot") {
    const areas = q.areas || (q.choices && q.choices.areas) || [];
    const hmode = String(q.mode || (q.choices && q.choices.mode) || "any").toLowerCase();
    if (Array.isArray(areas) && areas.length > 0) {
      const inArea = (px: number, py: number, ar: any) => {
        const ax = Number(ar.x), ay = Number(ar.y), aw = Number(ar.w), ah = Number(ar.h);
        if (isNaN(ax) || isNaN(ay) || isNaN(aw) || isNaN(ah)) return false;
        return px >= ax && px <= ax + aw && py >= ay && py <= ay + ah;
      };
      let score = 0;
      let desc = "";
      if (hmode === "all") {
        const pts = Array.isArray(ans) ? ans : [];
        let hit = 0;
        for (const ar of areas) {
          for (const pt of pts) {
            const px = Number(pt?.x), py = Number(pt?.y);
            if (!isNaN(px) && !isNaN(py) && inArea(px, py, ar || {})) { hit++; break; }
          }
        }
        score = hit / areas.length;
        desc = `${pts.length} titik, ${hit}/${areas.length} area kena`;
      } else {
        let hx = NaN, hy = NaN;
        if (ans !== null && typeof ans === "object" && !Array.isArray(ans)) {
          hx = Number(ans.x); hy = Number(ans.y);
        }
        if (!isNaN(hx) && !isNaN(hy)) {
          for (const ar of areas) {
            if (inArea(hx, hy, ar || {})) { score = 1; break; }
          }
          desc = `klik di (${Math.round(hx)}%, ${Math.round(hy)}%)`;
        }
      }
      const status = score >= 1 ? "correct" : (score > 0 ? "partial" : "wrong");
      const badgeLabel = score >= 1 ? "Benar" : (score > 0 ? `Sebagian (${Math.round(score * 100)}%)` : "Salah");
      return {
        score,
        status,
        badgeLabel,
        breakdown: { type: "hotspot", desc, mode: hmode, areaCount: areas.length }
      };
    }
    return { score: 0, status: "empty", badgeLabel: "Kosong" };
  }

  return { score: 0, status: "empty", badgeLabel: "Kosong" };
};

/**
 * Membersihkan dan memastikan nama sheet aman untuk format Excel (.xlsx):
 * - Maksimal 31 karakter
 * - Menghilangkan karakter terlarang: \ / ? * : [ ]
 * - Tidak boleh kosong (fallback ke "Sheet")
 * - Menghindari duplikasi nama sheet di dalam workbook (case-insensitive)
 */
export const getSafeSheetName = (wb: any, rawName: string): string => {
  let clean = (rawName || "Sheet")
    .replace(/[\\\/\?\*\[\]\:]/g, "_")
    .trim();
  if (!clean) clean = "Sheet";
  clean = clean.substring(0, 31);

  let finalName = clean;
  let counter = 1;
  const existingNames: string[] = Array.isArray(wb?.SheetNames) ? wb.SheetNames : [];
  while (existingNames.some((n: string) => n.toLowerCase() === finalName.toLowerCase())) {
    const suffix = `_${counter}`;
    finalName = `${clean.substring(0, 31 - suffix.length)}${suffix}`;
    counter++;
  }
  return finalName;
};

