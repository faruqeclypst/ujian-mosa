import React, { useEffect, useRef, useMemo, useState } from "react";
import renderMathInElement from "katex/dist/contrib/auto-render";
import "katex/dist/katex.min.css";
import "katex/dist/contrib/mhchem";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { vscDarkPlus, ghcolors } from "react-syntax-highlighter/dist/esm/styles/prism";
import { Terminal, Check, Copy } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";
import { sanitizeQuestionHtml } from "../../lib/sanitizeHtml";
  
interface MathTextProps {
  content: string;
  className?: string;
  disableJustify?: boolean;
  disableLinks?: boolean;
}

/**
 * MathText Component
 * Renders HTML content and automatically scans for LaTeX math formulas
 * between delimiters like \( ... \), \[ ... \], $ ... $, and $$ ... $$
 */
export const MathText: React.FC<MathTextProps> = ({ content, className = "", disableJustify = false, disableLinks = false }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  // 🔍 Processor for KaTeX
  const runKatex = (el: HTMLElement) => {
    try {
      renderMathInElement(el, {
        delimiters: [
          { left: "$$", right: "$$", display: true },
          { left: "$", right: "$", display: false },
          { left: "\\(", right: "\\)", display: false },
          { left: "\\[", right: "\\]", display: true },
        ],
        throwOnError: false,
        preProcess: (math) => {
          let processed = math.trim();
          
          // 🔧 Fix arrow notation FIRST (before any other processing)
          // This ensures → and -> are converted to \to everywhere
          processed = processed.replace(/→/g, '\\to');
          processed = processed.replace(/->/g, '\\to');
          
          // Skip auto-fix if already has proper LaTeX commands
          const hasLatexCommands = processed.match(/\\[a-zA-Z]/);
          
          if (!hasLatexCommands) {
            // Auto-fix: kata-kata math yang lupa backslash (hanya jika BELUM ada backslash di depannya)
            const fixList = [
              // Trigonometri dasar
              'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
              // Trigonometri inverse
              'arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc',
              // Trigonometri hiperbolik
              'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch',
              // Trigonometri hiperbolik inverse
              'arcsinh', 'arccosh', 'arctanh', 'arccoth', 'arcsech', 'arccsch',
              // Kalkulus & operator
              'int', 'sum', 'prod', 'lim', 'infty', 'partial', 'nabla',
              // Fungsi matematika
              'sqrt', 'log', 'ln', 'exp', 'max', 'min', 'sup', 'inf',
              'det', 'dim', 'deg', 'gcd', 'lcm', 'mod',
              // Huruf Yunani kecil
              'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 
              'theta', 'vartheta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 
              'pi', 'varpi', 'rho', 'varrho', 'sigma', 'varsigma', 'tau', 'upsilon', 
              'phi', 'varphi', 'chi', 'psi', 'omega',
              // Huruf Yunani besar
              'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon', 
              'Phi', 'Psi', 'Omega',
              // Operator & simbol
              'frac', 'dfrac', 'tfrac', 'binom', 'left', 'right', 
              'times', 'div', 'pm', 'mp', 'cdot', 'ast', 'star', 'circ', 'bullet',
              'leq', 'geq', 'neq', 'approx', 'equiv', 'cong', 'sim', 'propto',
              'subset', 'supset', 'subseteq', 'supseteq', 'in', 'notin', 'ni',
              'cup', 'cap', 'wedge', 'vee', 'oplus', 'ominus', 'otimes',
              // Panah
              'to', 'rightarrow', 'leftarrow', 'leftrightarrow', 'Rightarrow', 'Leftarrow', 'Leftrightarrow',
              'mapsto', 'implies', 'iff',
              // Dekorasi
              'vec', 'hat', 'bar', 'tilde', 'dot', 'ddot', 'overline', 'underline',
              // Titik-titik
              'ldots', 'cdots', 'vdots', 'ddots',
              // Logika
              'forall', 'exists', 'nexists', 'neg', 'land', 'lor',
              // Lain-lain
              'angle', 'degree', 'prime', 'emptyset', 'varnothing'
            ];
            
            fixList.forEach(word => {
              const regex = new RegExp(`(?<!\\\\)\\b${word}\\b`, 'g');
              processed = processed.replace(regex, `\\${word}`);
            });
          }
          
          // 🔧 Fix limit notation with subscripts
          // Handles: \lim_{x\to 0}, \lim x\to 0, lim_{x\to 0}, etc.
          // The subscript should be wrapped in {} and use \to
          processed = processed.replace(/\\lim\s*_?\s*\{?\s*([a-zA-Z])\s*\\to\s*([^}]+)\}?/gi, '\\lim_{$1 \\to $2}');
          processed = processed.replace(/\\lim\s+([a-zA-Z])\s*\\to\s*(\S+)/gi, '\\lim_{$1 \\to $2}');
          
          // Jika setelah fix masih tidak ada command math sama sekali, 
          // dan panjang > 2, dan tidak mengandung operator/angka math, wrap sebagai teks
          const hasAnyMath = processed.match(/[\\^_{}]/) || processed.match(/[+\-*/=<>]/) || processed.match(/\d/);
          if (!hasAnyMath && processed.length > 2) {
            processed = `\\text{${processed}}`;
          }
          
          return processed;
        }
      });
    } catch (error) {
      console.error("KaTeX rendering error:", error);
    }
  };

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    // Run KaTeX on all HTML segments
    const segments = root.querySelectorAll('.html-segment');
    segments.forEach(seg => runKatex(seg as HTMLElement));

    // Promote wide unbreakable inline formulas (e.g. giant fractions/matrices) to touch horizontal scroll
    const syncOverflowMathScroll = () => {
      const el = containerRef.current;
      if (!el) return;
      const maxContainerWidth = el.clientWidth;
      if (maxContainerWidth <= 0) return;

      el.querySelectorAll<HTMLElement>('.katex').forEach((katexEl) => {
        if (katexEl.closest('.katex-display')) return;
        const boundEl = katexEl.closest('.html-segment') as HTMLElement | null;
        const limitWidth = boundEl && boundEl.clientWidth > 0 ? boundEl.clientWidth : maxContainerWidth;
        katexEl.classList.remove('katex-overflow-scroll');
        if (katexEl.scrollWidth > limitWidth + 2) {
          katexEl.classList.add('katex-overflow-scroll');
        }
      });
    };

    const rafId = window.requestAnimationFrame(syncOverflowMathScroll);
    window.addEventListener('resize', syncOverflowMathScroll);

    // Add load handlers to images for placeholder support
    const images = root.querySelectorAll('img');
    images.forEach(img => {
      if (disableLinks) {
        img.setAttribute('draggable', 'false');
        (img.style as any).webkitUserDrag = 'none';
        (img.style as any).webkitTouchCallout = 'none';
        img.style.userSelect = 'none';
      }
      if (img.complete && img.naturalWidth > 0) {
        img.setAttribute('data-loaded', 'true');
      } else {
        img.addEventListener('load', () => img.setAttribute('data-loaded', 'true'), { once: true });
        img.addEventListener('error', () => img.setAttribute('data-loaded', 'true'), { once: true });
      }
    });

    if (disableLinks) {
      root.querySelectorAll('a, area').forEach(el => {
        el.removeAttribute('href');
        el.removeAttribute('xlink:href');
        el.removeAttribute('target');
        el.removeAttribute('download');
        el.removeAttribute('ping');
        el.setAttribute('tabindex', '-1');
      });
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncOverflowMathScroll);
    };
  }, [content, disableLinks]);

  /**
   * 🧩 Content Splitter
   * Detects <pre class="ql-syntax"> blocks from Quill and separates them
   */
  const parsedContent = useMemo(() => {
    if (!content) return [];
    
    let processedContent = content;

    const parts: Array<{ type: 'html' | 'code'; value: string; language?: string }> = [];
    // Regex matches <pre class="ql-syntax" ...>content</pre>
    const regex = /<pre[^>]*class="[^"]*ql-syntax[^"]*"[^>]*>(.*?)<\/pre>/gs;
    
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(processedContent)) !== null) {
      // Add HTML before the code block
      if (match.index > lastIndex) {
        let htmlVal = processedContent.substring(lastIndex, match.index);
        // Clean trailing empty paragraphs before code block
        htmlVal = htmlVal.replace(/(<p><br><\/p>\s*)+$/i, '');
        // Only push if not completely empty after trim
        if (htmlVal.trim() || htmlVal.includes('<img')) {
          parts.push({ type: 'html', value: htmlVal });
        }
      }

      // Clean HTML entities inside code block
      const code = match[1]
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");

      // Extract language if specified or auto-detect based on simple heuristics
      let language = '';
      const langMatch = match[0].match(/data-language="([^"]*)"/);
      
      if (langMatch && langMatch[1] && langMatch[1] !== 'auto' && langMatch[1] !== 'undefined') {
        language = langMatch[1];
      } else {
        // Simple heuristics detection
        if (/<\?php/i.test(code)) language = 'php';
        else if (/\b(cout|cin|#include\s*<[a-z.]+>|std::)\b/.test(code)) language = 'cpp';
        else if (/\b(public\s+class|System\.out\.println|public\s+static\s+void)\b/.test(code)) language = 'java';
        else if (/\b(def\s+\w+\(|import\s+[a-z_]+|print\s*\(|from\s+[a-z_]+\s+import|elif\b|input\s*\(|len\s*\(|range\s*\(|self\.|__init__|lambda\s|True|False|None)\b/.test(code) && !code.includes('{')) language = 'python';
        else if (/<\/?html|<\/?head|<\/?body|<\/?div|<\/?span|<\/?p|</i.test(code) && !code.includes('<?')) language = 'html';
        else if (/\b(SELECT|INSERT|UPDATE|DELETE|CREATE TABLE)\b/i.test(code)) language = 'sql';
        else if (/\b(func\s+\w+|fmt\.|package\s+main)\b/.test(code)) language = 'go';
        else language = 'javascript'; // Default fallback
      }

      parts.push({ 
        type: 'code', 
        value: code,
        language
      });

      lastIndex = regex.lastIndex;
    }

    // Add remaining HTML
    if (lastIndex < processedContent.length) {
      let htmlVal = processedContent.substring(lastIndex);
      // Clean leading empty paragraphs after code block
      htmlVal = htmlVal.replace(/^(<p><br><\/p>\s*)+/i, '');
      if (htmlVal.trim() || htmlVal.includes('<img')) {
        parts.push({ type: 'html', value: htmlVal });
      }
    }

    return parts;
  }, [content]);

  const processHtml = (html: string) => {
    if (!html) return "";
    // Strip Quill cursor spans, BOM/zero-width artifacts, stray \\ before RTL, empty tags, and noisy inline styles
    let processed = sanitizeQuestionHtml(html);

    // Neutralize external links and image drag in CBT so pasted <a href><img/></a> only zooms
    if (disableLinks) {
      processed = processed.replace(/<(a|area)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi, (_m, tag, attrs) => {
        const safeAttrs = String(attrs || "")
          .replace(/\s+(?:xlink:)?href\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
          .replace(/\s+target\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
          .replace(/\s+download(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi, "")
          .replace(/\s+ping\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
          .replace(/\s+rel\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
          .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
        return `<${tag}${safeAttrs} tabindex="-1" data-cbt-blocked-link="true">`;
      });
      processed = processed.replace(/<img\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi, (_m, attrs) => {
        const cleaned = String(attrs || "")
          .replace(/\s+draggable\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>/]+)/gi, "")
          .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>/]+)/gi, "");
        const hasSelfClose = /(?:^|[\s"'])\/\s*$/.test(cleaned);
        const body = hasSelfClose ? cleaned.replace(/\/\s*$/, "") : cleaned;
        return `<img${body} draggable="false"${hasSelfClose ? " /" : ""}>`;
      });
    }

    // Remove justify alignment when disableJustify is enabled (e.g. for exam choice options)
    if (disableJustify) {
      processed = processed
        .replace(/\bql-align-justify\b/g, '')
        .replace(/text-align\s*:\s*justify\s*;?/gi, 'text-align: left;')
        .replace(/align\s*=\s*["']?justify["']?/gi, 'align="left"');
    }

    // 0. Strip dark text colors so they inherit parent color (fixes dark mode readability)
    // Remove color styles that are dark/black — they become invisible in dark mode
    // IMPORTANT: Use negative lookbehind to avoid stripping "background-color" 
    const darkColors = /(?<!background-)color\s*:\s*(#[0-3][0-9a-f]{5}|#[0-3][0-9a-f]{2}|black|rgb\s*\(\s*[0-9]{1,2}\s*,\s*[0-9]{1,2}\s*,\s*[0-9]{1,2}\s*\)|windowtext)/gi;
    processed = processed.replace(/style="([^"]*)"/gi, (match, styleContent) => {
      const cleaned = styleContent.replace(darkColors, '').replace(/;\s*;/g, ';').replace(/^\s*;\s*/, '').replace(/\s*;\s*$/, '');
      if (!cleaned.trim()) return '';
      return `style="${cleaned}"`;
    });
    // Also strip color attribute on <span> from Quill (e.g. <span style="color: #000;">)
    processed = processed.replace(/<span\s+style="\s*">/gi, '<span>');
    // Remove empty spans that are left over
    processed = processed.replace(/<span>([^<]*)<\/span>/gi, '$1');
    
    // 0.1 Clean & Convert common LaTeX text-mode formatting commands that appear in questions
    processed = processed.replace(/\\noindent\s*/gi, "");
    processed = processed.replace(/\\(?:dots|ldots|cdots)\b/g, "...");
    processed = processed.replace(/\\newline\b/gi, "<br/>");
    processed = processed.replace(/\\par\b/gi, "<br/>");
    processed = processed.replace(/\\qquad\b/g, "&emsp;&emsp;").replace(/\\quad\b/g, "&emsp;");

    // Convert text styles (loop to handle nested formatting)
    let prevText;
    let formatIter = 0;
    do {
      prevText = processed;
      processed = processed.replace(/\\textbf\{([^{}]+)\}/gi, "<strong>$1</strong>");
      processed = processed.replace(/\\(?:textit|emph)\{([^{}]+)\}/gi, "<em>$1</em>");
      processed = processed.replace(/\\underline\{([^{}]+)\}/gi, "<u>$1</u>");
      processed = processed.replace(/\\(?:sout|st)\{([^{}]+)\}/gi, "<s>$1</s>");
      processed = processed.replace(/\\textsuperscript\{([^{}]+)\}/gi, "<sup>$1</sup>");
      processed = processed.replace(/\\textsubscript\{([^{}]+)\}/gi, "<sub>$1</sub>");
      formatIter++;
    } while (prevText !== processed && formatIter < 5);

    // 1. Convert HTML fractions to LaTeX (e.g. <sup>3</sup>&frasl;<sub>2</sub> → $\frac{3}{2}$)
    processed = processed.replace(
      /<sup>([^<]+)<\/sup>\s*(?:&frasl;|\/)\s*<sub>([^<]+)<\/sub>/gi,
      (_, num, den) => "$\\frac{" + num.trim() + "}{" + den.trim() + "}$"
    );
    
    // 2. Convert HTML log with base (e.g. <sup>2</sup>log → ${}^{2}\log$)
    processed = processed.replace(
      /<sup>([^<]+)<\/sup>\s*log/gi,
      (_, base) => "${}^{" + base.trim() + "}\\!\\log$"
    );

    // 3. Convert standalone <sup>x</sup><sub>y</sub> patterns that look like fractions
    processed = processed.replace(
      /<sup>([^<]+)<\/sup>\s*<sub>([^<]+)<\/sub>/gi,
      (_, num, den) => "$\\frac{" + num.trim() + "}{" + den.trim() + "}$"
    );
    
    // 2. Arabic Detection & Styling (Premium Quranic Look)
    // Skip if content already has dir="rtl" (AI already formatted it)
    if (processed.includes('dir="rtl"')) {
      // Just ensure proper styling on existing RTL elements
      processed = processed.replace(
        /<p\s+dir="rtl"([^>]*)>/g, 
        `<p dir="rtl" style="font-family:'Amiri','Noto Sans Arabic',serif;font-size:145%;line-height:2.4;text-align:right;direction:rtl;unicode-bidi:isolate;padding:12px 0;"$1>`
      );
      processed = processed.replace(
        /<span\s+dir="rtl"([^>]*)>/g,
        `<span dir="rtl" style="font-family:'Amiri','Noto Sans Arabic',serif;font-size:120%;line-height:inherit;direction:rtl;unicode-bidi:isolate;"$1>`
      );
      return processed;
    }
    
    // Auto-detect Arabic text and style it (note: Arabic Presentation Forms-B ends at \uFEFC; exclude U+FEFF BOM)
    const arabicRegex = /((?:["'«:(]\s*)?[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC\u0660-\u0669]+(?:[\s\u060C\u061B\u061F\u06D4]+[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC\u0660-\u0669]+)*(?:\s*["'»):.])?)/g;
    
    processed = processed.replace(arabicRegex, (match) => {
      const cleanMatch = match.trim();
      if (cleanMatch.length < 2 && !/[\u0621-\u064A]/.test(cleanMatch)) return match;

      // Teks Arab di dalam kalimat campuran SELALU inline mengikuti aliran
      // kalimat — tidak pernah dijadikan blok/baris baru, sepanjang apa pun.
      // Blok ayat besar rata kanan hanya untuk paragraf yang memang berdiri
      // sendiri dengan dir="rtl" eksplisit (cabang di atas).
      return `<span dir="rtl" class="arabic-text" style="
        font-family: 'Amiri', 'Noto Sans Arabic', serif;
        font-size: 120%;
        line-height: inherit;
        direction: rtl;
        unicode-bidi: isolate;
      ">${match}</span>`;
    });

    return processed;
  };

  return (
    <div ref={containerRef} className={`math-content premium-math min-w-0 max-w-full ${className}`}>
      {parsedContent.length === 0 ? (
        <div 
          className="html-segment" 
          dangerouslySetInnerHTML={{ __html: processHtml(content) }} 
        />
      ) : (
        parsedContent.map((part, i) => (
          part.type === 'code' ? (
            <CodeSegment key={i} value={part.value} language={part.language} />
          ) : (
            <div 
              key={i} 
              className="html-segment" 
              dangerouslySetInnerHTML={{ __html: processHtml(part.value) }} 
            />
          )
        ))
      )}
    </div>
  );
};

/**
 * 🎨 Specialized Code Segment for MathText
 * Includes Copy Feedback & Premium Visuals
 */
const CodeSegment: React.FC<{ value: string; language?: string }> = ({ value, language }) => {
  const { actualTheme } = useTheme();
  const [copied, setCopied] = useState(false);
  const isDark = actualTheme === 'dark';

  const handleCopy = () => {
    navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className={`group rounded-2xl overflow-hidden my-1 border transition-all duration-300 ${
      isDark 
      ? "bg-[#1e1e1e] border-slate-800 hover:border-indigo-500/30" 
      : "bg-white border-slate-200 hover:border-indigo-500/20"
    }`}>
      {/* Header Snippet Bar */}
      <div className={`px-4 py-2 flex items-center justify-between border-b ${
        isDark ? "bg-slate-950 border-white/5" : "bg-slate-50 border-slate-200"
      }`}>
        <div className="flex items-center gap-2.5">
          <div className="flex gap-1.5 mr-2">
            <div className={`w-2.5 h-2.5 rounded-full ${isDark ? "bg-rose-500/80" : "bg-rose-400"}`} />
            <div className={`w-2.5 h-2.5 rounded-full ${isDark ? "bg-amber-500/80" : "bg-amber-400"}`} />
            <div className={`w-2.5 h-2.5 rounded-full ${isDark ? "bg-emerald-500/80" : "bg-emerald-400"}`} />
          </div>
          <div className={`flex items-center gap-2 px-2.5 py-0.5 rounded-lg border ${
            isDark ? "bg-white/5 border-white/10" : "bg-white border-slate-200"
          }`}>
            <Terminal className={`h-2.5 w-2.5 ${isDark ? "text-indigo-400" : "text-indigo-600"}`} />
            <span className={`text-[10px] font-black uppercase tracking-widest ${isDark ? "text-slate-400" : "text-slate-500"}`}>
              {(() => {
                const l = (language || '').toLowerCase();
                if (!l || l === 'auto' || l === 'code') return 'CODE';
                if (l === 'js' || l === 'javascript') return 'JAVASCRIPT';
                if (l === 'py' || l === 'python') return 'PYTHON';
                if (l === 'cpp' || l === 'c++') return 'C++';
                if (l === 'cs' || l === 'csharp') return 'C#';
                if (l === 'html') return 'HTML';
                if (l === 'css') return 'CSS';
                if (l === 'ts' || l === 'typescript') return 'TYPESCRIPT';
                return l.toUpperCase();
              })()}
            </span>
          </div>
        </div>
        
        <button 
          onClick={handleCopy}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-xl text-[10px] font-black transition-all active:scale-95 ${
            copied 
            ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30" 
            : isDark 
              ? "bg-white/5 text-slate-300 hover:bg-white/10 border border-white/10 hover:text-white"
              : "bg-white text-slate-600 hover:bg-slate-50 border border-slate-200"
          }`}
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          {copied ? "COPIED!" : "COPY"}
        </button>
      </div>
      
      <div className={isDark ? "bg-[#1e1e1e]" : "bg-white"}>
        <SyntaxHighlighter
          language={language || 'javascript'}
          style={isDark ? vscDarkPlus : ghcolors}
          showLineNumbers={true}
          lineNumberStyle={{
            minWidth: '2em',
            paddingRight: '0.5rem',
            marginRight: '0.5rem',
            textAlign: 'right',
            color: isDark ? '#6e7681' : '#94a3b8',
            fontSize: '0.75rem',
            borderRight: isDark ? '1px solid rgba(255,255,255,0.05)' : '1px solid rgba(0,0,0,0.05)'
          }}
          customStyle={{
            margin: 0,
            padding: '0 0 0.25rem 0', // Zero top padding to pull line 1 up
            fontSize: '0.825rem',
            lineHeight: '1.4',
            background: 'transparent',
            border: 'none',
            boxShadow: 'none',
          }}
          codeTagProps={{
            style: {
              fontFamily: '"JetBrains Mono", "Fira Code", monospace',
              WebkitFontSmoothing: 'antialiased',
              background: 'transparent',
              border: 'none',
              padding: 0,
            }
          }}
        >
          {value.trim()}
        </SyntaxHighlighter>
      </div>
    </div>
  );
};

export default MathText;
