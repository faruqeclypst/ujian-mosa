import JSZip from "jszip";
import * as XLSX from "xlsx-js-style";
import { formatCheatExcelLabel, formatRemainingExcel, formatUsedExcel } from "./attemptMetrics";
import {
  calculateAttemptTotals,
  computeQuestionScore,
  extractOverrides,
  getBlankOverrides,
  isEssayQuestion,
  parseOverrideScore,
} from "./gradingCore";

// 🛡️ Fuzzy Match Helper for Short Answers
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

const checkAns = (q: any, studentAns: any, overrides?: Record<string, any>): number => {
  return computeQuestionScore(q, studentAns, overrides);
};

// Real-time Live Score Calculator (Weighted: objective + essay)
const getLiveScore = (sisAnswers: Record<string, any>, monitorQuestions: any[], attOverrides: Record<string, any> = {}) => {
  if (!sisAnswers || monitorQuestions.length === 0) return 0;
  const overrides = Object.keys(attOverrides).length > 0 ? attOverrides : ((sisAnswers as any)?.__overrides__ || {});
  const studentOrder = (sisAnswers as any)?.__order__ || (sisAnswers as any)?.__meta?.questionOrder;
  const targetQuestions = Array.isArray(studentOrder) && studentOrder.length > 0
    ? monitorQuestions.filter((q: any) => studentOrder.includes(q.id))
    : monitorQuestions;
  return calculateAttemptTotals(targetQuestions, sisAnswers, overrides).finalScore;
};

// Helper: format answer for display in Excel
const formatAnswer = (q: any, studentAns: any) => {
  if (studentAns === undefined || studentAns === null) return "-";
  const type = q.type || "pilihan_ganda";

  if (type === "benar_salah" || type === "true_false") {
    const sts = q.statements || q.choices?.statements;
    if (Array.isArray(sts) && sts.length > 0 && typeof studentAns === "object" && studentAns !== null) {
      return sts.map((st: any, idx: number) => {
        const val = studentAns?.[st.id] !== undefined
          ? studentAns[st.id]
          : (studentAns?.[String(idx + 1)] !== undefined
              ? studentAns[String(idx + 1)]
              : studentAns?.[String(idx)]);
        return `${idx + 1}:${val ? String(val).toUpperCase().charAt(0) : '-'}`;
      }).join(" ");
    }
    return String(studentAns).toUpperCase();
  }
  if (type === "pilihan_ganda") {
    return String(studentAns).toUpperCase();
  }
  if (type === "pilihan_ganda_kompleks") {
    return Array.isArray(studentAns) ? studentAns.map((k: any) => String(k).toUpperCase()).join(",") : String(studentAns).toUpperCase();
  }
  if (type === "uraian") {
    const text = String(studentAns).replace(/<[^>]*>/g, '').trim();
    return text.length > 100 ? text.substring(0, 100) + "..." : text;
  }
  if (type === "urutkan" || type === "drag_drop") {
    return Array.isArray(studentAns) ? studentAns.join(" → ") : String(studentAns);
  }
  if (type === "menjodohkan") {
    if (typeof studentAns === "object" && !Array.isArray(studentAns)) {
      return Object.entries(studentAns).map(([k, v]) => `${k}=${v}`).join(", ");
    }
    return String(studentAns);
  }
  if (type === "klasifikasi" || type === "matriks") {
    const stmts = q.statements || q.choices?.statements || [];
    const cats = q.categories || q.columns || q.choices?.categories || q.choices?.columns || [];
    const catMap: Record<string, string> = {};
    if (Array.isArray(cats)) cats.forEach((c: any) => { catMap[String(c.id)] = String(c.text || c.id); });
    if (Array.isArray(stmts) && stmts.length > 0 && typeof studentAns === "object" && studentAns !== null && !Array.isArray(studentAns)) {
      return stmts.map((st: any, idx: number) => {
        const sid = String(st.id ?? idx);
        const val = studentAns[sid] !== undefined ? String(studentAns[sid]) : "-";
        return `${idx + 1}:${catMap[val] || val}`;
      }).join(", ");
    }
    return String(studentAns);
  }
  if (type === "isian_rumpang" || type === "cloze") {
    const blanks = q.blanks || q.choices?.blanks || [];
    if (Array.isArray(blanks) && blanks.length > 0 && typeof studentAns === "object" && studentAns !== null && !Array.isArray(studentAns)) {
      return blanks.map((bl: any, idx: number) => {
        const bid = String(bl.id ?? idx);
        const val = studentAns[bid] !== undefined ? String(studentAns[bid]).trim() : "-";
        return `${idx + 1}:${val || "-"}`;
      }).join(", ");
    }
    return String(studentAns);
  }
  if (type === "hotspot") {
    if (Array.isArray(studentAns)) {
      return `${studentAns.length} titik`;
    }
    if (studentAns !== null && typeof studentAns === "object" && !Array.isArray(studentAns)) {
      const hx = Number(studentAns.x), hy = Number(studentAns.y);
      if (!isNaN(hx) && !isNaN(hy)) return `(${Math.round(hx)}%, ${Math.round(hy)}%)`;
    }
    return String(studentAns);
  }
  return String(studentAns);
};

