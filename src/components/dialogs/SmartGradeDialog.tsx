import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { NeonButton } from "../ui/NeonButton";
import { cn } from "../../lib/utils";
import {
  buildAttemptScoreUpdatePayload,
  evaluateClozeBlanks,
  extractOverrides,
  getBlankOverrides,
  getCanonicalQuestionType,
  isShortAnswerMatch,
  normalizeShortText,
  parseOverrideScore,
  splitAnswerAlternatives,
  stripHtmlToPlain,
} from "../../lib/gradingCore";
import {
  gradeEssayWithAI,
  triageUniqueShortAnswersWithAI,
  type ShortAnswerTriageCandidate,
  type TriageCategory,
} from "../../lib/ai";
import { getTargetQuestions } from "../../pages/admin/monitoring/utils/helpers";

export interface SmartGradeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pb: any;
  roomId: string | null;
  room: any;
  students: any[];
  attempts: any[];
  questions: any[];
  setAttempts: React.Dispatch<React.SetStateAction<any[]>>;
  onQuestionsUpdated?: (updatedQuestions: any[]) => void;
  showAlert: (
    title: string,
    description: string,
    type?: "success" | "danger" | "warning" | "info"
  ) => void;
  initialTab?: "short_cloze" | "uraian";
}

interface TriageRow {
  id: string;
  questionId: string;
  questionIndex: number;
  questionType: "isian_singkat" | "isian_rumpang";
  blankId?: string;
  blankLabel?: string;
  expectedKeys: string[];
  studentText: string;
  normalizedKey: string;
  count: number;
  accepted: boolean;
  applyMode: "add_key" | "override_only";
  category: TriageCategory | "pending";
  reason: string;
}

const CATEGORY_LABEL: Record<TriageCategory | "pending", string> = {
  typo: "Typo ringan",
  variation: "Variasi ejaan",
  synonym: "Sinonim tepat",
  wrong: "Salah konsep",
  pending: "Belum dicek AI",
};

const CATEGORY_BADGE_CLASS: Record<TriageCategory | "pending", string> = {
  typo: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60",
  variation: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60",
  synonym: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800/60",
  wrong: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60",
  pending: "bg-neutral-100 text-neutral-600 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700",
};

function mergeAttemptsWithLiteFallback(prev: any[], updatedMap: Map<string, any>) {
  return prev.map((a) => {
    const upd = updatedMap.get(a.id);
    if (!upd) return a;
    if (a.answers === undefined) {
      const lite = { ...upd };
      delete lite.answers;
      return { ...a, ...lite };
    }
    return { ...a, ...upd };
  });
}

/**
 * Unified bulk correction dialog for isian_singkat, isian_rumpang, uraian, and room-wide regrading.
 */
