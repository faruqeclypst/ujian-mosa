import {
  TYPE_ALIAS_MAP,
  extractStatementsFromText,
} from "../pages/admin/questions/utils/questionNormalize";

export interface BenarSalahStatement {
  id: string;
  text: string;
  answer: "benar" | "salah";
}

export const DEFAULT_BENAR_SALAH_PROMPT_TEXT =
  "Tentukan nilai kebenaran (Benar atau Salah) untuk pernyataan berikut:";

const BENAR_SALAH_TYPE_ALIASES = new Set([
  "benar_salah",
  "benar-salah",
  "benar salah",
  "benar/salah",
  "true_false",
  "true-false",
  "true false",
  "true/false",
  "tf",
  "bs",
  "b/s",
  "pilihan_benar_salah",
  "pernyataan_benar_salah",
]);

const BENAR_TOKENS = new Set(["benar", "betul", "true", "b", "t"]);
const SALAH_TOKENS = new Set(["salah", "keliru", "false", "s", "f"]);

function stripHtmlAndMarker(raw: unknown): string {
  return String(raw ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/^[a-eA-E][.)]\s+/, "")
    .replace(/[.!?:;]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function classifyTrueFalseLabel(text: unknown): "benar" | "salah" | null {
  const norm = stripHtmlAndMarker(text);
  if (!norm) return null;
  if (BENAR_TOKENS.has(norm)) return "benar";
  if (SALAH_TOKENS.has(norm)) return "salah";
  return null;
}

export function parseStatementAnswer(raw: unknown): "benar" | "salah" {
  if (typeof raw === "boolean") {
    return raw ? "benar" : "salah";
  }
  const s = stripHtmlAndMarker(raw);
  if (!s) return "benar";
  if (
    SALAH_TOKENS.has(s) ||
    s === "0" ||
    s === "no" ||
    s === "tidak" ||
    s.includes("salah") ||
    s.includes("false")
  ) {
    return "salah";
  }
  return "benar";
}

export function normalizeQuestionTypeAlias(rawType?: string): string {
  const raw = String(rawType || "").trim().toLowerCase();
  if (!raw) return "pilihan_ganda";
  const normalizedSpace = raw.replace(/\s+/g, "_");
  if (BENAR_SALAH_TYPE_ALIASES.has(raw) || BENAR_SALAH_TYPE_ALIASES.has(normalizedSpace)) {
    return "benar_salah";
  }
  return TYPE_ALIAS_MAP[raw] || TYPE_ALIAS_MAP[normalizedSpace] || raw;
}

function getChoiceEntries(rawChoices: any): Array<{ key: string; text: string; isCorrect: boolean }> {
  if (!rawChoices || typeof rawChoices !== "object") return [];
  if (Array.isArray(rawChoices)) {
    return rawChoices.map((c, idx) => ({
      key: String.fromCharCode(97 + idx),
      text: typeof c === "object" && c !== null ? String(c.text ?? "") : String(c ?? ""),
      isCorrect: typeof c === "object" && c !== null ? Boolean(c.isCorrect) : false,
    }));
  }
  return Object.entries(rawChoices).map(([k, val]) => ({
    key: k.toLowerCase(),
    text:
      typeof val === "object" && val !== null
        ? String((val as any).text ?? "")
        : String(val ?? ""),
    isCorrect:
      typeof val === "object" && val !== null ? Boolean((val as any).isCorrect) : false,
  }));
}

export function isBinaryBenarSalahChoices(rawChoices: any): boolean {
  const nonEmpty = getChoiceEntries(rawChoices).filter(
    (entry) => stripHtmlAndMarker(entry.text) !== ""
  );
  if (nonEmpty.length !== 2) return false;
  const labels = nonEmpty.map((entry) => classifyTrueFalseLabel(entry.text));
  return labels.includes("benar") && labels.includes("salah");
}

function inferSingleTrueFalseAnswer(rawQ: any, rawChoices: any): "benar" | "salah" {
  if (typeof rawQ?.isCorrect === "boolean") {
    return rawQ.isCorrect ? "benar" : "salah";
  }
  const explicitAns = rawQ?.answer ?? rawQ?.kunci;
  if (explicitAns !== undefined && String(explicitAns).trim() !== "") {
    const label = classifyTrueFalseLabel(explicitAns);
    if (label) return label;
  }

  const entries = getChoiceEntries(rawChoices);
  const flaggedChoice = entries.find((e) => e.isCorrect);
  if (flaggedChoice) {
    const label = classifyTrueFalseLabel(flaggedChoice.text);
    if (label) return label;
  }

  const keyRaw = String(
    rawQ?.correctKey || rawQ?.answerKey || rawQ?.correctAnswer || rawQ?.answer_key || ""
  )
    .trim()
    .toLowerCase();

  if (keyRaw) {
    // Check letter key against actual choice text first so "b" -> "Salah" isn't confused with "Benar".
    const matchingChoice = entries.find((e) => e.key === keyRaw);
    if (matchingChoice) {
      const label = classifyTrueFalseLabel(matchingChoice.text);
      if (label) return label;
    }

    const colonPart = keyRaw.includes(":") ? keyRaw.split(":").slice(1).join(":") : keyRaw;
    const directLabel = classifyTrueFalseLabel(colonPart);
    if (directLabel) return directLabel;
    if (colonPart.includes("salah") || colonPart.includes("false")) return "salah";
  }

  return "benar";
}

function normalizeAnswerKeyForExtraction(rawKey: unknown): string {
  if (!rawKey) return "";
  if (Array.isArray(rawKey)) {
    return rawKey.map((item, idx) => `${idx + 1}:${parseStatementAnswer(item)}`).join(",");
  }
  const str = String(rawKey).trim();
  if (!str) return "";
  return str
    .split(",")
    .map((part, idx) => {
      const trimmed = part.trim();
      if (!trimmed) return "";
      if (trimmed.includes(":")) {
        const [k, ...rest] = trimmed.split(":");
        return `${k.trim()}:${parseStatementAnswer(rest.join(":"))}`;
      }
      return `${idx + 1}:${parseStatementAnswer(trimmed)}`;
    })
    .filter(Boolean)
    .join(",");
}

function buildStatementsKeyMap(rawKey: unknown): Record<string, "benar" | "salah"> {
  const map: Record<string, "benar" | "salah"> = {};
  const normalized = normalizeAnswerKeyForExtraction(rawKey);
  if (!normalized) return map;
  normalized.split(",").forEach((entry) => {
    const [id, ans] = entry.split(":");
    if (id && ans) {
      map[id.trim()] = ans.trim() === "salah" ? "salah" : "benar";
    }
  });
  return map;
}

function stripRedundantBenarSalahSuffix(text: string): string {
  const cleaned = text
    .replace(/\s*\(\s*benar\s*[\/atau,-]+\s*salah\s*\)\s*[.?!]*$/i, "")
    .trim();
  return cleaned || text.trim();
}

/**
 * Menormalkan butir soal Benar/Salah (termasuk yang masih berbentuk PG 2 opsi A/B)
 * menjadi format native Matriks ANBK (`type: "benar_salah"` dengan array `statements`
 * dan tanpa `choices` A/B).
 */
export function normalizeBenarSalahItem<T extends Record<string, any>>(
  item: T,
  options?: { requestedType?: string }
): T {
  if (!item || typeof item !== "object") return item;

  const rawType = item.type || item.field || options?.requestedType || "pilihan_ganda";
  let canonicalType = normalizeQuestionTypeAlias(rawType);
  const rawChoices = item.choices || item.options;

  if (canonicalType === "pilihan_ganda") {
    if (isBinaryBenarSalahChoices(rawChoices)) {
      canonicalType = "benar_salah";
    } else if (
      Array.isArray(item.statements) &&
      item.statements.length > 0 &&
      !item.columns &&
      !item.categories
    ) {
      canonicalType = "benar_salah";
    }
  }

  if (canonicalType !== "benar_salah") {
    return item;
  }

  const rawText = String(item.text || item.question || "").trim();
  const rawStatements = Array.isArray(item.statements)
    ? item.statements
    : Array.isArray(item.options?.statements)
    ? item.options.statements
    : [];
  const answerMapFromKey = buildStatementsKeyMap(
    item.answerKey || item.correctKey || item.correctAnswer || item.answer_key
  );

  let statements: BenarSalahStatement[] = [];
  if (rawStatements.length > 0) {
    statements = rawStatements
      .map((st: any, idx: number) => {
        const id = String(st?.id ?? idx + 1);
        const text =
          typeof st === "string"
            ? st.trim()
            : String(st?.text || st?.statement || "").trim();
        const rawAns =
          typeof st === "object" && st !== null
            ? st.answer ?? st.jawaban ?? st.kunci ?? st.isCorrect
            : undefined;
        const answer =
          rawAns !== undefined && String(rawAns).trim() !== ""
            ? parseStatementAnswer(rawAns)
            : answerMapFromKey[id] || answerMapFromKey[String(idx + 1)] || "benar";
        return { id, text, answer };
      })
      .filter((st: BenarSalahStatement) => st.text !== "");
  }

  let finalText = rawText;

  if (statements.length === 0 && rawText) {
    const normalizedKey = normalizeAnswerKeyForExtraction(
      item.answerKey || item.correctKey || item.correctAnswer || item.answer_key
    );
    const extracted = extractStatementsFromText(rawText, normalizedKey);
    if (extracted && extracted.statements.length > 0) {
      statements = extracted.statements.map((st, idx) => ({
        id: String(st.id || idx + 1),
        text: String(st.text || "").trim(),
        answer: parseStatementAnswer(st.answer),
      }));
      finalText = extracted.cleanText?.trim() || DEFAULT_BENAR_SALAH_PROMPT_TEXT;
    } else {
      const statementText = stripRedundantBenarSalahSuffix(rawText);
      if (statementText) {
        const inferredAnswer = inferSingleTrueFalseAnswer(item, rawChoices);
        statements = [
          {
            id: "1",
            text: statementText,
            answer: inferredAnswer,
          },
        ];
        finalText = DEFAULT_BENAR_SALAH_PROMPT_TEXT;
      }
    }
  } else if (statements.length > 0 && !finalText) {
    finalText = DEFAULT_BENAR_SALAH_PROMPT_TEXT;
  }

  const answerKey =
    statements.length > 0
      ? statements.map((s) => `${s.id}:${s.answer}`).join(",")
      : String(item.answerKey || "");

  return {
    ...item,
    text: finalText,
    type: "benar_salah",
    choices: undefined,
    statements,
    answerKey,
    correctKey: answerKey,
  };
}