// Type label for header
const typeLabel = (type: string) => {
  switch (type) {
    case "pilihan_ganda": return "PG";
    case "pilihan_ganda_kompleks": return "PGK";
    case "benar_salah": return "BS";
    case "menjodohkan": return "JDH";
    case "urutkan": return "URU";
    case "drag_drop": return "DD";
    case "isian_singkat": return "IS";
    case "uraian": return "UR";
    case "klasifikasi": return "KLAS";
    case "hotspot": return "HS";
    case "isian_rumpang": return "IR";
    case "matriks": return "MTX";
    default: return "PG";
  }
};

interface ExportRoomsToZipParams {
  rooms: any[];
  students: any[];
  examClasses: any[];
  pb: any;
  terminology: any;
  filename?: string;
}

export async function exportActiveRoomsToZip({
  rooms,
  students,
  examClasses,
  pb,
  terminology,
  filename
}: ExportRoomsToZipParams) {
  if (!pb || rooms.length === 0) return;

  const zip = new JSZip();

  // STYLES definition
  const STYLES = {
    header: {
      fill: { fgColor: { rgb: "4F46E5" } }, // Indigo 600
      font: { color: { rgb: "FFFFFF" }, bold: true, sz: 11 },
      alignment: { horizontal: "center", vertical: "center" },
      border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
    },
    cell: {
      alignment: { vertical: "center" },
      border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
    },
    cellCenter: {
      alignment: { horizontal: "center", vertical: "center" },
      border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
    },
    correct: {
      fill: { patternType: "solid", fgColor: { rgb: "DCFCE7" } },
      font: { color: { rgb: "16A34A" }, bold: true },
      alignment: { horizontal: "center", vertical: "center" },
      border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
    },
    wrong: {
      fill: { patternType: "solid", fgColor: { rgb: "FEE2E2" } },
      font: { color: { rgb: "DC2626" }, bold: true },
      alignment: { horizontal: "center", vertical: "center" },
      border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
    },
    unassignedDarkGray: {
      fill: { patternType: "solid", fgColor: { rgb: "64748B" } }, // Abu-abu pekat untuk soal di luar kuota siswa
      font: { color: { rgb: "E2E8F0" } }, // Teks tanda - abu terang
      alignment: { horizontal: "center", vertical: "center" },
      border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
    },
    unansweredWhite: {
      fill: { patternType: "solid", fgColor: { rgb: "FFFFFF" } }, // Putih untuk soal dapat siswa tapi tidak dijawab
      font: { color: { rgb: "94A3B8" } },
      alignment: { horizontal: "center", vertical: "center" },
      border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
    },
    neutral: {
      fill: { patternType: "solid", fgColor: { rgb: "FFFFFF" } },
      font: { color: { rgb: "64748B" } },
      alignment: { horizontal: "center", vertical: "center" },
      border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
    },
    finalGreen: {
      fill: { patternType: "solid", fgColor: { rgb: "D1FAE5" } },
      font: { color: { rgb: "065F46" }, bold: true },
      alignment: { horizontal: "center", vertical: "center" },
      border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
    },
    finalYellow: {
      fill: { patternType: "solid", fgColor: { rgb: "FEF9C3" } },
      font: { color: { rgb: "854D0E" }, bold: true },
      alignment: { horizontal: "center", vertical: "center" },
      border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
    },
    finalRed: {
      fill: { patternType: "solid", fgColor: { rgb: "FEE2E2" } },
      font: { color: { rgb: "991B1B" }, bold: true },
      alignment: { horizontal: "center", vertical: "center" },
      border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
    }
  };

  const getFinalScoreStyle = (score: number) => {
    if (score >= 75) return STYLES.finalGreen;
    if (score >= 50) return STYLES.finalYellow;
    return STYLES.finalRed;
  };

  // Group exams to fetch questions in batches (faster than fetching one-by-one sequentially)
  const examIds = Array.from(new Set(rooms.map(r => r.examId).filter(Boolean)));
  const questionsByExam: Record<string, any[]> = {};

  for (const examId of examIds) {
    try {
      const qList = await pb.collection('questions').getFullList({
        filter: `examId = "${examId}"`,
        sort: 'order,created'
      });

      const mappedQuestions = qList.map((q: any) => {
        const rawType = q.field || q.type || "pilihan_ganda";
        const typeMapReverse: Record<string, string> = {
          multiple_choice: "pilihan_ganda",
          complex_multiple_choice: "pilihan_ganda_kompleks",
          complex_choice: "pilihan_ganda_kompleks",
          matching: "menjodohkan",
          true_false: "benar_salah",
          short_answer: "isian_singkat",
          essay: "uraian",
          ordering: "urutkan",
          sequence: "urutkan",
          drag_drop: "drag_drop",
          pilihan_ganda: "pilihan_ganda",
          pilihan_ganda_kompleks: "pilihan_ganda_kompleks",
          isian_singkat: "isian_singkat",
          uraian: "uraian",
          menjodohkan: "menjodohkan",
          urutkan: "urutkan",
          benar_salah: "benar_salah",
          klasifikasi: "klasifikasi",
          hotspot: "hotspot",
          isian_rumpang: "isian_rumpang",
          cloze: "isian_rumpang",
          matriks: "matriks"
        };
        const mappedType = typeMapReverse[rawType] || rawType;
        let options = q.options || {};
        if (typeof options === "string") {
          try { options = JSON.parse(options); } catch (e) { options = {}; }
        }
        return {
          ...q,
          type: mappedType,
          choices: options,
          statements: (["benar_salah", "klasifikasi", "matriks"].includes(mappedType) && Array.isArray(options.statements)) ? options.statements : undefined,
          pairs: mappedType === "menjodohkan" ? options.pairs : undefined,
          items: (mappedType === "urutkan" || mappedType === "drag_drop") ? options.items : undefined,
          categories: mappedType === "klasifikasi" ? options.categories : undefined,
          columns: mappedType === "matriks" ? options.columns : undefined,
          blanks: mappedType === "isian_rumpang" ? options.blanks : undefined,
          areas: mappedType === "hotspot" ? options.areas : undefined,
          imageUrl: mappedType === "hotspot" ? options.imageUrl : undefined,
          mode: mappedType === "hotspot" ? options.mode : undefined,
          answerKey: q.correctAnswer || q.answerKey
        };
      });

      questionsByExam[examId] = Array.from(new Map(mappedQuestions.map((q: any) => [q.id, q])).values())
        .sort((a: any, b: any) => {
          const aIsEssay = a.type === "uraian";
          const bIsEssay = b.type === "uraian";
          if (aIsEssay && !bIsEssay) return 1;
          if (!aIsEssay && bIsEssay) return -1;
          return 0;
        });
    } catch (err) {
      console.error(`Gagal mengambil soal untuk exam ${examId}:`, err);
      questionsByExam[examId] = [];
    }
  }

  // Fetch attempts per room
  for (const room of rooms) {
    try {
      let attempts: any[] = [];
      try {
        attempts = await pb.collection('attempts').getFullList({
          filter: `examRoomId = "${room.id}"`
        });
      } catch (err) {
        console.error(`Gagal mengambil pengerjaan untuk ruangan ${room.room_name || room.id}:`, err);
      }

    const monitorQuestions = questionsByExam[room.examId] || [];

    const workbook = XLSX.utils.book_new();

    const COL_WIDTHS = [
      { wch: 4 }, { wch: 15 }, { wch: 30 }, { wch: 12 }, { wch: 22 },
      { wch: 11 }, { wch: 8 }, { wch: 13 }, { wch: 16 }, // Durasi, Submit, Sisa Waktu, Pelanggaran
      { wch: 14 }, { wch: 8 }, { wch: 8 }, // Objektif: Jumlah Benar, 100%, 60%
      { wch: 14 }, { wch: 8 }, // Subjektif: Jumlah Benar, 40%
      { wch: 8 } // Nilai
    ];
    monitorQuestions.forEach((q: any) => {
      const type = q.type || "pilihan_ganda";
      const isEssay = type === "uraian";
      COL_WIDTHS.push({ wch: isEssay ? 30 : 10 });
    });

    const filteredStudents = students
      .map(s => ({
        ...s,
        className: examClasses.find(c => c.id === s.classId)?.name || "Tanpa Kelas"
      }))
      .filter(s => {
        if (room.allClasses) return true;
        const allowedIds = Array.isArray(room.classId) ? room.classId : String(room.classId || "").split(",");
        return allowedIds.includes(s.classId);
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const classesArray = Array.from(new Set(filteredStudents.map(s => s.className))).sort();

    const buildSheet = (groupStudents: any[], sheetName: string) => {
      const headerRow1 = [
        "No", terminology.id, "Nama", terminology.class, "Login", "Durasi", "Submit", "Sisa Waktu", "Pelanggaran",
        "Objektif", "", "", "Subjektif", "", "Nilai"
      ];
      const headerRow2 = [
        "", "", "", "", "", "", "", "", "",
        "Jumlah Benar", "100%", "60%", "Jumlah Benar", "40%", ""
      ];

      monitorQuestions.forEach((q: any, i: number) => {
        const type = q.type || "pilihan_ganda";
        headerRow1.push(`Q${i + 1} (${typeLabel(type)})`);
        headerRow2.push("");
      });

      const rows: any[][] = [
        headerRow1.map(h => ({ v: h, s: STYLES.header })),
        headerRow2.map(h => ({ v: h, s: STYLES.header }))
      ];

      const merges: any[] = [
        { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
        { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
        { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } },
        { s: { r: 0, c: 3 }, e: { r: 1, c: 3 } },
        { s: { r: 0, c: 4 }, e: { r: 1, c: 4 } },
        { s: { r: 0, c: 5 }, e: { r: 1, c: 5 } },
        { s: { r: 0, c: 6 }, e: { r: 1, c: 6 } },
        { s: { r: 0, c: 7 }, e: { r: 1, c: 7 } },
        { s: { r: 0, c: 8 }, e: { r: 1, c: 8 } },
        { s: { r: 0, c: 9 }, e: { r: 0, c: 11 } },
        { s: { r: 0, c: 12 }, e: { r: 0, c: 13 } },
        { s: { r: 0, c: 14 }, e: { r: 1, c: 14 } }
      ];

      monitorQuestions.forEach((_: any, i: number) => {
        merges.push({ s: { r: 0, c: 15 + i }, e: { r: 1, c: 15 + i } });
      });

      groupStudents.forEach((std: any, idx: number) => {
        const atts = attempts.filter(a => a.studentId === std.id || a.student_id === std.id);
        const att = atts.sort((ax, bx) => new Date(bx.created).getTime() - new Date(ax.created).getTime())[0];
        const answers = att?.answers || {};
        const overrides = extractOverrides(att);

        const studentOrder = (answers as any)?.__order__ || (answers as any)?.__meta?.questionOrder;
        const targetQuestions = Array.isArray(studentOrder) && studentOrder.length > 0
          ? monitorQuestions.filter((q: any) => studentOrder.includes(q.id))
          : (room?.max_questions && room.max_questions > 0
              ? monitorQuestions.slice(0, room.max_questions)
              : monitorQuestions);

        const totals = calculateAttemptTotals(targetQuestions, answers, overrides);
        let { objCorrect, objTotal, essCorrect, essTotal, objScore, essScore, essGraded, finalScore } = totals;

        if (objTotal === 0 && essTotal === 0) {
          const maxQ = room?.max_questions && room.max_questions > 0
            ? room.max_questions
            : monitorQuestions.filter((q: any) => !isEssayQuestion(q)).length;
          objTotal = maxQ;
        }

        const loginTime = att?.startedAt || att?.startTime || att?.created;
        const durationStr = formatUsedExcel(att, room);
        const remainingStr = formatRemainingExcel(att, room);
        const cheatVal = formatCheatExcelLabel(att);
        const hasCheat = (att?.cheatCount || 0) > 0;

        const finalVal = Math.round(finalScore) || 0;
        const ri = idx + 3;

        const row = [
          { v: idx + 1, s: STYLES.cellCenter },
          { v: std.nisn, s: STYLES.cellCenter },
          { v: std.name, s: STYLES.cell },
          { v: std.className, s: STYLES.cellCenter },
          { v: loginTime ? new Date(loginTime).toLocaleString("id-ID", { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : "-", s: STYLES.cellCenter },
          { v: durationStr, s: STYLES.cellCenter },
          { v: att?.submitTime ? new Date(att.submitTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : (att?.submittedAt ? new Date(att.submittedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : (att?.status === "finished" ? "Selesai" : (att ? "Proses" : "-"))), s: STYLES.cellCenter },
          { v: remainingStr, s: STYLES.cellCenter },
          { v: cheatVal, s: hasCheat ? STYLES.wrong : STYLES.cellCenter },
          { t: "s", v: `${Number(objCorrect.toFixed(1))}/${objTotal}`, z: "@", s: STYLES.cellCenter },
          { t: "n", v: Number(objScore), s: getFinalScoreStyle(objScore) },
          { t: "n", v: Math.round(objScore * 0.6), f: `ROUND(K${ri}*0.6,0)`, s: STYLES.cellCenter },
          essTotal > 0 ? (
            essGraded < essTotal ?
              { t: "s", v: `${essGraded}/${essTotal} dinilai`, s: STYLES.cellCenter } :
              { t: "s", v: `${essCorrect}/${essTotal}`, z: "@", s: STYLES.cellCenter }
          ) : { t: "s", v: "-", s: STYLES.cellCenter },
          { t: "n", v: essTotal > 0 ? Math.round(essScore * 0.4) : 0, s: STYLES.cellCenter },
          { t: "n", v: finalVal, f: essTotal > 0 ? `ROUND(L${ri}+N${ri},0)` : `K${ri}`, s: getFinalScoreStyle(finalVal) }
        ];

        monitorQuestions.forEach((q: any) => {
          const isQuestionAssigned = targetQuestions.some((tq: any) => tq.id === q.id);
          const ans = answers[q.id];
          const hasBlankOvr = Object.keys(getBlankOverrides(overrides, q.id)).length > 0;
          const isOverridden = parseOverrideScore(overrides[q.id]) !== null || hasBlankOvr;
          const ansScore = checkAns(q, ans, overrides);
          const display = isOverridden ? `${formatAnswer(q, ans)} ✓` : formatAnswer(q, ans);

          let cellStyle = STYLES.unansweredWhite;
          let cellValue = "-";

          if (!isQuestionAssigned) {
            // Soal acak yang TIDAK didapat siswa → warna abu pekat
            cellStyle = STYLES.unassignedDarkGray;
            cellValue = "-";
          } else if (!ans && !isOverridden) {
            // Soal yang didapat siswa tapi TIDAK dijawab → warna putih
            cellStyle = STYLES.unansweredWhite;
            cellValue = "-";
          } else {
            // Soal yang didapat dan dijawab siswa
            cellValue = display;
            if (q.type === "uraian" && !isOverridden) {
              cellStyle = STYLES.neutral;
            } else {
              cellStyle = ansScore >= 1 ? STYLES.correct : ansScore > 0 ? STYLES.finalYellow : STYLES.wrong;
            }
          }

          row.push({
            v: cellValue,
            s: cellStyle
          });
        });

        rows.push(row);
      });

      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws["!cols"] = COL_WIDTHS;
      ws["!merges"] = merges;
      const safeSheetName = getSafeSheetName(workbook, sheetName);
      XLSX.utils.book_append_sheet(workbook, ws, safeSheetName);
    };

    if (classesArray.length > 1) {
      buildSheet(filteredStudents, "SEMUA KELAS");
    }

    classesArray.forEach((cls: string) => {
      buildSheet(filteredStudents.filter(s => s.className === cls), cls);
    });

    // Sheet: Siswa Belum Ujian
    const absentStudents = filteredStudents.filter(s => {
      const att = attempts.filter(a => a.studentId === s.id || a.student_id === s.id)[0];
      return !att;
    }).sort((a, b) => a.className.localeCompare(b.className) || a.name.localeCompare(b.name));

    if (absentStudents.length > 0) {
      const absentHeader = ["No", terminology.id, "Nama", terminology.class].map(h => ({
        v: h,
        s: {
          fill: { fgColor: { rgb: "DC2626" } },
          font: { color: { rgb: "FFFFFF" }, bold: true, sz: 11 },
          alignment: { horizontal: "center", vertical: "center" },
          border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
        }
      }));
      const absentRows: any[][] = [absentHeader];
      absentStudents.forEach((s: any, idx: number) => {
        absentRows.push([
          { v: idx + 1, s: STYLES.cellCenter },
          { v: s.nisn, s: STYLES.cellCenter },
          { v: s.name, s: STYLES.cell },
          { v: s.className, s: STYLES.cellCenter },
        ]);
      });
      const wsAbsent = XLSX.utils.aoa_to_sheet(absentRows);
      wsAbsent["!cols"] = [{ wch: 4 }, { wch: 15 }, { wch: 30 }, { wch: 12 }];
      const safeAbsentSheetName = getSafeSheetName(workbook, "Belum Ujian");
      XLSX.utils.book_append_sheet(workbook, wsAbsent, safeAbsentSheetName);
    }

    // Write Excel workbook to binary buffer
    const excelBuffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    const cleanFileNamePart = (name: string) => {
      return name
        .replace(/\//g, "_") // Ubah N/A menjadi N_A
        .replace(/[^a-zA-Z0-9\s\(\)\-\_]/g, "") // Hanya izinkan karakter aman
        .trim();
    };
    const cleanTeacherName = cleanFileNamePart(room.teacherName || "Guru");
    const cleanRoomName = cleanFileNamePart(room.room_name || `Ruang_${room.id}`);
    zip.file(`${cleanTeacherName} - (${cleanRoomName}).xlsx`, excelBuffer);
    } catch (roomErr) {
      console.error(`Gagal mengekspor file Excel untuk ruangan ${room?.room_name || room?.id}:`, roomErr);
    }
  }

  // Generate ZIP and trigger download
  const content = await zip.generateAsync({ type: "blob" });
  const url = window.URL.createObjectURL(content);
  const link = document.createElement("a");
  link.href = url;
  const defaultFilename = `Rekap_Semua_Ruang_Aktif_${new Date().toISOString().split('T')[0]}.zip`;
  link.setAttribute("download", filename || defaultFilename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
