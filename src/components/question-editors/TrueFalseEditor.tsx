import React, { useEffect, useMemo, useState } from "react";
import ReactQuill from "react-quill";
import { Check, X, Trash, Plus, GripVertical, Image } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { MathText } from "../ui/MathText";
import { autoDetectLatex, type QuestionStatement } from "./types";

export interface TrueFalseEditorProps {
  statements: QuestionStatement[];
  statementFiles?: Record<string, File | null>;
  onChangeStatements: (statements: QuestionStatement[]) => void;
  onPickStatementImage?: (statementId: string) => void;
  onRemoveStatementImage?: (statementId: string) => void;
  showPreview?: boolean;
  quillModules?: any;
  quillFormats?: any;
  selectedQuestionId?: string;
}

export const TrueFalseEditor: React.FC<TrueFalseEditorProps> = ({
  statements = [],
  statementFiles = {},
  onChangeStatements,
  onPickStatementImage,
  onRemoveStatementImage,
  showPreview = false,
  quillModules,
  quillFormats,
  selectedQuestionId,
}) => {
  const [canDrag, setCanDrag] = useState(false);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  // Maintain stable ObjectURLs for pending File uploads so previews do not leak memory across renders
  const objectUrls = useMemo(() => {
    const map: Record<string, string> = {};
    Object.entries(statementFiles).forEach(([sid, file]) => {
      if (file) map[sid] = URL.createObjectURL(file);
    });
    return map;
  }, [statementFiles]);

  useEffect(() => {
    return () => {
      Object.values(objectUrls).forEach((u) => URL.revokeObjectURL(u));
    };
  }, [objectUrls]);

  const handleTextChange = (index: number, text: string) => {
    const updated = [...statements];
    updated[index] = { ...updated[index], text };
    onChangeStatements(updated);
  };

  const handleAnswerChange = (index: number, answer: "benar" | "salah") => {
    const updated = [...statements];
    updated[index] = { ...updated[index], answer };
    onChangeStatements(updated);
  };

  const handleRemove = (index: number) => {
    if (statements.length <= 1) return;
    const removed = statements[index];
    const updated = statements.filter((_, i) => i !== index);
    onChangeStatements(updated);
    if (removed?.id && onRemoveStatementImage) {
      onRemoveStatementImage(removed.id);
    }
  };

  const handleAdd = () => {
    const existingIds = new Set(statements.map((s) => String(s.id)));
    const maxId = statements.reduce((max: number, s) => {
      const n = parseInt(String(s.id), 10);
      return !isNaN(n) && n < 100000 && n > max ? n : max;
    }, statements.length);
    let candidate = maxId + 1;
    while (existingIds.has(String(candidate))) candidate++;
    onChangeStatements([...statements, { id: String(candidate), text: "", answer: "benar" }]);
  };

  const useRichEditor = Boolean(quillModules && quillFormats);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
          Daftar Pernyataan & Kunci Jawaban
        </span>
        <span className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-full border border-emerald-200 dark:border-emerald-800">
          Tabel Matriks ANBK (Mendukung Gambar & Rumus)
        </span>
      </div>

      <div className="space-y-3">
        {statements.map((st, index) => {
          const sid = String(st.id || index + 1);
          const file = statementFiles[sid];
          const hasImage = !!file || !!st.imageUrl;
          const previewImageUrl = file ? objectUrls[sid] : st.imageUrl;

          return (
            <div
              key={`${sid}-${index}`}
              draggable={canDrag}
              onDragStart={() => setDraggedIndex(index)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (draggedIndex === null || draggedIndex === index) return;
                const reordered = [...statements];
                const [moved] = reordered.splice(draggedIndex, 1);
                reordered.splice(index, 0, moved);
                onChangeStatements(reordered);
                setDraggedIndex(null);
              }}
              onDragEnd={() => {
                setDraggedIndex(null);
                setCanDrag(false);
              }}
              className="p-3 sm:p-3.5 rounded-xl bg-white dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-xs transition-all"
            >
              <div className="flex flex-col sm:flex-row items-stretch sm:items-start gap-2.5 sm:gap-3">
                {/* Drag handle, badge nomor, dan editor pernyataan */}
                <div className="flex items-start gap-2 flex-1 min-w-0">
                  <div className="flex items-center gap-1 shrink-0 pt-1.5">
                    <div
                      onMouseEnter={() => setCanDrag(true)}
                      onMouseLeave={() => setCanDrag(false)}
                      className="cursor-grab active:cursor-grabbing p-1 -ml-1 text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 transition-colors"
                      title="Tahan dan geser untuk ubah urutan pernyataan"
                    >
                      <GripVertical className="h-4 w-4" />
                    </div>
                    <span className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs sm:text-sm font-bold flex items-center justify-center border border-slate-200 dark:border-slate-700">
                      {index + 1}
                    </span>
                  </div>

                  {useRichEditor ? (
                    <div
                      data-statement-id={sid}
                      className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 flex-1 min-w-0 overflow-hidden shadow-xs focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/10"
                    >
                      <ReactQuill
                        key={selectedQuestionId ? `edit-${selectedQuestionId}-stmt-${sid}` : `create-stmt-${sid}`}
                        theme="snow"
                        value={st.text}
                        onChange={(content, _delta, source) => {
                          if (source !== "user") return;
                          handleTextChange(index, content);
                        }}
                        placeholder={`Tuliskan pernyataan ke-${index + 1} ...`}
                        modules={quillModules}
                        formats={quillFormats}
                        className="[&_.ql-editor]:min-h-[76px] sm:[&_.ql-editor]:min-h-[84px] [&_.ql-editor]:py-3 [&_.ql-editor]:px-3.5 [&_.ql-editor]:text-sm sm:[&_.ql-editor]:text-[15px] [&_.ql-editor]:leading-relaxed [&_.ql-editor]:text-left [&_.ql-editor_p]:!text-left [&_.ql-container]:border-none [&_.ql-toolbar]:border-none [&_.ql-toolbar]:border-b [&_.ql-toolbar]:px-3 [&_.ql-toolbar]:py-1.5 [&_.ql-toolbar]:bg-slate-50/70 dark:[&_.ql-toolbar]:bg-slate-800/60 [&_.ql-toolbar]:overflow-x-auto"
                      />

                      {showPreview && st.text && (
                        <div className="p-3 bg-slate-50 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800">
                          <MathText
                            content={autoDetectLatex(st.text)}
                            disableJustify={true}
                            className="text-xs sm:text-sm font-serif ql-editor !p-0 cbt-choice-text text-left text-slate-700 dark:text-slate-300"
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <Input
                      placeholder={`Tuliskan pernyataan ke-${index + 1}...`}
                      value={st.text}
                      onChange={(e) => handleTextChange(index, e.target.value)}
                      className="h-10 text-xs flex-1 min-w-0 bg-slate-50/50 dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                    />
                  )}
                </div>

                {/* Kolom Kanan: Kunci Benar/Salah + Gambar + Hapus */}
                <div className="flex sm:flex-col items-center sm:items-stretch justify-between sm:justify-start gap-2 shrink-0 sm:w-36 pl-10 sm:pl-0 pt-0.5">
                  <div className="grid grid-cols-2 gap-1.5 flex-1 sm:flex-initial">
                    <button
                      type="button"
                      onClick={() => handleAnswerChange(index, "benar")}
                      aria-label={`Set pernyataan ${index + 1} Benar`}
                      className={`h-9 px-2 rounded-lg text-xs font-bold transition-all border shadow-xs active:scale-95 flex items-center justify-center gap-1 cursor-pointer ${
                        st.answer === "benar"
                          ? "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 dark:bg-emerald-600 dark:hover:bg-emerald-500 dark:border-emerald-500 shadow-emerald-500/20"
                          : "bg-white hover:bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 dark:border-slate-700 hover:border-emerald-400 dark:hover:border-emerald-500"
                      }`}
                    >
                      <Check
                        className={`w-3.5 h-3.5 stroke-[2.5] shrink-0 ${
                          st.answer === "benar" ? "text-white" : "text-slate-400 dark:text-slate-500"
                        }`}
                      />
                      <span>Benar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleAnswerChange(index, "salah")}
                      aria-label={`Set pernyataan ${index + 1} Salah`}
                      className={`h-9 px-2 rounded-lg text-xs font-bold transition-all border shadow-xs active:scale-95 flex items-center justify-center gap-1 cursor-pointer ${
                        st.answer === "salah"
                          ? "bg-rose-600 hover:bg-rose-700 text-white border-rose-600 dark:bg-rose-600 dark:hover:bg-rose-500 dark:border-rose-500 shadow-rose-500/20"
                          : "bg-white hover:bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 dark:border-slate-700 hover:border-rose-400 dark:hover:border-rose-500"
                      }`}
                    >
                      <X
                        className={`w-3.5 h-3.5 stroke-[2.5] shrink-0 ${
                          st.answer === "salah" ? "text-white" : "text-slate-400 dark:text-slate-500"
                        }`}
                      />
                      <span>Salah</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {onPickStatementImage && (
                      <button
                        type="button"
                        onClick={() => onPickStatementImage(sid)}
                        className={`h-9 flex-1 px-2.5 text-xs font-semibold rounded-lg transition-all border flex items-center justify-center gap-1.5 select-none active:scale-95 shadow-xs cursor-pointer ${
                          hasImage
                            ? "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60 dark:hover:bg-blue-900/40"
                            : "bg-white hover:bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 dark:border-slate-700"
                        }`}
                        title="Tambah atau ubah gambar pernyataan"
                      >
                        <Image className="w-3.5 h-3.5 shrink-0" />
                        <span>{hasImage ? "Ganti" : "Gambar"}</span>
                      </button>
                    )}

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => handleRemove(index)}
                      className="h-9 w-9 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg shrink-0 cursor-pointer"
                      disabled={statements.length <= 1}
                      aria-label={`Hapus pernyataan ${index + 1}`}
                      title="Hapus Pernyataan"
                    >
                      <Trash className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>

              {/* Thumbnail gambar jika terlampir */}
              {hasImage && previewImageUrl && (
                <div className="mt-2.5 pl-11 sm:pl-12 flex items-center gap-2.5">
                  <div className="relative group">
                    <img
                      src={previewImageUrl}
                      alt={`Pratinjau Pernyataan ${index + 1}`}
                      className="h-14 w-auto max-w-[140px] object-cover rounded-lg border border-slate-200 dark:border-slate-700 shadow-xs"
                    />
                    {onRemoveStatementImage && (
                      <button
                        type="button"
                        onClick={() => onRemoveStatementImage(sid)}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center shadow-xs transition-colors cursor-pointer"
                        aria-label={`Hapus gambar pernyataan ${index + 1}`}
                        title="Hapus gambar pernyataan"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Gambar pernyataan {index + 1}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleAdd}
        className="w-full text-xs h-9 border-dashed rounded-xl font-semibold text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/20 cursor-pointer"
      >
        <Plus className="h-3.5 w-3.5 mr-1.5" /> Tambah Baris Pernyataan
      </Button>
    </div>
  );
};

export default TrueFalseEditor;
