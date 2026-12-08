/**
 * Shared HTML & text sanitization for question bank, rich-text paste, and CBT rendering.
 * Keeps valid KaTeX math blocks ($...$, $$...$$, \(...\), \[...\]) and <pre class="ql-syntax">
 * untouched while stripping Quill cursor artifacts, BOM/zero-width chars, stray double
 * backslashes near RTL Arabic text, empty block tags, and bloated inline styles.
 */

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/;
const INVISIBLE_BOM_RE = /[\uFEFF\u200B\u2060]/g;
const QUILL_CURSOR_SPAN_RE = /<span\b[^>]*class\s*=\s*["'][^"']*\bql-cursor\b[^"']*["'][^>]*>[\s\S]*?<\/span>/gi;

// Matches code blocks or LaTeX math segments so backslashes inside math (e.g. matrix row breaks) stay intact.
const PROTECTED_SEGMENT_RE =
  /(<pre\b[^>]*class\s*=\s*["'][^"']*ql-syntax[^"']*["'][^>]*>[\s\S]*?<\/pre>|\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$(?:\\.|[^$\n\\])+\$)/g;

const NOISY_STYLE_PROPS = new Set([
  "orphans",
  "widows",
  "tab-size",
  "font-variant-ligatures",
  "font-variant-caps",
  "font-variant-numeric",
  "font-variant-east-asian",
  "font-variant-position",
  "font-variant-alternates",
  "-webkit-text-stroke-width",
  "text-decoration-thickness",
  "text-decoration-style",
  "text-decoration-color",
  "white-space-collapse",
  "text-wrap-mode",
]);

function mapOutsideMathSegments(input: string, transform: (segment: string) => string): string {
  if (!input) return input;
  let out = "";
  let lastIndex = 0;
  PROTECTED_SEGMENT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PROTECTED_SEGMENT_RE.exec(input)) !== null) {
    if (match.index > lastIndex) {
      out += transform(input.slice(lastIndex, match.index));
    }
    out += match[0];
    lastIndex = PROTECTED_SEGMENT_RE.lastIndex;
  }
  if (lastIndex < input.length) {
    out += transform(input.slice(lastIndex));
  }
  return out;
}

function cleanOutsideBackslashes(segment: string): string {
  // Remove stray double backslashes directly before/after RTL Arabic (e.g. "\\ سوق")
  let cleaned = segment.replace(
    /\\\\+[ \t]*(?=[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC])/g,
    ""
  );
  cleaned = cleaned.replace(
    /([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC])[ \t]*\\\\+/g,
    "$1"
  );
  // Remove standalone stray double backslashes before HTML tags or line ends (not followed by ASCII command letters)
  cleaned = cleaned.replace(/\\\\+(?=[ \t]*(?:<|$|\r?\n))/g, "");
  return cleaned;
}

function cleanInlineStyleAttribute(styleValue: string): string {
  const declarations = styleValue.split(";").map((s) => s.trim()).filter(Boolean);
  const kept: string[] = [];
  for (const decl of declarations) {
    const colonIdx = decl.indexOf(":");
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    if (!prop || prop.startsWith("mso-") || prop.startsWith("-webkit-") || NOISY_STYLE_PROPS.has(prop)) {
      continue;
    }
    kept.push(`${prop}: ${decl.slice(colonIdx + 1).trim()}`);
  }
  return kept.join("; ");
}

/**
 * Cleans plain-text inputs (matching pairs, true/false statements, sequence items, short answers)
 * of invisible BOM/Quill cursor characters and stray escapes next to RTL text.
 */
export function sanitizePlainText(raw: string): string {
  if (!raw || typeof raw !== "string") return "";
  let cleaned = raw.replace(QUILL_CURSOR_SPAN_RE, "").replace(INVISIBLE_BOM_RE, "");
  cleaned = mapOutsideMathSegments(cleaned, cleanOutsideBackslashes);
  return cleaned;
}

/**
 * Cleans question / choice / stimulus HTML of DOM-bloating empty tags, Quill cursor spans,
 * invisible BOM chars, noisy paste styles, and stray double backslashes outside math delimiters.
 */
export function sanitizeQuestionHtml(html: string): string {
  if (!html || typeof html !== "string") return "";

  // Strip Quill cursor spans and invisible BOM / zero-width space everywhere first so they cannot enter math or BiDi runs
  let processed = html.replace(QUILL_CURSOR_SPAN_RE, "").replace(INVISIBLE_BOM_RE, "");

  // Clean stray \\ outside math/code blocks without touching valid LaTeX \\ inside $...$ / $$...$$ / \(...\) / \[...\]
  processed = mapOutsideMathSegments(processed, cleanOutsideBackslashes);

  // Strip noisy inline CSS declarations and drop empty style attributes
  processed = processed.replace(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (_m, dq, sq) => {
    const cleaned = cleanInlineStyleAttribute(String(dq ?? sq ?? ""));
    return cleaned ? ` style="${cleaned}"` : "";
  });

  // Remove empty headings (e.g. <h1><br></h1>, <h2>&nbsp;</h2>) that bloat DOM without meaningful content
  processed = processed.replace(/<h[1-6]\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>|<span\b[^>]*><\/span>)*<\/h[1-6]>/gi, "");

  // Collapse repeated empty paragraphs down to at most one, then strip leading/trailing empty blocks
  processed = processed.replace(/(?:<p\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>\s*){2,}/gi, "<p><br></p>");
  processed = processed
    .replace(/^(\s*<(?:p|div)\b[^>]*>(?:\s|<br\s*\/?>|&nbsp;)*<\/(?:p|div)>\s*)+/gi, "")
    .replace(/^(\s*<br\s*\/?>\s*)+/gi, "")
    .replace(/(\s*<(?:p|div)\b[^>]*>(?:\s|<br\s*\/?>|&nbsp;)*<\/(?:p|div)>\s*)+$/gi, "")
    .replace(/(\s*<br\s*\/?>\s*)+$/gi, "");

  // Unwrap plain attribute-less spans repeatedly (e.g. nested empty paste spans)
  let prev = "";
  let iter = 0;
  while (prev !== processed && iter < 4) {
    prev = processed;
    processed = processed.replace(/<span\s*>([^<]*)<\/span>/gi, "$1");
    iter++;
  }

  return processed;
}

export { ARABIC_CHAR_RE };