export const SmartGradeDialog: React.FC<SmartGradeDialogProps> = ({
  open,
  onOpenChange,
  pb,
  roomId,
  room,
  students,
  attempts,
  questions,
  setAttempts,
  onQuestionsUpdated,
  showAlert,
  initialTab = "short_cloze",
}) => {
  const [activeTab, setActiveTab] = useState<"short_cloze" | "uraian">(initialTab);
  const [fullAttempts, setFullAttempts] = useState<any[]>([]);
  const [loadingFull, setLoadingFull] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Short/Cloze triage state
  const [selectedQuestionId, setSelectedQuestionId] = useState<string>("all");
  const [triageRows, setTriageRows] = useState<TriageRow[]>([]);
  const [isTriagingAI, setIsTriagingAI] = useState(false);
  const [triageProgress, setTriageProgress] = useState<{ done: number; total: number } | null>(null);
  const [isApplying, setIsApplying] = useState(false);

  // Uraian batch AI state
  const [selectedEssayQId, setSelectedEssayQId] = useState<string>("all");
  const [overwriteGradedEssay, setOverwriteGradedEssay] = useState(false);
  const [isGradingEssay, setIsGradingEssay] = useState(false);
  const [essayProgress, setEssayProgress] = useState<{ done: number; total: number; errors: string[] } | null>(null);

  // Global regrade state
  const [isRegradingAll, setIsRegradingAll] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const textQuestions = useMemo(
    () =>
      questions
        .map((q, idx) => ({ q, idx, canonical: getCanonicalQuestionType(q) }))
        .filter((x) => x.canonical === "isian_singkat" || x.canonical === "isian_rumpang"),
    [questions]
  );

  const essayQuestions = useMemo(
    () =>
      questions
        .map((q, idx) => ({ q, idx, canonical: getCanonicalQuestionType(q) }))
        .filter((x) => x.canonical === "uraian"),
    [questions]
  );

  // Switch initial tab cleanly when dialog opens
  useEffect(() => {
    if (!open) return;
    if (initialTab === "uraian" && essayQuestions.length > 0) {
      setActiveTab("uraian");
    } else if (textQuestions.length > 0) {
      setActiveTab("short_cloze");
    } else if (essayQuestions.length > 0) {
      setActiveTab("uraian");
    }
  }, [open, initialTab, textQuestions.length, essayQuestions.length]);

  // Fetch complete attempts with answers when opened (required for large rooms where list omits answers)
  useEffect(() => {
    if (!open || !pb || !roomId) return;
    const missingAnswers = attempts.length === 0 || attempts.some((a) => a.answers === undefined);
    if (!missingAnswers) {
      setFullAttempts(attempts);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    setLoadingFull(true);
    setLoadError(null);
    pb.collection("attempts")
      .getFullList({ filter: `examRoomId = "${roomId}"` })
      .then((res: any[]) => {
        if (!cancelled) setFullAttempts(res);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setLoadError(err?.message || "Gagal memuat jawaban lengkap siswa.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingFull(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, pb, roomId, attempts]);

  // Build deduplicated unique wrong answers whenever attempts/questions/filter change
  useEffect(() => {
    if (!open || loadingFull) return;
    const targetList =
      selectedQuestionId === "all"
        ? textQuestions
        : textQuestions.filter((item) => item.q.id === selectedQuestionId);

    const groups = new Map<string, TriageRow>();

    for (const att of fullAttempts) {
      const answers = att?.answers || {};
      const overrides = extractOverrides(att);
      const assigned = getTargetQuestions(questions, answers, room?.max_questions);
      const assignedSet = new Set(assigned.map((x: any) => x.id));

      for (const { q, idx, canonical } of targetList) {
        if (!assignedSet.has(q.id)) continue;
        const ans = answers[q.id];
        if (ans === undefined || ans === null) continue;

        if (canonical === "isian_singkat") {
          if (parseOverrideScore(overrides[q.id]) !== null) continue;
          const rawStr = String(ans).trim();
          const norm = normalizeShortText(rawStr, false);
          if (!norm) continue;
          const expectedRaw = q.answerKey ?? q.correctAnswer ?? "";
          if (isShortAnswerMatch(rawStr, expectedRaw, false)) continue;

          const key = `${q.id}::single::${norm}`;
          const existing = groups.get(key);
          if (existing) {
            existing.count += 1;
          } else {
            groups.set(key, {
              id: key,
              questionId: q.id,
              questionIndex: idx + 1,
              questionType: "isian_singkat",
              expectedKeys: splitAnswerAlternatives(expectedRaw),
              studentText: rawStr,
              normalizedKey: norm,
              count: 1,
              accepted: false,
              applyMode: "add_key",
              category: "pending",
              reason: "",
            });
          }
        } else if (canonical === "isian_rumpang") {
          if (parseOverrideScore(overrides[q.id]) !== null) continue;
          const blankOvr = getBlankOverrides(overrides, q.id);
          const ev = evaluateClozeBlanks(q, ans, overrides);
          const blanks = q.blanks || q.choices?.blanks || [];
          ev.items.forEach((item, bIdx) => {
            if (item.isMatch || blankOvr[item.id] !== undefined) return;
            const rawStr = item.userVal === "-" ? "" : item.userVal.trim();
            const bl = blanks[bIdx] || {};
            const cs = bl.caseSensitive === true;
            const norm = normalizeShortText(rawStr, cs);
            if (!norm) return;
            const acc = Array.isArray(bl.answers)
              ? bl.answers.map(String)
              : bl.answers != null
                ? splitAnswerAlternatives(String(bl.answers))
                : [];
            const key = `${q.id}::${item.id}::${norm}`;
            const existing = groups.get(key);
            if (existing) {
              existing.count += 1;
            } else {
              groups.set(key, {
                id: key,
                questionId: q.id,
                questionIndex: idx + 1,
                questionType: "isian_rumpang",
                blankId: item.id,
                blankLabel: `Rumpang [[${item.num}]]`,
                expectedKeys: acc,
                studentText: rawStr,
                normalizedKey: norm,
                count: 1,
                accepted: false,
                applyMode: "add_key",
                category: "pending",
                reason: "",
              });
            }
          });
        }
      }
    }

    const sorted = Array.from(groups.values()).sort((a, b) => {
      if (a.questionIndex !== b.questionIndex) return a.questionIndex - b.questionIndex;
      return b.count - a.count;
    });
    setTriageRows(sorted);
  }, [open, loadingFull, fullAttempts, questions, textQuestions, selectedQuestionId, room?.max_questions]);

  // Abort ongoing AI work if user closes dialog
  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      abortRef.current?.abort();
      abortRef.current = null;
      setIsTriagingAI(false);
      setIsGradingEssay(false);
    }
    onOpenChange(nextOpen);
  };

  const handleRunShortClozeAI = async () => {
    if (!pb || triageRows.length === 0) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setIsTriagingAI(true);
    setTriageProgress({ done: 0, total: triageRows.length });

    try {
      // Group rows by questionId so AI gets accurate question context per prompt
      const byQ = new Map<string, TriageRow[]>();
      for (const row of triageRows) {
        const list = byQ.get(row.questionId) || [];
        list.push(row);
        byQ.set(row.questionId, list);
      }

      let doneSoFar = 0;
      const updates = new Map<string, { accepted: boolean; category: TriageCategory; reason: string }>();

      for (const [qId, rows] of byQ.entries()) {
        if (controller.signal.aborted) break;
        const q = questions.find((x) => x.id === qId);
        const contextText = stripHtmlToPlain(q?.rumpangText || q?.text || "");
        const candidates: ShortAnswerTriageCandidate[] = rows.map((r) => ({
          id: r.id,
          blankId: r.blankId,
          blankLabel: r.blankLabel,
          expectedKeys: r.expectedKeys,
          studentText: r.studentText,
          count: r.count,
        }));

        const verdicts = await triageUniqueShortAnswersWithAI(
          pb,
          contextText,
          candidates,
          (chunkDone) => setTriageProgress({ done: doneSoFar + chunkDone, total: triageRows.length }),
          controller.signal
        );
        doneSoFar += rows.length;
        for (const v of verdicts) {
          updates.set(v.id, { accepted: v.accepted, category: v.category, reason: v.reason });
        }
      }

      setTriageRows((prev) =>
        prev.map((row) => {
          const v = updates.get(row.id);
          if (!v) return row;
          return {
            ...row,
            accepted: v.accepted,
            category: v.category,
            reason: v.reason,
            // Typos default to override_only to keep bank keys clean; valid spelling variations default to add_key
            applyMode: v.category === "typo" ? "override_only" : "add_key",
          };
        })
      );
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        showAlert("Gagal Cek AI", err?.message || "Terjadi kesalahan saat memeriksa variasi jawaban.", "danger");
      }
    } finally {
      setIsTriagingAI(false);
      setTriageProgress(null);
      abortRef.current = null;
    }
  };

  const acceptedCount = useMemo(
    () => triageRows.filter((r) => r.accepted).length,
    [triageRows]
  );

  // Persist accepted keys to Bank Soal + per-student/per-blank overrides + recalculate room scores
  const handleApplyShortCloze = async () => {
    if (!pb || !roomId) return;
    const acceptedRows = triageRows.filter((r) => r.accepted);
    if (acceptedRows.length === 0) return;

    setIsApplying(true);
    try {
      const addKeyRows = acceptedRows.filter((r) => r.applyMode === "add_key");
      const overrideOnlyRows = acceptedRows.filter((r) => r.applyMode === "override_only");

      // 1. Update question keys in PocketBase for rows marked add_key
      const updatedQuestionsMap = new Map<string, any>();
      const rowsByQForKeys = new Map<string, TriageRow[]>();
      for (const r of addKeyRows) {
        const arr = rowsByQForKeys.get(r.questionId) || [];
        arr.push(r);
        rowsByQForKeys.set(r.questionId, arr);
      }

      for (const [qId, qRows] of rowsByQForKeys.entries()) {
        const q = questions.find((x) => x.id === qId);
        if (!q) continue;
        const canonical = getCanonicalQuestionType(q);

        if (canonical === "isian_singkat") {
          const existingAlts = splitAnswerAlternatives(q.answerKey ?? q.correctAnswer ?? "");
          const existingNorms = new Set(existingAlts.map((a) => normalizeShortText(a, false)));
          const added: string[] = [];
          for (const r of qRows) {
            if (!existingNorms.has(r.normalizedKey)) {
              existingNorms.add(r.normalizedKey);
              added.push(r.studentText);
            }
          }
          if (added.length > 0) {
            const newAnswerKey = [...existingAlts, ...added].join(", ");
            await pb.collection("questions").update(qId, {
              correctAnswer: newAnswerKey,
            });
            updatedQuestionsMap.set(qId, { ...q, answerKey: newAnswerKey, correctAnswer: newAnswerKey });
          }
        } else if (canonical === "isian_rumpang") {
          const rawBlanks = Array.isArray(q.blanks) ? q.blanks : (q.choices?.blanks || []);
          const nextBlanks = rawBlanks.map((bl: any) => {
            const bid = String(bl.id ?? "");
            const matching = qRows.filter((r) => r.blankId === bid);
            if (matching.length === 0) return bl;
            const cs = bl.caseSensitive === true;
            const curArr = Array.isArray(bl.answers)
              ? bl.answers.map(String)
              : bl.answers != null
                ? splitAnswerAlternatives(String(bl.answers))
                : [];
            const curNorms = new Set(curArr.map((a: string) => normalizeShortText(a, cs)));
            const nextArr = [...curArr];
            for (const r of matching) {
              const n = normalizeShortText(r.studentText, cs);
              if (n && !curNorms.has(n)) {
                curNorms.add(n);
                nextArr.push(r.studentText);
              }
            }
            return { ...bl, answers: nextArr };
          });

          const prevOpts = typeof q.options === "object" && q.options ? q.options : (q.choices || {});
          const nextOptions = {
            ...prevOpts,
            text: q.rumpangText || prevOpts.text || "",
            blanks: nextBlanks,
          };
          const nextCorrectStr = nextBlanks
            .map((b: any) => `${b.id}:${(b.answers || []).join(", ")}`)
            .join(" | ");
          await pb.collection("questions").update(qId, {
            options: nextOptions,
            correctAnswer: nextCorrectStr,
          });
          updatedQuestionsMap.set(qId, {
            ...q,
            blanks: nextBlanks,
            choices: nextOptions,
            options: nextOptions,
            correctAnswer: nextCorrectStr,
          });
        }
      }

      const effectiveQuestions = questions.map((q) => updatedQuestionsMap.get(q.id) || q);
      if (updatedQuestionsMap.size > 0) {
        onQuestionsUpdated?.(effectiveQuestions);
      }

      // 2. Apply override-only approvals & recalculate scores across all attempts
      const overrideNormMap = new Map<string, Set<string>>();
      for (const r of overrideOnlyRows) {
        const key = `${r.questionId}::${r.blankId || "single"}`;
        const set = overrideNormMap.get(key) || new Set<string>();
        set.add(r.normalizedKey);
        overrideNormMap.set(key, set);
      }

      const updatedAttemptMap = new Map<string, any>();
      const CHUNK = 10;
      for (let i = 0; i < fullAttempts.length; i += CHUNK) {
        const slice = fullAttempts.slice(i, i + CHUNK);
        await Promise.all(
          slice.map(async (att) => {
            const answers = att?.answers || {};
            const currentOverrides = extractOverrides(att);
            const nextOverrides: Record<string, any> = { ...currentOverrides };
            let overrideChanged = false;

            if (overrideOnlyRows.length > 0) {
              for (const r of overrideOnlyRows) {
                const q = effectiveQuestions.find((x) => x.id === r.questionId);
                if (!q) continue;
                const ans = answers[q.id];
                if (ans === undefined || ans === null) continue;

                if (r.questionType === "isian_singkat") {
                  const norm = normalizeShortText(String(ans), false);
                  if (norm === r.normalizedKey && nextOverrides[q.id] !== true) {
                    nextOverrides[q.id] = true;
                    overrideChanged = true;
                  }
                } else if (r.questionType === "isian_rumpang" && r.blankId) {
                  const blanks = q.blanks || q.choices?.blanks || [];
                  const bl = blanks.find((b: any) => String(b.id) === r.blankId);
                  const cs = bl?.caseSensitive === true;
                  const given = typeof ans === "object" ? String(ans[r.blankId] ?? "") : "";
                  const norm = normalizeShortText(given, cs);
                  if (norm === r.normalizedKey) {
                    const prevBlankMap = getBlankOverrides(nextOverrides, q.id);
                    if (prevBlankMap[r.blankId] !== true) {
                      nextOverrides[`${q.id}__blanks`] = { ...prevBlankMap, [r.blankId]: true };
                      overrideChanged = true;
                    }
                  }
                }
              }
            }

            const targetQuestions = getTargetQuestions(
              effectiveQuestions,
              answers,
              room?.max_questions
            );
            const { totals, payload } = buildAttemptScoreUpdatePayload(
              att,
              targetQuestions,
              nextOverrides
            );

            const scoreChanged =
              overrideChanged ||
              att.score !== totals.finalScore ||
              att.objectiveScore !== totals.objScore ||
              Math.abs((att.objectiveCorrect ?? -1) - totals.objCorrect) > 0.01;

            if (scoreChanged) {
              await pb.collection("attempts").update(att.id, payload);
              updatedAttemptMap.set(att.id, { ...att, ...payload });
            }
          })
        );
      }

      if (updatedAttemptMap.size > 0) {
        setFullAttempts((prev) => prev.map((a) => updatedAttemptMap.get(a.id) || a));
        setAttempts((prev) => mergeAttemptsWithLiteFallback(prev, updatedAttemptMap));
      }

      showAlert(
        "Koreksi Diterapkan",
        `${acceptedRows.length} variasi diterima dan ${updatedAttemptMap.size} nilai siswa diperbarui.`,
        "success"
      );
    } catch (err: any) {
      showAlert("Gagal Menerapkan", err?.message || "Gagal menyimpan perubahan koreksi.", "danger");
    } finally {
      setIsApplying(false);
    }
  };

  // Essay summary stats
  const essayStats = useMemo(() => {
    const targetEssayQs =
      selectedEssayQId === "all"
        ? essayQuestions
        : essayQuestions.filter((x) => x.q.id === selectedEssayQId);

    let totalAnswered = 0;
    let alreadyGraded = 0;
    let pendingCount = 0;

    for (const att of fullAttempts) {
      const answers = att?.answers || {};
      const overrides = extractOverrides(att);
      const assigned = getTargetQuestions(questions, answers, room?.max_questions);
      const assignedSet = new Set(assigned.map((x: any) => x.id));

      for (const { q } of targetEssayQs) {
        if (!assignedSet.has(q.id)) continue;
        const ans = answers[q.id];
        const hasText = stripHtmlToPlain(ans) !== "";
        const isGraded = parseOverrideScore(overrides[q.id]) !== null;
        if (hasText || isGraded) totalAnswered++;
        if (isGraded) alreadyGraded++;
        else if (hasText) pendingCount++;
      }
    }

    return { totalAnswered, alreadyGraded, pendingCount };
  }, [fullAttempts, questions, essayQuestions, selectedEssayQId, room?.max_questions]);

  const handleRunBatchEssayAI = async () => {
    if (!pb || !roomId) return;
    const targetEssayQs =
      selectedEssayQId === "all"
        ? essayQuestions
        : essayQuestions.filter((x) => x.q.id === selectedEssayQId);

    interface Job {
      att: any;
      q: any;
      studentName: string;
    }
    const jobs: Job[] = [];

    for (const att of fullAttempts) {
      const answers = att?.answers || {};
      const overrides = extractOverrides(att);
      const assigned = getTargetQuestions(questions, answers, room?.max_questions);
      const assignedSet = new Set(assigned.map((x: any) => x.id));
      const sid = att.studentId || att.student_id;
      const studentName = students.find((s) => s.id === sid)?.name || "Siswa";

      for (const { q } of targetEssayQs) {
        if (!assignedSet.has(q.id)) continue;
        const isGraded = parseOverrideScore(overrides[q.id]) !== null;
        if (isGraded && !overwriteGradedEssay) continue;
        const ansText = stripHtmlToPlain(answers[q.id]);
        if (!ansText && !overwriteGradedEssay) continue;
        jobs.push({ att, q, studentName });
      }
    }

    if (jobs.length === 0) {
      showAlert("Tidak Ada Tugas", "Semua jawaban uraian terpilih sudah dinilai.", "info");
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsGradingEssay(true);
    setEssayProgress({ done: 0, total: jobs.length, errors: [] });

    // Group jobs per attempt so each attempt saves cleanly without concurrent write races
    const jobsByAtt = new Map<string, Job[]>();
    for (const job of jobs) {
      const list = jobsByAtt.get(job.att.id) || [];
      list.push(job);
      jobsByAtt.set(job.att.id, list);
    }

    let done = 0;
    const errors: string[] = [];
    const updatedAttemptMap = new Map<string, any>();

    try {
      const attGroups = Array.from(jobsByAtt.values());
      const CONCURRENCY = 2;

      for (let i = 0; i < attGroups.length; i += CONCURRENCY) {
        if (controller.signal.aborted) break;
        const batch = attGroups.slice(i, i + CONCURRENCY);

        await Promise.all(
          batch.map(async (group) => {
            const att = group[0].att;
            const currentOverrides = extractOverrides(att);
            const nextOverrides: Record<string, any> = { ...currentOverrides };
            const prevAiFeedback = ((att.answers || {}).__aiFeedback__ || {}) as Record<string, any>;
            const nextAiFeedback: Record<string, any> = { ...prevAiFeedback };

            for (const job of group) {
              if (controller.signal.aborted) break;
              const ansText = stripHtmlToPlain(att.answers?.[job.q.id]);
              try {
                if (!ansText) {
                  nextOverrides[job.q.id] = 0;
                  nextAiFeedback[job.q.id] = { score: 0, feedback: "Siswa tidak menjawab." };
                } else {
                  const res = await gradeEssayWithAI(
                    pb,
                    stripHtmlToPlain(job.q.text || ""),
                    ansText,
                    stripHtmlToPlain(job.q.answerKey || job.q.correctAnswer || ""),
                    "uraian",
                    controller.signal
                  );
                  nextOverrides[job.q.id] = res.fractionalScore;
                  nextAiFeedback[job.q.id] = { score: res.score, feedback: res.feedback };
                }
              } catch (err: any) {
                if (err?.name === "AbortError") throw err;
                errors.push(`${job.studentName}: ${err?.message || "Gagal menilai AI"}`);
              } finally {
                done++;
                setEssayProgress({ done, total: jobs.length, errors: [...errors] });
              }
            }

            const targetQuestions = getTargetQuestions(
              questions,
              att.answers || {},
              room?.max_questions
            );
            const { payload } = buildAttemptScoreUpdatePayload(
              att,
              targetQuestions,
              nextOverrides,
              { __aiFeedback__: nextAiFeedback }
            );
            await pb.collection("attempts").update(att.id, payload);
            updatedAttemptMap.set(att.id, { ...att, ...payload });
          })
        );
      }

      if (updatedAttemptMap.size > 0) {
        setFullAttempts((prev) => prev.map((a) => updatedAttemptMap.get(a.id) || a));
        setAttempts((prev) => mergeAttemptsWithLiteFallback(prev, updatedAttemptMap));
      }

      if (errors.length === 0) {
        showAlert("Penilaian AI Selesai", `${done} jawaban uraian berhasil dinilai dengan skor parsial.`, "success");
      } else {
        showAlert("Selesai Sebagian", `${done - errors.length} berhasil, ${errors.length} gagal.`, "warning");
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        showAlert("Gagal Menilai AI", err?.message || "Proses penilaian AI terhenti.", "danger");
      }
    } finally {
      setIsGradingEssay(false);
      abortRef.current = null;
    }
  };

  const handleRecalculateAllScores = async () => {
    if (!pb || !roomId || fullAttempts.length === 0) return;
    setIsRegradingAll(true);
    try {
      const updatedMap = new Map<string, any>();
      const CHUNK = 10;
      for (let i = 0; i < fullAttempts.length; i += CHUNK) {
        const slice = fullAttempts.slice(i, i + CHUNK);
        await Promise.all(
          slice.map(async (att) => {
            const answers = att?.answers || {};
            const overrides = extractOverrides(att);
            const targetQuestions = getTargetQuestions(questions, answers, room?.max_questions);
            const { payload } = buildAttemptScoreUpdatePayload(att, targetQuestions, overrides);
            await pb.collection("attempts").update(att.id, payload);
            updatedMap.set(att.id, { ...att, ...payload });
          })
        );
      }

      setFullAttempts((prev) => prev.map((a) => updatedMap.get(a.id) || a));
      setAttempts((prev) => mergeAttemptsWithLiteFallback(prev, updatedMap));

      showAlert(
        "Hitung Ulang Selesai",
        `Skor resmi untuk ${updatedMap.size} peserta telah disinkronkan dengan kunci & koreksi terbaru.`,
        "success"
      );
    } catch (err: any) {
      showAlert("Gagal Hitung Ulang", err?.message || "Terjadi kesalahan saat menghitung ulang nilai.", "danger");
    } finally {
      setIsRegradingAll(false);
    }
  };

  const isBusy = loadingFull || isTriagingAI || isApplying || isGradingEssay || isRegradingAll;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-3xl bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-xl p-0 overflow-hidden flex flex-col max-h-[90vh]">
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-neutral-200 dark:border-neutral-800 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div>
              <DialogTitle className="text-base font-bold text-neutral-900 dark:text-neutral-100">
                Koreksi Cerdas &amp; Hitung Ulang Nilai
              </DialogTitle>
              <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1">
                Periksa variasi/typo jawaban isian singkat &amp; rumpang per jawaban unik, nilai uraian massal dengan AI, atau sinkronkan ulang seluruh skor ruangan.
              </p>
            </div>
          </div>

          {/* Tab selector */}
          <div className="flex items-center gap-2 pt-3 flex-wrap">
            <button
              type="button"
              onClick={() => setActiveTab("short_cloze")}
              disabled={isBusy}
              className={cn(
                "px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600",
                activeTab === "short_cloze"
                  ? "bg-emerald-700 text-white"
                  : "bg-neutral-100 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800"
              )}
            >
              Isian &amp; Rumpang ({textQuestions.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("uraian")}
              disabled={isBusy}
              className={cn(
                "px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600",
                activeTab === "uraian"
                  ? "bg-emerald-700 text-white"
                  : "bg-neutral-100 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800"
              )}
            >
              Uraian Massal ({essayQuestions.length})
            </button>
          </div>
        </DialogHeader>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {loadingFull ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
              <RefreshCw className="h-5 w-5 animate-spin text-emerald-600" />
              <span>Memuat jawaban lengkap peserta...</span>
            </div>
          ) : loadError ? (
            <div className="p-4 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{loadError}</span>
            </div>
          ) : activeTab === "short_cloze" ? (
            textQuestions.length === 0 ? (
              <div className="py-10 text-center text-xs text-neutral-600 dark:text-neutral-400 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-lg">
                Tidak ada soal bertipe Isian Singkat atau Isian Rumpang pada ujian ini.
              </div>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <label htmlFor="smart-grade-q-select" className="text-xs font-medium text-neutral-700 dark:text-neutral-300 shrink-0">
                      Filter Soal:
                    </label>
                    <select
                      id="smart-grade-q-select"
                      value={selectedQuestionId}
                      onChange={(e) => setSelectedQuestionId(e.target.value)}
                      disabled={isBusy}
                      className="h-9 flex-1 min-w-0 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2.5 text-xs text-neutral-800 dark:text-neutral-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600"
                    >
                      <option value="all">Semua Soal Isian &amp; Rumpang ({textQuestions.length})</option>
                      {textQuestions.map(({ q, idx, canonical }) => (
                        <option key={q.id} value={q.id}>
                          #{idx + 1} ({canonical === "isian_rumpang" ? "Rumpang" : "Isian Singkat"}) - {stripHtmlToPlain(q.rumpangText || q.text).slice(0, 60)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <NeonButton
                    variant="outline"
                    color="sky"
                    size="sm"
                    onClick={handleRunShortClozeAI}
                    disabled={isBusy || triageRows.length === 0}
                  >
                    <Sparkles className={cn("h-3.5 w-3.5", isTriagingAI && "animate-spin")} />
                    {isTriagingAI && triageProgress
                      ? `Mengecek ${triageProgress.done}/${triageProgress.total}...`
                      : `Cek ${triageRows.length} Variasi dengan AI`}
                  </NeonButton>
                </div>

                {triageRows.length === 0 ? (
                  <div className="p-6 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 text-center space-y-1">
                    <CheckCircle2 className="h-6 w-6 text-emerald-600 mx-auto" />
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      Semua jawaban siswa sudah cocok dengan kunci atau sudah dikoreksi.
                    </p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Jika Anda baru saja mengubah kunci di Bank Soal, gunakan tombol Hitung Ulang Nilai di bawah.
                    </p>
                  </div>
                ) : (
                  <div className="border border-neutral-200 dark:border-neutral-800 rounded-lg overflow-hidden">
                    <div className="px-3 py-2 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-neutral-700 dark:text-neutral-300">
                        {triageRows.length} variasi jawaban unik berstatus salah ({acceptedCount} dipilih diterima)
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setTriageRows((prev) => prev.map((r) => ({ ...r, accepted: true })))}
                          disabled={isBusy}
                          className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                        >
                          Pilih semua
                        </button>
                        <button
                          type="button"
                          onClick={() => setTriageRows((prev) => prev.map((r) => ({ ...r, accepted: false })))}
                          disabled={isBusy}
                          className="text-neutral-600 dark:text-neutral-400 hover:underline font-medium cursor-pointer"
                        >
                          Kosongkan
                        </button>
                      </div>
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-neutral-200 dark:divide-neutral-800">
                      {triageRows.map((row) => (
                        <div
                          key={row.id}
                          className={cn(
                            "p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs transition-colors",
                            row.accepted
                              ? "bg-emerald-50/50 dark:bg-emerald-950/20"
                              : "bg-white dark:bg-neutral-950"
                          )}
                        >
                          <label className="flex items-start gap-2.5 flex-1 min-w-0 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.accepted}
                              disabled={isBusy}
                              onChange={(e) =>
                                setTriageRows((prev) =>
                                  prev.map((x) => (x.id === row.id ? { ...x, accepted: e.target.checked } : x))
                                )
                              }
                              className="mt-0.5 h-4 w-4 rounded accent-emerald-600 cursor-pointer shrink-0"
                            />
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono font-bold text-neutral-700 dark:text-neutral-300">
                                  Q{row.questionIndex}
                                  {row.blankLabel ? ` (${row.blankLabel})` : ""}
                                </span>
                                <span className="font-semibold text-neutral-900 dark:text-neutral-100 bg-neutral-100 dark:bg-neutral-800 px-1.5 py-0.5 rounded break-all">
                                  &ldquo;{row.studentText}&rdquo;
                                </span>
                                <span className="text-neutral-500 dark:text-neutral-400 font-mono">
                                  ({row.count} siswa)
                                </span>
                                <span className={cn("px-1.5 py-0.5 rounded border text-[11px] font-medium", CATEGORY_BADGE_CLASS[row.category])}>
                                  {CATEGORY_LABEL[row.category]}
                                </span>
                              </div>
                              <div className="text-[11px] text-neutral-600 dark:text-neutral-400">
                                Kunci: <span className="font-mono">{row.expectedKeys.join(" / ") || "-"}</span>
                                {row.reason ? ` • AI: ${row.reason}` : ""}
                              </div>
                            </div>
                          </label>

                          {row.accepted && (
                            <select
                              aria-label="Mode penerapan jawaban"
                              value={row.applyMode}
                              disabled={isBusy}
                              onChange={(e) =>
                                setTriageRows((prev) =>
                                  prev.map((x) =>
                                    x.id === row.id
                                      ? { ...x, applyMode: e.target.value as "add_key" | "override_only" }
                                      : x
                                  )
                                )
                              }
                              className="h-8 rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2 text-[11px] font-medium text-neutral-700 dark:text-neutral-200 shrink-0"
                            >
                              <option value="add_key">Tambah ke Kunci Soal</option>
                              <option value="override_only">Override Siswa Saja</option>
                            </select>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )
          ) : essayQuestions.length === 0 ? (
            <div className="py-10 text-center text-xs text-neutral-600 dark:text-neutral-400 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-lg">
              Tidak ada soal bertipe Uraian pada ujian ini.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <label htmlFor="smart-grade-essay-select" className="text-xs font-medium text-neutral-700 dark:text-neutral-300 shrink-0">
                  Pilih Soal Uraian:
                </label>
                <select
                  id="smart-grade-essay-select"
                  value={selectedEssayQId}
                  onChange={(e) => setSelectedEssayQId(e.target.value)}
                  disabled={isBusy}
                  className="h-9 flex-1 min-w-0 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2.5 text-xs text-neutral-800 dark:text-neutral-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600"
                >
                  <option value="all">Semua Soal Uraian ({essayQuestions.length})</option>
                  {essayQuestions.map(({ q, idx }) => (
                    <option key={q.id} value={q.id}>
                      #{idx + 1} - {stripHtmlToPlain(q.text).slice(0, 70)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50">
                  <div className="text-neutral-500 dark:text-neutral-400">Total Jawaban Masuk</div>
                  <div className="text-lg font-bold font-mono text-neutral-900 dark:text-neutral-100 mt-0.5">
                    {essayStats.totalAnswered}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50">
                  <div className="text-neutral-500 dark:text-neutral-400">Sudah Dinilai</div>
                  <div className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {essayStats.alreadyGraded}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50">
                  <div className="text-neutral-500 dark:text-neutral-400">Belum Dinilai</div>
                  <div className="text-lg font-bold font-mono text-amber-700 dark:text-amber-400 mt-0.5">
                    {essayStats.pendingCount}
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={overwriteGradedEssay}
                  disabled={isBusy}
                  onChange={(e) => setOverwriteGradedEssay(e.target.checked)}
                  className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                />
                <span>Nilai ulang jawaban yang sudah pernah dinilai manual/AI sebelumnya</span>
              </label>

              {essayProgress && (
                <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-medium text-neutral-700 dark:text-neutral-300">
                    <span>Progres Penilaian AI Uraian</span>
                    <span className="font-mono font-bold">
                      {essayProgress.done}/{essayProgress.total}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                    <div
                      className="h-full w-full bg-emerald-600 origin-left transition-transform duration-300"
                      style={{
                        transform: `scaleX(${essayProgress.total > 0 ? Math.min(1, essayProgress.done / essayProgress.total) : 0})`,
                      }}
                    />
                  </div>
                  {essayProgress.errors.length > 0 && (
                    <div className="max-h-24 overflow-y-auto text-[11px] text-rose-700 dark:text-rose-400 space-y-0.5">
                      {essayProgress.errors.map((err, i) => (
                        <div key={i}>{err}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-5 py-3.5 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <NeonButton
            variant="secondary"
            size="sm"
            onClick={handleRecalculateAllScores}
            disabled={isBusy || fullAttempts.length === 0}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", isRegradingAll && "animate-spin")} />
            {isRegradingAll ? "Menghitung Ulang..." : "Hitung Ulang Semua Nilai"}
          </NeonButton>

          <div className="flex items-center justify-end gap-2">
            <NeonButton
              variant="ghost"
              size="sm"
              onClick={() => handleClose(false)}
              disabled={isApplying || isRegradingAll}
            >
              {isTriagingAI || isGradingEssay ? "Batalkan" : "Tutup"}
            </NeonButton>

            {activeTab === "short_cloze" && textQuestions.length > 0 && (
              <NeonButton
                variant="primary"
                size="sm"
                onClick={handleApplyShortCloze}
                disabled={isBusy || acceptedCount === 0}
              >
                <Check className="h-3.5 w-3.5" />
                {isApplying ? "Menerapkan..." : `Terapkan (${acceptedCount}) & Hitung Ulang`}
              </NeonButton>
            )}

            {activeTab === "uraian" && essayQuestions.length > 0 && (
              <NeonButton
                variant="primary"
                size="sm"
                onClick={handleRunBatchEssayAI}
                disabled={isBusy || (!overwriteGradedEssay && essayStats.pendingCount === 0)}
              >
                <Sparkles className={cn("h-3.5 w-3.5", isGradingEssay && "animate-spin")} />
                {isGradingEssay ? "Menilai AI..." : "Nilai Uraian Massal dengan AI"}
              </NeonButton>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default SmartGradeDialog;
