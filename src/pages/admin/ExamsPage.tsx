import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Plus,
  BookOpen,
  Trash,
  Edit,
  Archive,
  RotateCw,
  Copy,
  Download,
  Loader2,
  X,
  ChevronDown,
  Eye,
  MoreHorizontal,
  Check,
  Search,
  FileText,
  Users,
  User,
  CheckSquare,
  GitBranch,
  Layers,
  Share2,
  Lightbulb,
  Calendar,
} from "lucide-react";
import {
  AcademicPeriodBadges,
  AcademicPeriodFilterFields,
  AcademicPeriodFormFields,
  ActivePeriodFilterChips,
  DuplicateExamModal,
} from "../../components/common/AcademicPeriodControls";
import {
  type AcademicYearFilterValue,
  type SemesterFilterValue,
  type SemesterType,
  getStructuredGroupOptions,
  matchesPeriodAndGroupFilter,
  normalizeAcademicYear,
  normalizeSemester,
  resolveAcademicPeriod,
} from "../../lib/academicPeriod";
import JSZip from "jszip";
import { Button } from "../../components/ui/button";
import { NeonButton } from "../../components/ui/NeonButton";
import { NeonModal } from "../../components/ui/NeonModal";
import { NeonSwitch } from "../../components/ui/NeonSwitch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../../components/ui/dialog";
import { Progress } from "../../components/ui/progress";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { Input } from "../../components/ui/input";
import { getR2WorkerUrl, getR2PublicBaseUrl } from "../../lib/storage";
import { useAuth } from "../../context/AuthContext";
import { useTenant } from "../../context/TenantContext";
import { useNavigate, Link } from "react-router-dom";
import { useExamData } from "../../context/ExamDataContext";
import { ConfirmationDialog } from "../../components/dialogs/ConfirmationDialog";
import { useAsyncAction } from "../../hooks/useAsyncAction";
import { BatchProgressDialog, type BatchProgressState } from "../../components/dialogs/BatchProgressDialog";
import { NeonProgressModal } from "../../components/ui/NeonProgressModal";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import { NeonTable, type NeonTableColumn } from "../../components/ui/NeonTable";
import {
  NeonFilterPopover,
  NeonFilterField,
  NeonFilterSelect,
} from "../../components/ui/NeonFilterPopover";
import {
  NeonInspector,
  InspectorSection,
  InspectorHeader,
  InspectorField,
  InspectorGrid,
  InspectorActions,
  InspectorButton,
  InspectorCard,
  InspectorEmpty,
} from "../../components/ui/NeonInspector";
import { NeonTabs } from "../../components/ui/NeonTabs";
import { NeonStatGrid, NeonStatCard } from "../../components/ui/NeonStats";
import { NeonBadge } from "../../components/ui/NeonBadge";
import { Skeleton } from "../../components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../components/ui/table";
import { useToast } from "../../components/ui/toast";
import { Avatar, AvatarFallback } from "../../components/ui/avatar";
import { Badge } from "../../components/ui/badge";
import { cn } from "../../lib/utils";
import { bulkDeleteOrFallback } from "../../lib/bulkApi";
import { latexToOmml } from "../../lib/latexToWordMath";

export interface ExamData {
  id: string;
  title: string;
  subjectId: string;
  teacherId: string;
  createdAt: string; // PocketBase uses ISO strings
  examType?: string;
  status?: "archive" | null;
  group_name?: string;
  academic_year?: string;
  semester?: string;
  is_mgmp_shared?: boolean;
}

export const getExamTypeColorClass = (type: string) => {
  switch (type) {
    case "Latihan":
    case "Latihan Biasa":
      return "bg-neutral-100 border-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-300";
    case "Ulangan":
    case "Ulangan Harian":
      return "bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-400";
    case "PTS":
    case "Ujian Tengah Semester (PTS)":
      return "bg-amber-500/10 border-amber-500/20 text-amber-700 dark:text-amber-400";
    case "PAS":
    case "Ujian Akhir Semester (PAS / PAT)":
      return "bg-rose-500/10 border-rose-500/20 text-rose-700 dark:text-rose-400";
    case "US":
    case "Ujian Sekolah (US)":
      return "bg-indigo-500/10 border-indigo-500/20 text-indigo-700 dark:text-indigo-400";
    case "Tryout":
      return "bg-purple-500/10 border-purple-500/20 text-purple-700 dark:text-purple-400";
    case "Tugas Terstruktur":
      return "bg-sky-500/10 border-sky-500/20 text-sky-700 dark:text-sky-400";
    case "Ujian Praktik":
      return "bg-teal-500/10 border-teal-500/20 text-teal-700 dark:text-teal-400";
    default:
      return "bg-neutral-100 border-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-300";
  }
};

const forceSmallImage = (imgTag: string, physW: number, physH: number): string => {
  let cleaned = imgTag
    .replace(/\bwidth\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\bheight\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  cleaned = cleaned.replace(/(style=["'])([^"']*)(["'])/gi, (_, prefix, styleContent, suffix) => {
    const cleanedStyle = styleContent
      .replace(/\bwidth\s*:\s*[^;]+;?/gi, '')
      .replace(/\bheight\s*:\s*[^;]+;?/gi, '');
    return prefix + cleanedStyle + suffix;
  });

  if (physW > 0 && physH > 0) {
    const maxDisplayW = 290;
    let displayW = physW;
    let displayH = physH;
    if (physW > maxDisplayW) {
      displayH = Math.round((physH * maxDisplayW) / physW);
      displayW = maxDisplayW;
    }
    cleaned = cleaned.replace(/\/?>$/, ` width="${displayW}" height="${displayH}"$&`);
  } else {
    cleaned = cleaned.replace(/\/?>$/, ' width="290"$&');
  }
  return cleaned;
};

const processLatex = (htmlInput: string) => {
  if (!htmlInput) return htmlInput;
  let result = htmlInput;
  const fixFormula = (f: string) => f.trim().replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\u2026/g, '\\ldots').replace(/\.\.\./g, '\\ldots');

  result = result.replace(/(\$\$|\\\[)([\s\S]*?)(\$\$|\\\])/g, (_, _s, formula) => {
    const clean = fixFormula(formula);
    const omml = latexToOmml(clean);
    if (omml) return `<br/>${omml}<br/>`;
    const url = `https://latex.codecogs.com/png.latex?\\dpi{110}\\bg_white ${encodeURIComponent(clean)}`;
    return `<br/><img src="${url}" class="latex-formula" /><br/>`;
  });
  result = result.replace(/(?<!\$)(\$)([^\$\n]+?)(\$)(?!\$)/g, (_, _s, formula) => {
    const clean = fixFormula(formula);
    if (!/[\\^_{}]/.test(clean)) return formula;
    const omml = latexToOmml(clean);
    if (omml) return ` ${omml} `;
    const url = `https://latex.codecogs.com/png.latex?\\dpi{110}\\bg_white ${encodeURIComponent(clean)}`;
    return `&nbsp;<img src="${url}" class="latex-formula" style="vertical-align: -2px; margin: 0 1pt;" />&nbsp;`;
  });
  result = result.replace(/(\\\()([\s\S]*?)(\\\))/g, (_, _s, formula) => {
    const clean = fixFormula(formula);
    const omml = latexToOmml(clean);
    if (omml) return ` ${omml} `;
    const url = `https://latex.codecogs.com/png.latex?\\dpi{110}\\bg_white ${encodeURIComponent(clean)}`;
    return `&nbsp;<img src="${url}" class="latex-formula" style="vertical-align: -2px; margin: 0 1pt;" />&nbsp;`;
  });
  return result;
};

const processHtmlInlineImages = (
  htmlText: string,
  getAbsoluteUrlFn: (url: string) => string,
  imageMapping?: Map<string, { mappedUrl: string, base64: string, width: number, height: number }>
): string => {
  if (!htmlText) return "";
  let result = htmlText;
  const imgRegex = /<img[^>]+src="([^"]+)"[^>]*>/g;
  let match;
  const matches: { full: string; src: string }[] = [];
  while ((match = imgRegex.exec(htmlText)) !== null) {
    matches.push({ full: match[0], src: match[1] });
  }
  for (const m of matches) {
    let replacedUrl = "";
    let width = 0;
    let height = 0;
    const absSrc = getAbsoluteUrlFn(m.src);
    const info = imageMapping ? (imageMapping.get(m.src) || (absSrc ? imageMapping.get(absSrc) : undefined)) : undefined;

    if (info) {
      replacedUrl = info.mappedUrl;
      width = info.width;
      height = info.height;
      let replacedImg = m.full.replace(m.src, replacedUrl);

      const isLatex = m.src.includes("latex.codecogs.com");
      if (!isLatex) {
        replacedImg = forceSmallImage(replacedImg, width, height);
      } else if (width > 480) {
        const scaledH = Math.round((height * 480) / width);
        replacedImg = replacedImg.replace(/\/?>$/, ` width="480" height="${scaledH}"$&`);
      }

      result = result.replace(m.full, replacedImg);
    } else {
      replacedUrl = absSrc || m.src;
      let replacedImg = m.full.replace(m.src, replacedUrl);
      const isLatex = m.src.includes("latex.codecogs.com");
      if (!isLatex) {
        replacedImg = forceSmallImage(replacedImg, width, height);
      }
      result = result.replace(m.full, replacedImg);
    }
  }
  return result;
};

const convertToPngBase64 = async (
  url: string,
  pbToken?: string,
  pb?: any
): Promise<{ base64: string, width: number, height: number }> => {
  if (!url) return { base64: "", width: 0, height: 0 };

  const processDataUriWithCanvas = (dataUri: string): Promise<{ base64: string, width: number, height: number }> => {
    return new Promise((resolve) => {
      const img = new window.Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx?.drawImage(img, 0, 0, w, h);
          const outDataUrl = canvas.toDataURL("image/png");
          const base64Data = outDataUrl.split(",")[1] || "";
          resolve({ base64: base64Data, width: w, height: h });
        } catch (canvasErr) {
          console.warn("Canvas export failed for image:", canvasErr);
          const rawBase64 = dataUri.split(",")[1] || "";
          resolve({ base64: rawBase64, width: img.naturalWidth || 290, height: img.naturalHeight || 200 });
        }
      };
      img.onerror = () => {
        resolve({ base64: "", width: 0, height: 0 });
      };
      img.src = dataUri;
    });
  };

  // 1. Data URI directly
  if (url.startsWith("data:")) {
    return processDataUriWithCanvas(url);
  }

  // 2. Direct fetch with optional PocketBase authorization header
  let blob: Blob | null = null;
  const isPbFile = url.includes("/api/files/");

  try {
    const resp = await fetch(url, (isPbFile && pbToken) ? { headers: { "Authorization": pbToken } } : undefined);
    if (resp.ok) {
      blob = await resp.blob();
    }
  } catch (err) {
    // Expected when browser CORS blocks cross-origin requests
    blob = null;
  }

  // 2b. Cloudflare Worker fallback (with open CORS headers)
  const workerUrl = getR2WorkerUrl();
  const publicBaseUrl = getR2PublicBaseUrl();

  if (!blob && workerUrl) {
    try {
      let workerFetchUrl = "";
      if (publicBaseUrl && url.startsWith(publicBaseUrl)) {
        const key = url.replace(publicBaseUrl, "").replace(/^\/+/, "");
        workerFetchUrl = `${workerUrl}/${encodeURI(key)}`;
      } else if (!isPbFile) {
        workerFetchUrl = `${workerUrl}/proxy?url=${encodeURIComponent(url)}`;
      }
      if (workerFetchUrl) {
        const wResp = await fetch(workerFetchUrl);
        if (wResp.ok) {
          blob = await wResp.blob();
        }
      }
    } catch {
      // Proceed to PocketBase fallback
    }
  }

  // 3. Fallback to PocketBase image proxy if direct and worker fetch failed
  if (!blob && pb) {
    try {
      const pbBase = (pb.baseUrl || window.location.origin).replace(/\/$/, "");
      const proxyUrl = `${pbBase}/api/image-proxy?url=${encodeURIComponent(url)}`;
      const proxyResp = await fetch(proxyUrl);
      if (proxyResp.ok) {
        const json = await proxyResp.json();
        if (json.base64) {
          const mime = json.contentType || "image/png";
          const dataUri = `data:${mime};base64,${json.base64}`;
          return processDataUriWithCanvas(dataUri);
        }
      }
    } catch (proxyErr) {
      console.warn("PocketBase image proxy fallback failed for:", url, proxyErr);
    }
  }

  if (!blob) {
    return { base64: "", width: 0, height: 0 };
  }

  // 4. Codecogs LaTeX: already standard small PNG, avoid re-rendering through canvas
  const isLatex = url.toLowerCase().includes("latex.codecogs.com");
  if (isLatex) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrl = (reader.result as string) || "";
        const base64Data = dataUrl.split(",")[1] || "";
        const img = new window.Image();
        img.onload = () => resolve({ base64: base64Data, width: img.width, height: img.height });
        img.onerror = () => resolve({ base64: base64Data, width: 0, height: 0 });
        img.src = dataUrl;
      };
      reader.readAsDataURL(blob);
    });
  }

  // 5. All other images (WebP, JPG, PNG): load via FileReader and canvas to convert to PNG
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = reader.result as string;
      if (!dataUrl) {
        resolve({ base64: "", width: 0, height: 0 });
        return;
      }
      processDataUriWithCanvas(dataUrl).then(resolve);
    };
    reader.onerror = () => resolve({ base64: "", width: 0, height: 0 });
    reader.readAsDataURL(blob);
  });
};

interface ExamsCacheData {
  exams: any[];
  questionCounts: Record<string, number>;
  activeExamIds: string[];
}
let examsCache: ExamsCacheData | null = null;

const ExamsPage = () => {
  const navigate = useNavigate();
  const { pb, terminology, school } = useTenant();
  const { user, role, teacherId } = useAuth();
  const { addToast } = useToast();
  const { subjects, teachers, teacherFullAccess, activeAcademicYear, activeSemester, managedAcademicYears, managedExamGroups, loading: dataLoading } = useExamData();
  const [exams, setExams] = useState<any[]>(() => examsCache?.exams || []);
  const [loading, setLoading] = useState(() => !examsCache);
  const isLoading = loading || (dataLoading && !examsCache);
  const [activeTab, setActiveTab] = useState<"aktif" | "arsip">("aktif");

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<"create" | "edit">("create");
  const [selectedExam, setSelectedExam] = useState<ExamData | null>(null);
  const [activeExamIds, setActiveExamIds] = useState<string[]>(() => examsCache?.activeExamIds || []);
  const [formValues, setFormValues] = useState({
    title: "",
    subjectId: "",
    teacherId: "",
    examType: "Latihan",
    academic_year: "",
    semester: "" as SemesterType | "",
    group_name: "",
    is_mgmp_shared: false,
  });

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [examToDelete, setExamToDelete] = useState<ExamData | null>(null);
  const [questionCounts, setQuestionCounts] = useState<Record<string, number>>(() => examsCache?.questionCounts || {});

  // Filter & Search states (default: guru hanya tampilkan milik sendiri)
  const [searchQuery, setSearchQuery] = useState("");
  const [ownerFilter, setOwnerFilter] = useState<"all" | "mine" | "mgmp">(() => (role === "admin" ? "all" : "mine"));

  // Pastikan role guru selalu default ke "mine" (milik sendiri) saat sesi termuat
  useEffect(() => {
    if (role && role !== "admin") {
      setOwnerFilter((prev) => (prev === "all" ? "mine" : prev));
    }
  }, [role]);
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [groupFilter, setGroupFilter] = useState("all");
  const [yearFilter, setYearFilter] = useState<AcademicYearFilterValue>("all");
  const [semesterFilter, setSemesterFilter] = useState<SemesterFilterValue>("all");
  const [batchGroupDialogOpen, setBatchGroupDialogOpen] = useState(false);
  const [batchAcademicYear, setBatchAcademicYear] = useState("");
  const [batchSemester, setBatchSemester] = useState<SemesterType | "">("");
  const [batchGroupInput, setBatchGroupInput] = useState("");
  const [batchKeepExistingGroup, setBatchKeepExistingGroup] = useState(false);
  const [duplicateModalExam, setDuplicateModalExam] = useState<ExamData | null>(null);
  const [inspectedExamId, setInspectedExamId] = useState<string | null>(null);

  // Batch Export State
  const [batchExportProgress, setBatchExportProgress] = useState<{
    isOpen: boolean;
    current: number;
    total: number;
    message: string;
  }>({
    isOpen: false,
    current: 0,
    total: 0,
    message: "",
  });

  // Batch Selection State
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null);
  const [batchProgress, setBatchProgress] = useState<BatchProgressState>({
    isOpen: false,
    current: 0,
    total: 0,
    message: "",
    title: ""
  });

  useEffect(() => {
    setSelectedIds([]);
    setLastSelectedIndex(null);
    setSearchQuery("");
    setSubjectFilter("all");
    setTypeFilter("all");
    setGroupFilter("all");
    setYearFilter("all");
    setSemesterFilter("all");
  }, [activeTab]);

  const fetchQuestionCounts = useCallback(async () => {
    if (!pb) return;
    try {
      const counts = await pb.send("/api/exam-question-counts", {}).catch(() => null);
      if (counts && typeof counts === 'object') {
        setQuestionCounts(counts);
        return;
      }

      const questions = await pb.collection('questions').getFullList({
        fields: 'examId',
        requestKey: 'question_counts_fetch'
      });

      const countsFallback: Record<string, number> = {};
      questions.forEach((q: any) => {
        const eId = q.examId || q.examid;
        if (eId) {
          countsFallback[eId] = (countsFallback[eId] || 0) + 1;
        }
      });
      setQuestionCounts(countsFallback);
    } catch (e) {
      console.warn("Gagal load data jumlah soal:", e);
    }
  }, [pb]);

  useEffect(() => {
    fetchQuestionCounts();
    if (!pb) return;
    const unsub = pb.collection('questions').subscribe("*", fetchQuestionCounts);
    return () => {
      unsub.then(u => u()).catch(() => { });
    };
  }, [pb, fetchQuestionCounts]);

  const currentTeacher = useMemo(() => {
    if (!teachers || teachers.length === 0) return null;
    return teachers.find(
      (t: any) =>
        (teacherId && t.id === teacherId) ||
        (user?.id && t.id === user.id) ||
        ((user as any)?.teacherId && t.id === (user as any).teacherId) ||
        (user?.email && t.email && t.email.toLowerCase() === user.email.toLowerCase()) ||
        (user?.name && t.name && t.name.toLowerCase() === user.name.toLowerCase()) ||
        ((user as any)?.username && t.username && t.username.toLowerCase() === (user as any).username.toLowerCase())
    );
  }, [teachers, teacherId, user]);

  // Mata Pelajaran yang di-setting oleh Admin untuk Guru ini
  const teacherAssignedSubjects = useMemo(() => {
    if (role === "admin") return subjects;

    if (!currentTeacher || !currentTeacher.subjects) {
      return [];
    }

    let rawList: string[] = [];
    if (Array.isArray(currentTeacher.subjects)) {
      rawList = currentTeacher.subjects;
    } else if (typeof currentTeacher.subjects === "string") {
      try {
        const parsed = JSON.parse(currentTeacher.subjects);
        if (Array.isArray(parsed)) rawList = parsed;
        else rawList = [currentTeacher.subjects];
      } catch {
        rawList = [currentTeacher.subjects];
      }
    }

    if (rawList.length === 0) return [];

    const normalizedAssigned = rawList.map((s: string) => String(s || "").trim().toLowerCase());
    return subjects.filter((sub: any) => {
      const subId = String(sub.id || "").toLowerCase();
      const subName = String(sub.name || "").trim().toLowerCase();
      return normalizedAssigned.includes(subId) || normalizedAssigned.includes(subName);
    });
  }, [role, subjects, currentTeacher]);

  // Apakah bank soal ini benar-benar dibuat oleh guru login saat ini
  const isRealOwner = useCallback((exam: any) => {
    if (!exam) return false;
    const examTeacherId = exam.teacherId || exam.teacherid;
    if (teacherId && examTeacherId === teacherId) return true;
    if (user?.id && examTeacherId === user.id) return true;
    return false;
  }, [teacherId, user?.id]);

  // Hak akses mengelola/mengedit (admin atau pemilik asli atau full access)
  const isOwner = useCallback((exam: any) => {
    if (role === "admin") return true;
    if (teacherFullAccess) return true;
    return isRealOwner(exam);
  }, [role, teacherFullAccess, isRealOwner]);

  const mySubjectIds = useMemo(() => {
    const set = new Set<string>();
    // 1. Dari mapel yang disetting admin untuk guru ini
    teacherAssignedSubjects.forEach((sub: any) => {
      if (sub.id) set.add(sub.id);
      if (sub.name) set.add(sub.name.toLowerCase());
    });
    // 2. Fallback: Dari bank soal yang dimiliki oleh guru ini sendiri jika admin belum mengisi di profil guru
    if (set.size === 0) {
      exams.forEach((e: any) => {
        if (isRealOwner(e) && e.subjectId) {
          set.add(e.subjectId);
          const sName = e.subjectName || subjects.find((s: any) => s.id === e.subjectId)?.name;
          if (sName) set.add(sName.toLowerCase());
        }
      });
    }
    return Array.from(set);
  }, [teacherAssignedSubjects, exams, isRealOwner, subjects]);

  // Daftar mapel untuk form modal Tambah/Edit (role guru hanya melihat mapel miliknya)
  const availableSubjectsForForm = useMemo(() => {
    if (role === "admin") return subjects;
    const list = [...teacherAssignedSubjects];
    // Jika sedang mode edit dan bank soal memiliki mapel sebelumnya, sertakan agar tidak hilang
    if (formValues.subjectId && !list.some((s: any) => s.id === formValues.subjectId)) {
      const existingSub = subjects.find((s: any) => s.id === formValues.subjectId);
      if (existingSub) list.unshift(existingSub);
    }
    return list;
  }, [role, subjects, teacherAssignedSubjects, formValues.subjectId]);

  const isMgmpExam = useCallback((exam: any) => {
    if (!exam || !exam.subjectId) return false;
    if (isRealOwner(exam)) return false;
    if (role === "admin") return false;
    const subName = (exam.subjectName || subjects.find((s: any) => s.id === exam.subjectId)?.name || "").toLowerCase();
    return mySubjectIds.includes(exam.subjectId) || (Boolean(subName) && mySubjectIds.includes(subName));
  }, [isRealOwner, role, mySubjectIds, subjects]);

  const canEditExam = useCallback((exam: any) => {
    if (isOwner(exam)) return true;
    if (Boolean(exam.is_mgmp_shared) && isMgmpExam(exam)) {
      return true;
    }
    return false;
  }, [isOwner, isMgmpExam]);

  // Bank soal aktif/arsip — untuk role guru HANYA bank soal miliknya sendiri atau rekan MGMP se-mapel
  const tabExams = useMemo(() => {
    const base = exams.filter(e => activeTab === "arsip" ? e.status === "archive" : e.status !== "archive");
    if (role !== "admin") {
      return base.filter(e => isRealOwner(e) || isMgmpExam(e));
    }
    return base;
  }, [exams, activeTab, role, isRealOwner, isMgmpExam]);

  const structuredGroupOptions = useMemo(
    () => getStructuredGroupOptions(managedExamGroups),
    [managedExamGroups]
  );

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    tabExams.forEach(e => {
      const resolved = resolveAcademicPeriod(e, managedExamGroups);
      if (resolved.academicYear) set.add(resolved.academicYear);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [tabExams, managedExamGroups]);

  const myExamsCount = useMemo(() => {
    return tabExams.filter(e => isRealOwner(e)).length;
  }, [tabExams, isRealOwner]);

  const mgmpExamsCount = useMemo(() => {
    return tabExams.filter(e => isMgmpExam(e)).length;
  }, [tabExams, isMgmpExam]);

  const displayExams = useMemo(() => {
    return tabExams.filter(exam => {
      // Proteksi kuat: Guru TIDAK BISA melihat bank soal guru lain kecuali MGMP
      if (role !== "admin" && !isRealOwner(exam) && !isMgmpExam(exam)) {
        return false;
      }
      if (ownerFilter === "mine" && !isRealOwner(exam)) {
        return false;
      }
      if (ownerFilter === "mgmp" && !isMgmpExam(exam)) {
        return false;
      }
      if (subjectFilter !== "all" && exam.subjectId !== subjectFilter) {
        return false;
      }
      if (typeFilter !== "all") {
        const t = exam.examType || "Latihan";
        if (t !== typeFilter) return false;
      }
      if (!matchesPeriodAndGroupFilter(exam, yearFilter, semesterFilter, groupFilter, managedExamGroups)) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const subject = subjects.find((s: any) => s.id === exam.subjectId)?.name?.toLowerCase() || "";
        const teacher = teachers.find((t: any) => t.id === exam.teacherId)?.name?.toLowerCase() || "";
        const title = (exam.title || "").toLowerCase();
        const examType = (exam.examType || "").toLowerCase();
        const resolved = resolveAcademicPeriod(exam, managedExamGroups);
        const groupName = resolved.structuredGroup.toLowerCase();
        const yearStr = resolved.academicYear.toLowerCase();
        const semStr = resolved.semester.toLowerCase();
        if (
          !title.includes(q) &&
          !subject.includes(q) &&
          !teacher.includes(q) &&
          !examType.includes(q) &&
          !groupName.includes(q) &&
          !yearStr.includes(q) &&
          !semStr.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [tabExams, role, ownerFilter, isRealOwner, isMgmpExam, subjectFilter, typeFilter, yearFilter, semesterFilter, groupFilter, searchQuery, subjects, teachers, managedExamGroups]);

  const filteredExams = displayExams;

  const inspectedExam = useMemo(() => {
    if (inspectedExamId) {
      const found = displayExams.find(e => e.id === inspectedExamId);
      if (found) return found;
    }
    return displayExams[0] || null;
  }, [displayExams, inspectedExamId]);

  const selectableExams = useMemo(() => {
    return displayExams.filter(e => isOwner(e));
  }, [displayExams, isOwner]);

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(selectableExams.map(e => e.id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleSelectOne = (id: string, checked: boolean, index: number, event: any) => {
    let newSelectedIds = [...selectedIds];

    if (checked && event.nativeEvent.shiftKey && lastSelectedIndex !== null) {
      const start = Math.min(lastSelectedIndex, index);
      const end = Math.max(lastSelectedIndex, index);
      const idsInRange = displayExams.slice(start, end + 1).filter(e => isOwner(e)).map(e => e.id);
      newSelectedIds = Array.from(new Set([...newSelectedIds, ...idsInRange]));
    } else {
      if (checked) {
        if (!newSelectedIds.includes(id)) {
          newSelectedIds.push(id);
        }
      } else {
        newSelectedIds = newSelectedIds.filter((item) => item !== id);
      }
    }

    setSelectedIds(newSelectedIds);
    setLastSelectedIndex(index);
  };

  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    type: "info" | "warning" | "danger" | "success";
    confirmLabel: string;
    isLoading?: boolean;
    onConfirm: () => void | Promise<void>;
  }>({
    isOpen: false,
    title: "",
    description: "",
    type: "info",
    confirmLabel: "Konfirmasi",
    onConfirm: () => { }
  });

  const showAlert = (title: string, description: string, type: "success" | "danger" | "warning" | "info" = "info", onConfirm?: () => void) => {
    if (!onConfirm && (type === "success" || type === "info")) {
      addToast({ type, title, description });
      return;
    }
    setConfirmDialog({ isOpen: true, title, description, type, confirmLabel: "OK", onConfirm: onConfirm || (() => { }) });
  };

  const fetchExams = useCallback(async () => {
    if (!pb) return;

    try {
      const [loaded, counts] = await Promise.all([
        pb.collection('exams').getFullList({
          sort: '-created',
          expand: 'teacherId,subjectId'
        }),
        pb.send("/api/exam-question-counts", {}).catch(() => null)
      ]);

      if (counts && typeof counts === 'object') {
        setQuestionCounts(counts);
      }

      const mapped = loaded.map((exam) => {
        // Handle possible lowercase field names from PocketBase
        const sId = exam.subjectId || (exam as any).subjectid;
        const tId = exam.teacherId || (exam as any).teacherid;
        const type = exam.examType || (exam as any).examtype || "Latihan";
        const isMgmpShared = Boolean(exam.is_mgmp_shared ?? (exam as any).is_mgmp_shared);

        const subjectObj = exam.expand?.subjectId || subjects.find((s: any) => s.id === sId);
        const teacherObj = exam.expand?.teacherId || teachers.find((t: any) => t.id === tId);

        const { id, ...rest } = exam;
        return {
          id,
          ...rest,
          subjectId: sId,
          teacherId: tId,
          examType: type,
          is_mgmp_shared: isMgmpShared,
          subjectName: subjectObj ? subjectObj.name : "Mapel Tidak Ditemukan",
          teacherName: teacherObj ? teacherObj.name : `${terminology.teacher} Tidak Ditemukan`,
        };
      });

      // Filter role jika bukan admin
      if (role !== "admin" && teacherId) {
        mapped.sort((a, b) => {
          const isAOwner = (a as any).teacherId === teacherId ? 1 : 0;
          const isBOwner = (b as any).teacherId === teacherId ? 1 : 0;
          return isBOwner - isAOwner;
        });
      }

      setExams(mapped);
      setLoading(false);
      examsCache = {
        exams: mapped,
        questionCounts: counts && typeof counts === 'object' ? counts : (examsCache?.questionCounts || {}),
        activeExamIds: examsCache?.activeExamIds || [],
      };
    } catch (e) {
      console.error("Gagal load data ujian:", e);
      setLoading(false);
    }
  }, [pb, subjects, teachers, role, teacherId, terminology.teacher]);

  const handleBatchArchive = async () => {
    if (selectedIds.length === 0) return;
    if (!pb) return;

    let currentActiveExamIds = activeExamIds;
    try {
      const allRooms = await pb.collection('exam_rooms').getFullList({ requestKey: null });
      const activeRooms = allRooms.filter(r => r.status !== "archive" && r.isActive !== false && !r.isDisabled);
      currentActiveExamIds = activeRooms.map(r => r.examId).filter(Boolean);
      setActiveExamIds(currentActiveExamIds);
    } catch (err) {
      console.warn("Gagal refresh ruang ujian:", err);
    }

    const blockedExams = selectedIds.filter(id => currentActiveExamIds.includes(id));
    const validExams = selectedIds.filter(id => !currentActiveExamIds.includes(id));
    if (validExams.length === 0) {
      showAlert("Peringatan", "Semua Bank Soal yang dipilih sedang diujikan di Ruang Ujian aktif dan tidak dapat diarsipkan.", "warning");
      return;
    }
    const msg = blockedExams.length > 0
      ? `${validExams.length} bank soal akan diarsipkan (${blockedExams.length} bank soal dilewati karena sedang diujikan aktif). Lanjutkan?`
      : `Apakah Anda yakin ingin mengarsipkan ${validExams.length} bank soal terpilih?`;

    showAlert("Arsipkan Massal", msg, "warning", async () => {
      if (!pb) return;
      setBatchProgress({
        isOpen: true,
        total: validExams.length,
        current: 0,
        message: "Mengarsipkan bank soal...",
        title: "Arsipkan Bank Soal Massal"
      });
      try {
        let useFast = false;
        try {
          const res: any = await pb.send("/api/fast-exams/archive", {
            method: "POST",
            body: { examIds: validExams }
          });
          if (res && res.ok) {
            useFast = true;
          }
        } catch (fastErr) {
          console.warn("[FAST_EXAMS] Fallback to standard update:", fastErr);
        }

        if (!useFast) {
          for (let i = 0; i < validExams.length; i++) {
            await pb.collection('exams').update(validExams[i], { status: "archive" });
            setBatchProgress(prev => ({
              ...prev,
              current: i + 1,
              message: `Mengarsipkan (${i + 1}/${validExams.length})`
            }));
          }
        } else {
          setExams(prev => prev.map(e => validExams.includes(e.id) ? { ...e, status: "archive" } : e));
          if (examsCache) {
            examsCache.exams = examsCache.exams.map(e => validExams.includes(e.id) ? { ...e, status: "archive" } : e);
          }
          fetchExams();
        }

        showAlert("Berhasil", `${validExams.length} bank soal berhasil diarsipkan.`, "success");
        setSelectedIds([]);
      } catch (e: any) {
        showAlert("Gagal", e.message || "Gagal mengarsipkan bank soal secara massal.", "danger");
      } finally {
        setBatchProgress(prev => ({ ...prev, isOpen: false }));
      }
    });
  };

  const handleBatchRestore = () => {
    if (selectedIds.length === 0) return;
    showAlert("Pulihkan Massal", `Apakah Anda yakin ingin memulihkan ${selectedIds.length} bank soal terpilih?`, "info", async () => {
      if (!pb) return;
      setBatchProgress({
        isOpen: true,
        total: selectedIds.length,
        current: 0,
        message: "Memulihkan bank soal...",
        title: "Pulihkan Bank Soal Massal"
      });
      try {
        let useFast = false;
        try {
          const res: any = await pb.send("/api/fast-exams/restore", {
            method: "POST",
            body: { examIds: selectedIds }
          });
          if (res && res.ok) {
            useFast = true;
          }
        } catch (fastErr) {
          console.warn("[FAST_EXAMS] Fallback to standard update:", fastErr);
        }

        if (!useFast) {
          for (let i = 0; i < selectedIds.length; i++) {
            await pb.collection('exams').update(selectedIds[i], { status: null });
            setBatchProgress(prev => ({
              ...prev,
              current: i + 1,
              message: `Memulihkan (${i + 1}/${selectedIds.length})`
            }));
          }
        } else {
          setExams(prev => prev.map(e => selectedIds.includes(e.id) ? { ...e, status: "" } : e));
          if (examsCache) {
            examsCache.exams = examsCache.exams.map(e => selectedIds.includes(e.id) ? { ...e, status: "" } : e);
          }
          fetchExams();
        }

        showAlert("Berhasil", `${selectedIds.length} bank soal berhasil dipulihkan.`, "success");
        setSelectedIds([]);
      } catch (e: any) {
        showAlert("Gagal", e.message || "Gagal memulihkan bank soal secara massal.", "danger");
      } finally {
        setBatchProgress(prev => ({ ...prev, isOpen: false }));
      }
    });
  };

  const handleBatchDelete = async () => {
    if (selectedIds.length === 0) return;
    if (!pb) return;

    let currentActiveExamIds = activeExamIds;
    try {
      const allRooms = await pb.collection('exam_rooms').getFullList({ requestKey: null });
      const activeRooms = allRooms.filter(r => r.status !== "archive" && r.isActive !== false && !r.isDisabled);
      currentActiveExamIds = activeRooms.map(r => r.examId).filter(Boolean);
      setActiveExamIds(currentActiveExamIds);
    } catch (err) {
      console.warn("Gagal refresh ruang ujian:", err);
    }

    const blockedExams = selectedIds.filter(id => currentActiveExamIds.includes(id));
    const validExams = selectedIds.filter(id => !currentActiveExamIds.includes(id));
    if (validExams.length === 0) {
      showAlert("Peringatan", "Semua Bank Soal yang dipilih sedang digunakan di Ruang Ujian aktif dan tidak dapat dihapus.", "warning");
      return;
    }
    const msg = blockedExams.length > 0
      ? `Hapus PERMANEN ${validExams.length} bank soal beserta seluruh soal di dalamnya? (${blockedExams.length} dilewati karena sedang aktif). Tindakan ini TIDAK DAPAT dikembalikan!`
      : `Hapus PERMANEN ${validExams.length} bank soal beserta seluruh soal di dalamnya? Tindakan ini TIDAK DAPAT dikembalikan!`;

    showAlert("Hapus Massal", msg, "danger", async () => {
      if (!pb) return;
      setBatchProgress({
        isOpen: true,
        total: validExams.length,
        current: 0,
        message: "Menghapus bank soal...",
        title: "Hapus Bank Soal Massal"
      });
      try {
        let useFast = false;
        try {
          const res: any = await pb.send("/api/fast-exams/delete", {
            method: "POST",
            body: { examIds: validExams }
          });
          if (res && res.ok) {
            useFast = true;
          }
        } catch (fastErr) {
          console.warn("[FAST_EXAMS] Fallback to standard delete:", fastErr);
        }

        if (!useFast) {
          for (let i = 0; i < validExams.length; i++) {
            const examId = validExams[i];
            try {
              const questions = await pb.collection('questions').getFullList({
                filter: `examId = "${examId}"`
              });
              await bulkDeleteOrFallback(pb, 'questions', questions.map(q => q.id));
              await pb.collection('exams').delete(examId);
            } catch (err) {
              console.error(`Gagal menghapus exam ${examId}:`, err);
            }
            setBatchProgress(prev => ({
              ...prev,
              current: i + 1,
              message: `Menghapus (${i + 1}/${validExams.length})`
            }));
          }
        } else {
          setExams(prev => prev.filter(e => !validExams.includes(e.id)));
          if (examsCache) {
            examsCache.exams = examsCache.exams.filter(e => !validExams.includes(e.id));
          }
          fetchExams();
        }

        showAlert("Berhasil", `${validExams.length} bank soal berhasil dihapus permanen.`, "success");
        setSelectedIds([]);
      } catch (e: any) {
        showAlert("Gagal", e.message || "Gagal menghapus massal.", "danger");
      } finally {
        setBatchProgress(prev => ({ ...prev, isOpen: false }));
      }
    });
  };

  const handleArchiveExam = async (exam: any) => {
    if (!pb) return;

    let isCurrentlyActive = activeExamIds.includes(exam.id);
    try {
      const rooms = await pb.collection('exam_rooms').getFullList({
        filter: `examId = "${exam.id}"`,
        requestKey: null
      });
      isCurrentlyActive = rooms.some(r => r.status !== "archive" && r.isActive !== false && !r.isDisabled);
    } catch (err) {
      console.warn("Gagal cek ruang ujian aktif:", err);
    }

    if (isCurrentlyActive) {
      showAlert("Peringatan", "Batal mengarsipkan karena Bank Soal ini sedang diujikan di Ruang Ujian aktif.", "warning");
      return;
    }

    setConfirmDialog({
      isOpen: true,
      title: "Arsipkan Bank Soal",
      description: `Apakah Anda yakin ingin mengarsipkan bank soal "${exam.title}"?`,
      type: "warning",
      confirmLabel: "Arsipkan",
      onConfirm: async () => {
        if (!pb) return;
        try {
          let useFast = false;
          try {
            const res: any = await pb.send("/api/fast-exams/archive", {
              method: "POST",
              body: { examIds: [exam.id] }
            });
            if (res && res.ok) useFast = true;
          } catch (_) { }

          if (!useFast) {
            await pb.collection('exams').update(exam.id, { status: "archive" });
          } else {
            setExams(prev => prev.map(e => e.id === exam.id ? { ...e, status: "archive" } : e));
            if (examsCache) {
              examsCache.exams = examsCache.exams.map(e => e.id === exam.id ? { ...e, status: "archive" } : e);
            }
            fetchExams();
          }
        } catch (e) {
          showAlert("Gagal", "Gagal mengarsipkan bank soal.", "danger");
        }
      }
    });
  };

  const handleRestoreExam = (exam: any) => {
    setConfirmDialog({
      isOpen: true,
      title: "Pulihkan Bank Soal",
      description: `Apakah Anda yakin ingin memulihkan bank soal "${exam.title}"?`,
      type: "info",
      confirmLabel: "Pulihkan",
      onConfirm: async () => {
        if (!pb) return;
        try {
          let useFast = false;
          try {
            const res: any = await pb.send("/api/fast-exams/restore", {
              method: "POST",
              body: { examIds: [exam.id] }
            });
            if (res && res.ok) useFast = true;
          } catch (_) { }

          if (!useFast) {
            await pb.collection('exams').update(exam.id, { status: null });
          } else {
            setExams(prev => prev.map(e => e.id === exam.id ? { ...e, status: "" } : e));
            if (examsCache) {
              examsCache.exams = examsCache.exams.map(e => e.id === exam.id ? { ...e, status: "" } : e);
            }
            fetchExams();
          }
        } catch (e) {
          showAlert("Gagal", "Gagal memulihkan bank soal.", "danger");
        }
      }
    });
  };

  // Load active rooms to detect active exams
  useEffect(() => {
    const fetchActiveRooms = async () => {
      if (!pb) return;
      try {
        const rooms = await pb.collection('exam_rooms').getFullList({
          requestKey: null
        });
        const activeRooms = rooms.filter(r => r.status !== "archive" && r.isActive !== false && !r.isDisabled);
        const ids = activeRooms.map(r => r.examId).filter(Boolean);
        setActiveExamIds(ids);
        if (examsCache) examsCache.activeExamIds = ids;
      } catch (e) {
        console.error("Gagal load data ruang ujian:", e);
      }
    };

    fetchActiveRooms();
    if (!pb) return;
    const unsub = pb.collection('exam_rooms').subscribe("*", fetchActiveRooms);

    return () => {
      unsub.then(u => u()).catch(() => { });
    };
  }, [pb]);

  // Sync exams data
  useEffect(() => {
    fetchExams();
    if (!pb) return;
    const unsub = pb.collection('exams').subscribe("*", fetchExams);

    return () => {
      unsub.then(u => u()).catch(() => { });
    };
  }, [fetchExams, pb]);

  const handleCreateClick = () => {
    setDialogMode("create");
    setSelectedExam(null);
    const defaultSubjectId = (role !== "admin" && teacherAssignedSubjects.length > 0)
      ? teacherAssignedSubjects[0].id
      : "";
    setFormValues({
      title: "",
      subjectId: defaultSubjectId,
      teacherId: role === "admin" ? "" : (teacherId || user?.id || ""),
      examType: "Latihan",
      academic_year: activeAcademicYear,
      semester: activeSemester,
      group_name: "",
      is_mgmp_shared: false,
    });
    setIsDialogOpen(true);
  };

  const [executeDuplicateExam, isDuplicating] = useAsyncAction(async (
    exam: ExamData,
    target?: { title: string; academic_year: string; semester: SemesterType | ""; group_name: string }
  ) => {
    if (!pb) return;
    const mine = isOwner(exam);
    const targetTitle = target?.title || (mine ? `(Salinan) ${exam.title}` : `${exam.title} (Salinan Saya)`);
    const newTeacherId = (role !== "admin" && (teacherId || user?.id)) ? (teacherId || user?.id) : exam.teacherId;
    const fallbackResolved = resolveAcademicPeriod(exam, managedExamGroups);
    const newExam = await pb.collection('exams').create({
      title: targetTitle,
      subjectId: exam.subjectId,
      teacherId: newTeacherId,
      examType: exam.examType || "Latihan",
      academic_year: target?.academic_year ?? (fallbackResolved.academicYear || activeAcademicYear),
      semester: target?.semester ?? (fallbackResolved.semester || activeSemester),
      group_name: target?.group_name ?? fallbackResolved.structuredGroup,
      is_mgmp_shared: false,
    });

    const questions = await pb.collection('questions').getFullList({
      filter: `examId = "${exam.id}"`
    });

    const CHUNK_SIZE = 5;
    for (let i = 0; i < questions.length; i += CHUNK_SIZE) {
      const chunk = questions.slice(i, i + CHUNK_SIZE);
      await Promise.all(chunk.map((q) => {
        const { id, created, updated, collectionId, collectionName, ...rest } = q;
        return pb.collection('questions').create({
          ...rest,
          examId: newExam.id,
        });
      }));
    }

    addToast({
      type: "success",
      title: "Berhasil Menyalin Bank Soal",
      description: `Bank soal "${targetTitle}" berhasil disalin ke koleksi Anda (${questions.length} butir soal).`
    });
    setDuplicateModalExam(null);
    await fetchExams();
  }, {
    errorMessage: "Gagal menyalin bank soal."
  });

  const handleDuplicateExam = (exam: ExamData) => {
    const teacherAuthor = teachers.find((t: any) => t.id === exam.teacherId)?.name || "rekan guru";
    setDuplicateModalExam({ ...exam, teacherName: teacherAuthor } as any);
  };

  const handleEditClick = (exam: ExamData) => {
    const resolved = resolveAcademicPeriod(exam, managedExamGroups);
    setDialogMode("edit");
    setSelectedExam(exam);
    setFormValues({
      title: exam.title,
      subjectId: exam.subjectId,
      teacherId: exam.teacherId || "",
      examType: exam.examType || "Latihan",
      academic_year: resolved.academicYear,
      semester: resolved.semester,
      group_name: resolved.structuredGroup,
      is_mgmp_shared: Boolean(exam.is_mgmp_shared),
    });
    setIsDialogOpen(true);
  };

  const openBatchPeriodModal = () => {
    const selectedRows = exams.filter((e) => selectedIds.includes(e.id));
    const resolvedList = selectedRows.map((e) => resolveAcademicPeriod(e, managedExamGroups));
    const years = Array.from(new Set(resolvedList.map((r) => r.academicYear).filter(Boolean)));
    const sems = Array.from(new Set(resolvedList.map((r) => r.semester).filter(Boolean)));
    const groups = Array.from(new Set(resolvedList.map((r) => r.structuredGroup).filter(Boolean)));

    setBatchAcademicYear(years.length === 1 ? years[0] : activeAcademicYear);
    setBatchSemester(sems.length === 1 ? sems[0] : activeSemester);
    setBatchGroupInput(groups.length === 1 ? groups[0] : "");
    setBatchKeepExistingGroup(groups.length > 1);
    setBatchGroupDialogOpen(true);
  };

  const handleApplyBatchGroup = async (mode: "apply" | "clear") => {
    if (selectedIds.length === 0 || !pb) return;
    setBatchGroupDialogOpen(false);

    const cleanedYear = mode === "clear" ? "" : normalizeAcademicYear(batchAcademicYear);
    const cleanedSemester = mode === "clear" ? "" : normalizeSemester(batchSemester);
    const cleanedGroup = mode === "clear" ? "" : batchGroupInput.trim();
    const keepGroup = mode === "apply" && batchKeepExistingGroup;

    setBatchProgress({
      isOpen: true,
      total: selectedIds.length,
      current: 0,
      message: mode === "clear" ? "Mengosongkan periode dan group..." : "Memperbarui periode dan group...",
      title: "Atur Periode & Group Bank Soal"
    });

    try {
      const updatedMap: Record<string, { academic_year: string; semester: string; group_name?: string }> = {};
      for (let i = 0; i < selectedIds.length; i++) {
        const id = selectedIds[i];
        const updatePayload: Record<string, any> = {
          academic_year: cleanedYear,
          semester: cleanedSemester,
        };
        if (!keepGroup) {
          updatePayload.group_name = cleanedGroup;
        }
        await pb.collection('exams').update(id, updatePayload);
        updatedMap[id] = {
          academic_year: cleanedYear,
          semester: cleanedSemester,
          ...(keepGroup ? {} : { group_name: cleanedGroup }),
        };
        setBatchProgress(prev => ({
          ...prev,
          current: i + 1,
          message: `Memperbarui bank soal (${i + 1}/${selectedIds.length})`
        }));
      }

      setExams(prev => prev.map(e => (updatedMap[e.id] ? { ...e, ...updatedMap[e.id] } : e)));
      showAlert(
        "Berhasil",
        mode === "clear"
          ? `${selectedIds.length} bank soal berhasil dikosongkan periode dan group-nya.`
          : `${selectedIds.length} bank soal berhasil diperbarui periode dan group-nya.`,
        "success"
      );
      setSelectedIds([]);
      setBatchGroupInput("");
    } catch (e: any) {
      showAlert("Gagal", e.message || "Gagal mengatur periode & group massal.", "danger");
    } finally {
      setBatchProgress(prev => ({ ...prev, isOpen: false }));
    }
  };

  const handleDeleteClick = async (exam: ExamData) => {
    if (!pb) return;

    let isCurrentlyActive = activeExamIds.includes(exam.id);
    try {
      const rooms = await pb.collection('exam_rooms').getFullList({
        filter: `examId = "${exam.id}"`,
        requestKey: null
      });
      isCurrentlyActive = rooms.some(r => r.status !== "archive" && r.isActive !== false && !r.isDisabled);
    } catch (err) {
      console.warn("Gagal cek ruang ujian aktif:", err);
    }

    if (isCurrentlyActive) {
      showAlert("Peringatan", "Batal menghapus karena Bank Soal ini sedang digunakan di Ruang Ujian aktif.", "warning");
      return;
    }
    setExamToDelete(exam);
    setDeleteDialogOpen(true);
  };

  const [handleSubmit, isSubmitting] = useAsyncAction(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pb) return;
    try {
      const payload: any = {
        ...formValues,
        academic_year: normalizeAcademicYear(formValues.academic_year),
        semester: normalizeSemester(formValues.semester),
        group_name: (formValues.group_name || "").trim(),
        is_mgmp_shared: Boolean(formValues.is_mgmp_shared),
      };
      if (role !== "admin" && !payload.teacherId) {
        payload.teacherId = teacherId || user?.id || "";
      }

      if (dialogMode === "edit" && selectedExam) {
        try {
          await pb.collection('exams').update(selectedExam.id, payload);
        } catch (err: any) {
          if (err?.message?.includes("is_mgmp_shared") || err?.data?.data?.is_mgmp_shared) {
            delete payload.is_mgmp_shared;
            await pb.collection('exams').update(selectedExam.id, payload);
          } else {
            throw err;
          }
        }
      } else {
        try {
          await pb.collection('exams').create(payload);
        } catch (err: any) {
          if (err?.message?.includes("is_mgmp_shared") || err?.data?.data?.is_mgmp_shared) {
            delete payload.is_mgmp_shared;
            await pb.collection('exams').create(payload);
          } else {
            throw err;
          }
        }
      }
      setIsDialogOpen(false);
      await fetchExams();
    } catch (error) {
      showAlert("Gagal", "Gagal menyimpan data ujian. Periksa log browser.", "danger");
    }
  });

  const [handleConfirmDelete, isDeleting] = useAsyncAction(async () => {
    if (!examToDelete || !pb) return;
    try {
      let useFast = false;
      try {
        const res: any = await pb.send("/api/fast-exams/delete", {
          method: "POST",
          body: { examIds: [examToDelete.id] }
        });
        if (res && res.ok) useFast = true;
      } catch (fastErr) {
        console.warn("[FAST_EXAMS] Fallback to standard delete:", fastErr);
      }

      if (!useFast) {
        const questions = await pb.collection('questions').getFullList({
          filter: `examId = "${examToDelete.id}"`
        });

        await bulkDeleteOrFallback(pb, 'questions', questions.map(q => q.id));

        await pb.collection('exams').delete(examToDelete.id);
      } else {
        setExams(prev => prev.filter(e => e.id !== examToDelete.id));
        if (examsCache) {
          examsCache.exams = examsCache.exams.filter(e => e.id !== examToDelete.id);
        }
        fetchExams();
      }
    } catch (error) {
      showAlert("Gagal", "Gagal menghapus bank soal.", "danger");
    } finally {
      setDeleteDialogOpen(false);
    }
  });

  const handleBatchExport = async (customExams?: ExamData[]) => {
    if (!pb) return;
    const targetExams = customExams || tabExams;
    if (targetExams.length === 0) {
      addToast({ type: "warning", title: "Kosong", description: "Tidak ada bank soal untuk diexport." });
      return;
    }

    setBatchExportProgress({ isOpen: true, current: 0, total: targetExams.length, message: "Menyiapkan export..." });

    const getAbsoluteUrl = (url: string, rawRecord?: any): string => {
      if (!url) return "";
      if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:")) {
        return url;
      }
      const cleanUrl = url.startsWith("/") ? url.substring(1) : url;
      if (cleanUrl.startsWith("api/files/")) {
        return `${window.location.origin}/${cleanUrl}`;
      }
      if (cleanUrl.startsWith("schools/")) {
        const r2Base = getR2PublicBaseUrl();
        if (r2Base) {
          const base = r2Base.replace(/\/$/, "");
          return `${base}/${cleanUrl}`;
        }
      }
      if (rawRecord && !url.includes("/")) {
        try {
          return pb.files.getUrl(rawRecord, url);
        } catch (e) {
          console.warn("Gagal getUrl dari pb:", e);
        }
      }
      return `${window.location.origin}/${cleanUrl}`;
    };

    const buildWordMhtml = async (examTitle: string, subjectName: string, teacherName: string, rawQuestions: any[]): Promise<string> => {
      const cleanForWord = (htmlText: string) => {
        if (!htmlText) return "";
        return htmlText
          .replace(/<p>/gi, "")
          .replace(/<\/p>/gi, "<br/>")
          .replace(/<div>/gi, "")
          .replace(/<\/div>/gi, "<br/>")
          .replace(/(<br\/>)+$/, "")
          .trim();
      };

      const stripTags = (html: string): string => {
        if (!html) return "";
        return html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
      };

      const urlsToConvert = new Set<string>();

      const addUrl = (url: string | undefined, rawRecord?: any) => {
        if (!url) return;
        urlsToConvert.add(url);
        const abs = getAbsoluteUrl(url, rawRecord);
        if (abs) {
          urlsToConvert.add(abs);
        }
      };

      const collectFromHtml = (htmlText: string | undefined, rawRecord?: any) => {
        if (!htmlText) return;
        const processed = processLatex(htmlText);
        const imgRegex = /<img[^>]+src="([^"]+)"[^>]*>/g;
        let match;
        while ((match = imgRegex.exec(processed)) !== null) {
          addUrl(match[1], rawRecord);
        }
      };

      for (const q of rawQuestions) {
        const qType = q.type || "pilihan_ganda";
        const opts = q.options || q.choices || {};

        collectFromHtml(q.groupText, q);
        collectFromHtml(q.text, q);
        addUrl(q.imageUrl, q);

        if (qType === "pilihan_ganda" || qType === "pilihan_ganda_kompleks" || qType === "benar_salah") {
          ['a', 'b', 'c', 'd', 'e'].forEach(letter => {
            const c = opts[letter];
            if (c) {
              const cText = typeof c === 'string' ? c : (c.text || "");
              const cImg = typeof c === 'object' ? c.imageUrl : undefined;
              collectFromHtml(cText, q);
              addUrl(cImg, q);
            }
          });
        } else if (qType === "menjodohkan" && opts.pairs) {
          opts.pairs.forEach((p: any) => {
            collectFromHtml(p.left, q);
            collectFromHtml(p.right, q);
          });
        } else if ((qType === "urutkan" || qType === "drag_drop") && opts.items) {
          opts.items.forEach((item: any) => {
            collectFromHtml(item.text, q);
            addUrl(item.imageUrl, q);
          });
        } else if ((qType === "klasifikasi" || qType === "matriks") && opts.statements) {
          opts.statements.forEach((s: any) => {
            collectFromHtml(s.text, q);
          });
        } else if (qType === "isian_rumpang" && opts.text) {
          collectFromHtml(opts.text, q);
        } else if (qType === "hotspot") {
          if (opts.imageUrl) addUrl(opts.imageUrl, q);
        }
      }

      const imageMapping = new Map<string, { mappedUrl: string, base64: string, width: number, height: number }>();
      const urlList = Array.from(urlsToConvert);
      const token = pb.authStore.token;

      for (let idx = 0; idx < urlList.length; idx++) {
        const originalUrl = urlList[idx];
        const result = await convertToPngBase64(originalUrl, token, pb);
        if (result.base64) {
          const mappedUrl = `https://local-asset/img_${idx}.png`;
          const mappedObj = { mappedUrl, base64: result.base64, width: result.width, height: result.height };
          imageMapping.set(originalUrl, mappedObj);

          const abs = getAbsoluteUrl(originalUrl);
          if (abs) {
            imageMapping.set(abs, mappedObj);
          }
        }
      }

      let html = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns:m='http://schemas.microsoft.com/office/2004/12/omml' xmlns='http://www.w3.org/TR/REC-html40'>
<head><meta charset='utf-8'>
<style>
  @page { size: A4; margin: 2cm; }
  body { font-family: 'Times New Roman', serif; color: #000; font-size: 11pt; }
  .kop { text-align: center; border-bottom: 2pt solid #000; margin-bottom: 15px; padding-bottom: 5px; }
  .hanging { margin-left: 0pt; padding-left: 0pt; text-indent: 0pt; margin-bottom: 3pt; text-align: left; }
  .choice { padding-left: 45pt; text-indent: -20pt; margin-bottom: 1pt; text-align: left; }
  img { display: block; margin: 5pt 0; border: none; }
  img.latex-formula { display: inline; margin: 0 1pt; vertical-align: -2px; }
  .wacana { border: 1pt solid #000; padding: 10pt; margin-bottom: 15pt; background: #f5f5f5; font-style: italic; }
  .spacer { margin: 0; padding: 0; line-height: 12pt; font-size: 12pt; height: 12pt; }
  p, div, span { margin: 0; padding: 0; line-height: 1.3; text-align: left; }
</style>
</head>
<body>
  <div class="kop">
    <p style="font-size: 14pt; font-weight: bold;">NASKAH SOAL UJIAN</p>
    <p style="font-size: 12pt;">${examTitle}</p>
    <p style="font-size: 10pt; font-weight: normal;">Mata Pelajaran: ${subjectName} | ${terminology.teacher}: ${teacherName}</p>
  </div>
  <table border="0" cellpadding="0" cellspacing="0" style="width:100%; font-size: 10pt; margin-bottom: 15pt; border: none; border-collapse: collapse;">
    <tr>
      <td width="15%" style="border:none; padding: 2px;">No. Peserta</td><td width="2%" style="border:none;">:</td><td width="33%" style="border:none; border-bottom: 0.5pt solid #000;"></td>
      <td width="15%" style="border:none; padding: 2px;">${terminology.class}</td><td width="2%" style="border:none;">:</td><td style="border:none;">..........................</td>
    </tr>
    <tr>
      <td style="border:none; padding: 2px;">Nama ${terminology.student}</td><td>:</td><td style="border:none; border-bottom: 0.5pt solid #000;"></td>
      <td style="padding: 2px;">Hari/Tgl</td><td>:</td><td>..........................</td>
    </tr>
  </table>
`;

      let currentGroupId = "";
      let keysRows = "";

      for (let i = 0; i < rawQuestions.length; i++) {
        const q = rawQuestions[i];
        const num = i + 1;
        const qType = q.type || "pilihan_ganda";
        const opts = q.options || q.choices || {};
        const correctAnswer: string = (q.correctAnswer || q.correct_answer || "").toLowerCase();

        const qGroupId = q.groupId || q.group_id || "";
        const qGroupText = q.groupText || q.group_text || "";
        if (qGroupId && qGroupId !== currentGroupId && qGroupText) {
          const cleanLiterasi = cleanForWord(processHtmlInlineImages(processLatex(qGroupText), getAbsoluteUrl, imageMapping));
          html += `<div class="wacana"><b>STIMULUS / LITERASI:</b><br/>${cleanLiterasi}</div>`;
          currentGroupId = qGroupId;
        }

        const processedQText = cleanForWord(processHtmlInlineImages(processLatex(q.text || ""), getAbsoluteUrl, imageMapping));
        html += `
        <table border="0" cellpadding="0" cellspacing="0" style="width: 100%; margin-bottom: 3pt; border: none; border-collapse: collapse;">
          <tr>
            <td valign="top" width="25" style="width: 25pt; border: none; padding: 0; font-family: 'Times New Roman', serif; font-size: 11pt; line-height: 1.3;"><b>${num}.</b></td>
            <td valign="top" style="border: none; padding: 0; font-family: 'Times New Roman', serif; font-size: 11pt; line-height: 1.3; text-align: left;"><span>${processedQText}</span></td>
          </tr>
        </table>`;

        if (q.imageUrl) {
          const absImg = getAbsoluteUrl(q.imageUrl, q);
          const info = imageMapping.get(q.imageUrl) || (absImg ? imageMapping.get(absImg) : undefined);
          if (info) {
            const displayW = Math.round(info.width > 290 ? 290 : info.width);
            const displayH = Math.round(info.width > 290 ? (info.height * 290) / info.width : info.height);
            html += `<div style="margin: 5pt 0 5pt 25pt;"><img src="${info.mappedUrl}" width="${displayW}" height="${displayH}" alt="Gambar Soal" /></div>`;
          }
        }

        if (qType === "pilihan_ganda" || qType === "pilihan_ganda_kompleks" || qType === "benar_salah") {
          const correctKeys = correctAnswer.split(/[,\s]+/).filter(Boolean);

          for (const letter of ['a', 'b', 'c', 'd', 'e']) {
            const c = opts[letter];
            if (c) {
              const cText = typeof c === 'string' ? c : (c.text || "");
              const cImg = typeof c === 'object' ? c.imageUrl : undefined;

              const processedCText = cleanForWord(processHtmlInlineImages(processLatex(cText), getAbsoluteUrl, imageMapping));
              let choiceHtml = `
              <table border="0" cellpadding="0" cellspacing="0" style="width: 100%; margin-left: 25pt; margin-bottom: 1pt; border: none; border-collapse: collapse;">
                <tr>
                  <td valign="top" width="20" style="width: 20pt; border: none; padding: 0; font-family: 'Times New Roman', serif; font-size: 11pt; line-height: 1.3;">${letter.toUpperCase()}.</td>
                  <td valign="top" style="border: none; padding: 0; font-family: 'Times New Roman', serif; font-size: 11pt; line-height: 1.3; text-align: left;">
                    <span>${processedCText}</span>`;
              if (cImg) {
                const absChoiceImg = getAbsoluteUrl(cImg, q);
                const info = imageMapping.get(cImg) || (absChoiceImg ? imageMapping.get(absChoiceImg) : undefined);
                if (info) {
                  const displayW = Math.round(info.width > 181 ? 181 : info.width);
                  const displayH = Math.round(info.width > 181 ? (info.height * 181) / info.width : info.height);
                  choiceHtml += `<br/><img src="${info.mappedUrl}" width="${displayW}" height="${displayH}" alt="Gambar Pilihan" />`;
                }
              }
              choiceHtml += `
                  </td>
                </tr>
              </table>`;
              html += choiceHtml;
            }
          }
          html += `<p class="spacer">&nbsp;</p>`;

          const ans = Object.entries(opts)
            .filter(([k, v]: any) => v.isCorrect === true || (typeof v === 'object' && v.isCorrect) || correctKeys.includes(k))
            .map(([k]) => k.toUpperCase())
            .sort()
            .join(", ");
          keysRows += `<tr><td align="center">${num}</td><td align="center"><b>${ans || stripTags(correctAnswer).toUpperCase() || "-"}</b></td></tr>`;
        } else if (qType === "menjodohkan" && opts.pairs) {
          html += `<div style="margin-left: 25pt; margin-bottom: 5pt;">`;
          html += `<table border="1" cellpadding="4" style="border-collapse: collapse; width: 80%;">`;
          html += `<tr style="background-color: #f3f4f6;"><th>Pernyataan 1</th><th>Pernyataan 2</th></tr>`;
          opts.pairs.forEach((p: any) => {
            html += `<tr><td>${cleanForWord(processHtmlInlineImages(processLatex(p.left || ""), getAbsoluteUrl, imageMapping))}</td><td>${cleanForWord(processHtmlInlineImages(processLatex(p.right || ""), getAbsoluteUrl, imageMapping))}</td></tr>`;
          });
          html += `</table></div>`;
          keysRows += `<tr><td align="center">${num}</td><td>Menjodohkan (Lihat Lembar Jawaban)</td></tr>`;
          html += `<p class="spacer">&nbsp;</p>`;
        } else if ((qType === "urutkan" || qType === "drag_drop") && opts.items) {
          html += `<div style="margin-left: 25pt; margin-bottom: 5pt;"><ol>`;
          opts.items.forEach((item: any) => {
            let itemHtml = `<li>${cleanForWord(processHtmlInlineImages(processLatex(item.text || ""), getAbsoluteUrl, imageMapping))}`;
            if (item.imageUrl) {
              const absItemImg = getAbsoluteUrl(item.imageUrl, q);
              const info = imageMapping.get(item.imageUrl) || (absItemImg ? imageMapping.get(absItemImg) : undefined);
              if (info) {
                const displayW = Math.round(info.width > 145 ? 145 : info.width);
                const displayH = Math.round(info.width > 145 ? (info.height * 145) / info.width : info.height);
                itemHtml += `<br/><img src="${info.mappedUrl}" width="${displayW}" height="${displayH}" alt="Gambar Item" />`;
              }
            }
            itemHtml += `</li>`;
            html += itemHtml;
          });
          html += `</ol></div>`;
          keysRows += `<tr><td align="center">${num}</td><td>${q.answerKey || correctAnswer || "-"}</td></tr>`;
          html += `<p class="spacer">&nbsp;</p>`;
        } else if (qType === "klasifikasi" && opts.categories && opts.statements) {
          html += `<div style="margin-left: 25pt; margin-bottom: 5pt;">`;
          html += `<p style="font-size:10pt;color:#555;">Kategori: ${opts.categories.map((c: any) => cleanForWord(c.text || "")).join(" | ")}</p>`;
          html += `<ol>`;
          opts.statements.forEach((s: any) => {
            const catText = (opts.categories.find((c: any) => String(c.id) === String(s.answer)) || {}).text || s.answer;
            html += `<li>${cleanForWord(processHtmlInlineImages(processLatex(s.text || ""), getAbsoluteUrl, imageMapping))} <span style="color:#555;">(....)</span></li>`;
            keysRows += ``; // kunci digabung di bawah
          });
          html += `</ol></div>`;
          const keyStr = opts.statements.map((s: any, i: number) => {
            const catText = (opts.categories.find((c: any) => String(c.id) === String(s.answer)) || {}).text || s.answer;
            return `${i + 1}. ${catText}`;
          }).join("; ");
          keysRows += `<tr><td align="center">${num}</td><td>Klasifikasi: ${cleanForWord(keyStr)}</td></tr>`;
          html += `<p class="spacer">&nbsp;</p>`;
        } else if (qType === "matriks" && opts.columns && opts.statements) {
          html += `<div style="margin-left: 25pt; margin-bottom: 5pt;">`;
          html += `<table border="1" cellpadding="4" style="border-collapse: collapse; width: 80%;">`;
          html += `<tr style="background-color: #f3f4f6;"><th>Pernyataan</th>${opts.columns.map((c: any) => `<th>${cleanForWord(c.text || "")}</th>`).join("")}</tr>`;
          opts.statements.forEach((s: any) => {
            html += `<tr><td>${cleanForWord(processHtmlInlineImages(processLatex(s.text || ""), getAbsoluteUrl, imageMapping))}</td>${opts.columns.map(() => `<td align="center">○</td>`).join("")}</tr>`;
          });
          html += `</table></div>`;
          const keyStr = opts.statements.map((s: any, i: number) => {
            const colText = (opts.columns.find((c: any) => String(c.id) === String(s.answer)) || {}).text || s.answer;
            return `${i + 1}. ${colText}`;
          }).join("; ");
          keysRows += `<tr><td align="center">${num}</td><td>Matriks: ${cleanForWord(keyStr)}</td></tr>`;
          html += `<p class="spacer">&nbsp;</p>`;
        } else if (qType === "isian_rumpang" && opts.text) {
          const textWithBlanks = String(opts.text).replace(/\[\[(\d+)\]\]/g, " (....) ");
          html += `<div style="margin-left: 25pt; margin-bottom: 5pt;"><p>${cleanForWord(processHtmlInlineImages(processLatex(textWithBlanks), getAbsoluteUrl, imageMapping))}</p></div>`;
          const keyStr = (opts.blanks || []).map((b: any) => `[[${b.id}]]: ${(b.answers || []).join("/")}`).join("; ");
          keysRows += `<tr><td align="center">${num}</td><td>Isian Rumpang: ${cleanForWord(keyStr) || "-"}</td></tr>`;
          html += `<p class="spacer">&nbsp;</p>`;
        } else if (qType === "hotspot") {
          html += `<div style="margin-left: 25pt; margin-bottom: 5pt;"><p style="color:#555;font-style:italic;">[Soal Hotspot — klik pada gambar. Lihat versi digital.]</p></div>`;
          keysRows += `<tr><td align="center">${num}</td><td>Hotspot (Lihat Digital)</td></tr>`;
          html += `<p class="spacer">&nbsp;</p>`;
        } else {
          if (qType === "uraian") {
            html += `\n  <div style="margin:4pt 0 4pt 28pt;font-size:11pt;color:#555;font-style:italic;">Jawaban:</div>
    <div style="margin:2pt 28pt 4pt 28pt;border-bottom:0.75pt solid #999;min-height:40pt;"></div>`;
          } else {
            html += `\n  <div style="margin:4pt 0 4pt 28pt;border-bottom:0.75pt solid #999;min-height:16pt;width:260pt;"></div>`;
          }
          const keyText = stripTags(q.answerKey || correctAnswer || "–");
          keysRows += `<tr><td align="center">${num}</td><td>${keyText || "–"}</td></tr>`;
          html += `<p class="spacer">&nbsp;</p>`;
        }
      }

      html += `
  <div style="page-break-before: always;"></div>
  <p align="center" style="font-weight:bold; font-size:14pt; border-bottom:1pt solid #000;">KUNCI JAWABAN</p>
  <table border="1" style="width:100%; border-collapse:collapse; margin-top:10px;">
    <tr style="background:#eee;"><th>No</th><th>Jawaban</th></tr>
    ${keysRows}
  </table>
</body></html>`;

      const boundary = "----=_NextPart_Boundary_Ujian_CBT";
      let mhtml = "";
      mhtml += "MIME-Version: 1.0\r\n";
      mhtml += `Content-Type: multipart/related; type="text/html"; boundary="${boundary}"\r\n\r\n`;

      mhtml += `--${boundary}\r\n`;
      mhtml += "Content-Type: text/html; charset=\"utf-8\"\r\n";
      mhtml += "Content-Transfer-Encoding: 8bit\r\n";
      mhtml += "Content-Location: https://local-asset/document.html\r\n\r\n";
      mhtml += html + "\r\n\r\n";

      const attachedUrls = new Set<string>();
      for (const [_, mapped] of imageMapping.entries()) {
        if (attachedUrls.has(mapped.mappedUrl)) continue;
        attachedUrls.add(mapped.mappedUrl);

        const filename = mapped.mappedUrl.split('/').pop() || 'image.png';

        mhtml += `--${boundary}\r\n`;
        mhtml += "Content-Type: image/png\r\n";
        mhtml += "Content-Transfer-Encoding: base64\r\n";
        mhtml += `Content-ID: <${filename}>\r\n`;
        mhtml += `Content-Location: ${mapped.mappedUrl}\r\n\r\n`;

        const base64Formatted = mapped.base64.replace(/(.{76})/g, "$1\r\n");
        mhtml += base64Formatted + "\r\n\r\n";
      }

      mhtml += `--${boundary}--\r\n`;
      return mhtml;
    };

    try {
      const zip = new JSZip();

      for (let i = 0; i < targetExams.length; i++) {
        const exam = targetExams[i];
        const teacherName = (teachers.find((t: any) => t.id === exam.teacherId) as any)?.name || "Unknown";
        const subjectName = (subjects.find((s: any) => s.id === exam.subjectId) as any)?.name || "Unknown";

        setBatchExportProgress(prev => ({
          ...prev,
          current: i + 1,
          message: `Mengambil & memproses soal: ${exam.title} (${i + 1}/${targetExams.length})`,
        }));

        let questions: any[] = [];
        try {
          questions = await pb.collection("questions").getFullList({
            filter: `examId = "${exam.id}"`,
            sort: "order,created",
          });
        } catch (e) {
          console.warn(`Gagal fetch soal untuk exam ${exam.id}: `, e);
        }

        const wordMhtml = await buildWordMhtml(exam.title, subjectName, teacherName, questions);

        const safeName = `${teacherName} - ${exam.title}`
          .replace(/[<>:"/\\|?*]/g, "_")
          .replace(/\s+/g, " ")
          .trim()
          .substring(0, 100);

        zip.file(`${safeName}.doc`, wordMhtml);
      }

      const label = customExams ? `${customExams.length}_TERPILIH` : (activeTab === "arsip" ? "ARSIP" : "AKTIF");
      const dateStr = new Date().toLocaleDateString("id-ID", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, "-");
      const zipBlob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `EXPORT_BANK_SOAL_${label}_${dateStr}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      addToast({
        type: "success",
        title: "Export Berhasil",
        description: `${targetExams.length} bank soal berhasil diexport ke ZIP (format Word).`,
      });
    } catch (err) {
      console.error("Batch export error:", err);
      addToast({ type: "error", title: "Gagal", description: "Gagal export batch." });
    } finally {
      setBatchExportProgress(prev => ({ ...prev, isOpen: false }));
    }
  };

  const neonColumns: NeonTableColumn<ExamData>[] = useMemo(() => [
    {
      key: "title",
      header: "Judul Bank Soal",
      className: "w-[55%] min-w-[200px]",
      headerClassName: "w-[55%] min-w-[200px] whitespace-nowrap",
      render: (exam) => {
        const qCount = questionCounts[exam.id] || 0;
        const subject = subjects.find((s: any) => s.id === exam.subjectId)?.name || (exam as any).subjectName || "-";
        const teacherObj = teachers.find((t: any) => t.id === (exam.teacherId || (exam as any).teacherid));
        const teacherName = teacherObj?.name || (exam as any).teacherName || "rekan guru";

        return (
          <div className="flex flex-col gap-1 py-0.5 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              <span
                className="font-semibold text-neutral-900 dark:text-neutral-100 text-[13px] leading-tight hover:underline cursor-pointer truncate max-w-[240px] sm:max-w-[340px]"
                title={exam.title}
                onClick={(e) => {
                  e.stopPropagation();
                  sessionStorage.setItem("activeQuestionsExamId", exam.id);
                  navigate("/admin/bank-soal/questions");
                }}
              >
                {exam.title}
              </span>
              <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0", getExamTypeColorClass(exam.examType || "Latihan"))}>
                {exam.examType || "Latihan"}
              </span>

              {/* Tampilkan badge HANYA jika soal rekan MGMP, untuk soal milik sendiri TIDAK perlu badge */}
              {role !== "admin" && !isRealOwner(exam) && (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 shrink-0 cursor-help transition-colors hover:bg-neutral-200/70 dark:hover:bg-neutral-700/70"
                  title={`Soal milik rekan guru MGMP: ${teacherName}`}
                >
                  <Users className="h-3 w-3 text-neutral-400" />
                  <span>MGMP</span>
                </span>
              )}

              {exam.is_mgmp_shared && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20 shrink-0" title="Kolaborasi Terbuka: Guru se-mapel dapat mengedit & menambah butir soal bersama">
                  <Share2 className="h-3 w-3" />
                  Kolaborasi
                </span>
              )}

              <AcademicPeriodBadges record={exam} managedGroups={managedExamGroups} compact />
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-neutral-400 dark:text-neutral-500 font-mono">
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                {qCount} Butir Soal
              </span>
              <span className="sm:hidden text-neutral-500 dark:text-neutral-400 font-sans truncate">
                • {subject}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: "subject",
      header: terminology.subject,
      className: "hidden sm:table-cell w-[30%] min-w-[150px]",
      headerClassName: "hidden sm:table-cell w-[30%] min-w-[150px] whitespace-nowrap",
      render: (exam) => {
        const subject = subjects.find((s: any) => s.id === exam.subjectId)?.name || (exam as any).subjectName || "-";
        const teacher = teachers.find((t: any) => t.id === exam.teacherId);
        const teacherName = teacher?.name || (exam as any).teacherName || "";

        return (
          <div className="flex flex-col gap-0.5 py-0.5 min-w-0">
            <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 truncate block" title={subject}>
              {subject}
            </span>
            {teacherName ? (
              <span className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate block" title={teacherName}>
                {teacherName}
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "actions",
      header: "Aksi",
      className: "w-[15%] min-w-[110px] text-right shrink-0 whitespace-nowrap",
      headerClassName: "w-[15%] min-w-[110px] text-right shrink-0 whitespace-nowrap",
      align: "right",
      render: (exam) => {
        const owner = isOwner(exam);
        return (
          <div className="flex justify-end items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
            {/* Coba Simulasi CBT (tampil di sm+) */}
            <button
              type="button"
              className="hidden sm:flex h-8 w-8 rounded-lg items-center justify-center bg-white dark:bg-neutral-850 border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors shadow-2xs cursor-pointer shrink-0"
              onClick={() => navigate(`/admin/simulate/${exam.id}`)}
              title="Coba Simulasi Tampilan Siswa"
            >
              <Eye className="h-4 w-4" />
            </button>

            {/* Kelola Soal (Quick Action Utama) */}
            <button
              type="button"
              className="h-8 w-8 rounded-lg flex items-center justify-center bg-white dark:bg-neutral-850 border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors shadow-2xs cursor-pointer shrink-0"
              onClick={() => {
                sessionStorage.setItem("activeQuestionsExamId", exam.id);
                navigate("/admin/bank-soal/questions");
              }}
              title="Kelola Butir Soal"
            >
              <BookOpen className="h-4 w-4" />
            </button>

            {/* Menu Aksi Tambahan */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="h-8 w-8 rounded-lg flex items-center justify-center bg-white dark:bg-neutral-850 border border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors shadow-2xs cursor-pointer shrink-0"
                  title="Menu Lainnya"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44 p-1 rounded-xl shadow-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 z-[100]">
                {/* Mobile only quick action items */}
                <DropdownMenuItem
                  onClick={() => navigate(`/admin/simulate/${exam.id}`)}
                  className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg sm:hidden text-neutral-700 dark:text-neutral-300 focus:bg-neutral-100 dark:focus:bg-neutral-800"
                >
                  <Eye className="h-3.5 w-3.5 text-neutral-400 dark:text-neutral-500 shrink-0" />
                  <span>Simulasi</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    sessionStorage.setItem("activeQuestionsExamId", exam.id);
                    navigate("/admin/bank-soal/questions");
                  }}
                  className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg sm:hidden text-neutral-700 dark:text-neutral-300 focus:bg-neutral-100 dark:focus:bg-neutral-800"
                >
                  <BookOpen className="h-3.5 w-3.5 text-neutral-400 dark:text-neutral-500 shrink-0" />
                  <span>Kelola Soal</span>
                </DropdownMenuItem>

                {canEditExam(exam) && (
                  <DropdownMenuItem
                    onClick={() => handleEditClick(exam)}
                    className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-neutral-700 dark:text-neutral-300 focus:bg-neutral-100 dark:focus:bg-neutral-800"
                  >
                    <Edit className="h-3.5 w-3.5 text-neutral-400 dark:text-neutral-500 shrink-0" />
                    <span>Edit</span>
                  </DropdownMenuItem>
                )}

                <DropdownMenuItem
                  onClick={() => handleBatchExport([exam])}
                  className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-neutral-700 dark:text-neutral-300 focus:bg-neutral-100 dark:focus:bg-neutral-800"
                >
                  <Download className="h-3.5 w-3.5 text-neutral-400 dark:text-neutral-500 shrink-0" />
                  <span>Export Word</span>
                </DropdownMenuItem>

                {/* Duplikat / Salin Bank Soal */}
                <DropdownMenuItem
                  onClick={() => handleDuplicateExam(exam)}
                  className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-neutral-700 dark:text-neutral-300 focus:bg-neutral-100 dark:focus:bg-neutral-800"
                >
                  <Copy className="h-3.5 w-3.5 text-neutral-400 dark:text-neutral-500 shrink-0" />
                  <span>{isOwner(exam) ? "Duplikat" : "Salin Bank Soal"}</span>
                </DropdownMenuItem>

                {owner && (
                  <>
                    <DropdownMenuSeparator className="my-1 border-neutral-100 dark:border-neutral-800" />
                    {activeTab === "aktif" ? (
                      <DropdownMenuItem
                        onClick={() => handleArchiveExam(exam)}
                        className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-amber-600 dark:text-amber-400 focus:text-amber-600 focus:bg-amber-50 dark:focus:bg-amber-950/40"
                      >
                        <Archive className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                        <span>Arsipkan</span>
                      </DropdownMenuItem>
                    ) : (
                      <>
                        <DropdownMenuItem
                          onClick={() => handleRestoreExam(exam)}
                          className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 focus:text-emerald-600 focus:bg-emerald-50 dark:focus:bg-emerald-950/40"
                        >
                          <RotateCw className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                          <span>Pulihkan</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => handleDeleteClick(exam)}
                          className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-rose-600 dark:text-rose-400 focus:text-rose-600 focus:bg-rose-50 dark:focus:bg-rose-950/40"
                        >
                          <Trash className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                          <span>Hapus</span>
                        </DropdownMenuItem>
                      </>
                    )}
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      },
    },
  ], [questionCounts, subjects, teachers, terminology, isOwner, isRealOwner, isMgmpExam, canEditExam, navigate, handleBatchExport, role, handleDuplicateExam, handleEditClick, activeTab, handleArchiveExam, handleRestoreExam, handleDeleteClick]);

  return (
    <div className="w-full min-h-screen bg-white dark:bg-[#0c0d0e] text-neutral-900 dark:text-neutral-100 font-sans">
      <div className="max-w-[1520px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_300px] 2xl:grid-cols-[1fr_320px] gap-6 items-start">

          {/* ═══════════════════════════════════════════════════════════════
              CENTER / MAIN CONTENT
             ═══════════════════════════════════════════════════════════════ */}
          <div className="min-w-0 space-y-6">

            {/* 1. Header Bar: Title, Breadcrumbs & Primary Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-50">
                  Bank Soal &amp; Master Ujian
                </h1>
                {/* Breadcrumb line */}
                <div className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                  <Link to="/admin" className="hover:text-neutral-800 dark:hover:text-neutral-200 transition-colors">
                    Semua Modul
                  </Link>
                  <span>/</span>
                  <span className="text-neutral-700 dark:text-neutral-300 font-medium">
                    {school?.slug || "modalbangsa"}
                  </span>
                  <span>/</span>
                  <div className="flex items-center gap-1 text-neutral-800 dark:text-neutral-200 font-medium">
                    <BookOpen className="h-3.5 w-3.5 text-neutral-500" />
                    <span>bank-soal</span>
                  </div>
                </div>
              </div>

              {/* Action Buttons Top Right */}
              <div className="flex items-center gap-2 shrink-0">
                {role === "admin" && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium bg-white dark:bg-neutral-850 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-800 rounded-md shadow-2xs transition-colors cursor-pointer"
                      >
                        <MoreHorizontal className="h-3.5 w-3.5 text-neutral-500" />
                        <span>Lainnya</span>
                        <ChevronDown className="h-3 w-3 text-neutral-400" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56 p-1.5 rounded-xl shadow-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 z-[100]">
                      <DropdownMenuLabel className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 px-2 py-1">
                        Aksi Tambahan
                      </DropdownMenuLabel>
                      <DropdownMenuItem
                        onClick={() => handleBatchExport()}
                        className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5 text-neutral-500" />
                        <span>Export Semua ke Word ZIP</span>
                      </DropdownMenuItem>

                    </DropdownMenuContent>
                  </DropdownMenu>
                )}

                <button
                  type="button"
                  onClick={handleCreateClick}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white rounded-md shadow-xs transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Bank Soal</span>
                </button>
              </div>
            </div>

            {/* 2. Clean Horizontal Tabs: Bank Soal Aktif vs Bank Soal Diarsipkan */}
            <NeonTabs
              activeTab={activeTab}
              onChange={setActiveTab}
              tabs={[
                {
                  id: "aktif",
                  label: "Bank Soal Aktif",
                  count: exams.filter(e => e.status !== "archive").length,
                  indicator: true,
                },
                {
                  id: "arsip",
                  label: "Bank Soal Diarsipkan",
                  count: exams.filter(e => e.status === "archive").length,
                },
              ]}
            />

            {/* 3. Stats Strip (4 Kartu Ringkas, Elegan, Sama Ukuran dengan Ruang Ujian) */}
            <NeonStatGrid cols={4}>
              <NeonStatCard
                label="Total Bank Soal"
                value={exams.length}
                unit="paket"
                isLoading={isLoading}
              />

              <NeonStatCard
                label="Bank Soal Aktif"
                indicator={true}
                value={exams.filter(e => e.status !== "archive").length}
                unit="paket"
                isLoading={isLoading}
              />

              <NeonStatCard
                label="Diarsipkan"
                value={exams.filter(e => e.status === "archive").length}
                unit="paket"
                isLoading={isLoading}
              />

              <NeonStatCard
                label={activeTab === "arsip" ? "Butir Soal Diarsipkan" : "Total Butir Soal"}
                value={
                  activeTab === "arsip"
                    ? exams.filter(e => e.status === "archive").reduce((sum, e) => sum + (questionCounts[e.id] || 0), 0)
                    : exams.filter(e => e.status !== "archive").reduce((sum, e) => sum + (questionCounts[e.id] || 0), 0)
                }
                subText={
                  activeTab === "arsip"
                    ? `Dari ${exams.filter(e => e.status === "archive").length} paket diarsipkan`
                    : `Dari ${exams.filter(e => e.status !== "archive").length} paket aktif (${exams.reduce((sum, e) => sum + (questionCounts[e.id] || 0), 0)} total semua)`
                }
                unit="butir"
                isLoading={isLoading}
              />
            </NeonStatGrid>

            {/* 4. Main Neon Table */}
            <NeonTable
              data={displayExams}
              columns={neonColumns}
              keyExtractor={(e) => e.id}
              compact
              tableLayout="fixed"
              isLoading={isLoading}
              title="Daftar Master Bank Soal"
              subtitle="Klik baris bank soal untuk melihat inspeksi parameter & aksi cepat di panel sebelah kanan."
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder="Cari judul ujian, pengampu, mapel, tipe..."
              filterSlot={
                <>
                  {role !== "admin" && (
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 border border-neutral-200/80 dark:border-neutral-700/80 text-xs">
                      <button
                        type="button"
                        onClick={() => setOwnerFilter("mine")}
                        className={cn(
                          "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer",
                          ownerFilter === "mine"
                            ? "bg-white dark:bg-neutral-700 text-emerald-700 dark:text-emerald-400 shadow-2xs font-bold"
                            : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200"
                        )}
                      >
                        Milik Saya ({myExamsCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setOwnerFilter("mgmp")}
                        className={cn(
                          "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer",
                          ownerFilter === "mgmp"
                            ? "bg-white dark:bg-neutral-700 text-blue-700 dark:text-blue-400 shadow-2xs font-bold"
                            : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200"
                        )}
                      >
                        MGMP ({mgmpExamsCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setOwnerFilter("all")}
                        className={cn(
                          "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer",
                          ownerFilter === "all"
                            ? "bg-white dark:bg-neutral-700 text-neutral-900 dark:text-white shadow-2xs font-bold"
                            : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200"
                        )}
                      >
                        Semua ({tabExams.length})
                      </button>
                    </div>
                  )}

                  <NeonFilterPopover
                    title="Filter Bank Soal"
                    activeCount={
                      (yearFilter !== "all" ? 1 : 0) +
                      (semesterFilter !== "all" ? 1 : 0) +
                      (groupFilter !== "all" ? 1 : 0) +
                      (subjectFilter !== "all" ? 1 : 0) +
                      (typeFilter !== "all" ? 1 : 0) +
                      (role !== "admin" && ownerFilter !== "mine" ? 1 : 0)
                    }
                    onReset={() => {
                      setSubjectFilter("all");
                      setTypeFilter("all");
                      setGroupFilter("all");
                      setYearFilter("all");
                      setSemesterFilter("all");
                      setOwnerFilter(role === "admin" ? "all" : "mine");
                    }}
                  >
                    <AcademicPeriodFilterFields
                      yearFilter={yearFilter}
                      semesterFilter={semesterFilter}
                      onYearChange={setYearFilter}
                      onSemesterChange={setSemesterFilter}
                      activeAcademicYear={activeAcademicYear}
                      activeSemester={activeSemester}
                      managedAcademicYears={managedAcademicYears}
                      managedGroups={managedExamGroups}
                      records={tabExams}
                    />

                    {/* Group filter */}
                    <NeonFilterField label="Agenda / Group">
                      <NeonFilterSelect
                        value={groupFilter}
                        onChange={(e) => setGroupFilter(e.target.value)}
                      >
                        <option value="all">Semua Agenda</option>
                        {structuredGroupOptions.map((grp) => (
                          <option key={grp} value={grp}>{grp}</option>
                        ))}
                        <option value="__none__">Tanpa Agenda</option>
                      </NeonFilterSelect>
                    </NeonFilterField>

                    {/* Subject filter */}
                    <NeonFilterField label={terminology.subject}>
                      <NeonFilterSelect
                        value={subjectFilter}
                        onChange={(e) => setSubjectFilter(e.target.value)}
                      >
                        <option value="all">Semua {terminology.subject}</option>
                        {(role === "admin" ? subjects : teacherAssignedSubjects).map((s: any) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </NeonFilterSelect>
                    </NeonFilterField>

                    {/* Type filter */}
                    <NeonFilterField label="Jenis Ujian">
                      <NeonFilterSelect
                        value={typeFilter}
                        onChange={(e) => setTypeFilter(e.target.value)}
                      >
                        <option value="all">Semua Jenis Ujian</option>
                        <option value="Latihan">Latihan Biasa</option>
                        <option value="Ulangan">Ulangan Harian</option>
                        <option value="PTS">Ujian Tengah Semester (PTS)</option>
                        <option value="PAS">Ujian Akhir Semester (PAS / PAT)</option>
                        <option value="US">Ujian Sekolah (US)</option>
                        <option value="Tryout">Tryout</option>
                      </NeonFilterSelect>
                    </NeonFilterField>

                    {/* Filter Kepemilikan & MGMP (khusus guru) */}
                    {role !== "admin" && (
                      <NeonFilterField label="Kepemilikan">
                        <NeonFilterSelect
                          value={ownerFilter}
                          onChange={(e) => setOwnerFilter(e.target.value as any)}
                        >
                          <option value="mine">Bank Soal Saya ({myExamsCount})</option>
                          <option value="mgmp">Rekan Se-Mapel / MGMP ({mgmpExamsCount})</option>
                          <option value="all">Semua Bank Soal ({tabExams.length})</option>
                        </NeonFilterSelect>
                      </NeonFilterField>
                    )}
                  </NeonFilterPopover>

                  <ActivePeriodFilterChips
                    yearFilter={yearFilter}
                    semesterFilter={semesterFilter}
                    groupFilter={groupFilter}
                    onClearYear={() => setYearFilter("all")}
                    onClearSemester={() => setSemesterFilter("all")}
                    onClearGroup={() => setGroupFilter("all")}
                  />
                </>
              }
              selectable={true}
              selectedKeys={selectedIds}
              onSelectionChange={setSelectedIds}
              isItemSelectable={isOwner}
              batchActions={
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={openBatchPeriodModal}
                    className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-emerald-700 dark:text-emerald-400 font-medium hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                  >
                    <Calendar className="h-3 w-3" />
                    <span>Atur Periode &amp; Group</span>
                  </button>
                  {activeTab === "aktif" ? (
                    <>
                      {role === "admin" && (
                        <button
                          type="button"
                          onClick={() => {
                            const chosen = exams.filter(e => selectedIds.includes(e.id));
                            handleBatchExport(chosen);
                          }}
                          className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 font-medium hover:bg-neutral-100 dark:hover:bg-neutral-750 text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                        >
                          <Download className="h-3 w-3" />
                          <span>Export Word ZIP</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleBatchArchive}
                        className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-amber-600 dark:text-amber-400 font-medium hover:bg-amber-50 dark:hover:bg-amber-950/40 text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <Archive className="h-3 w-3" />
                        <span>Arsipkan</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleBatchRestore}
                        className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-emerald-600 dark:text-emerald-400 font-medium hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <RotateCw className="h-3 w-3" />
                        <span>Pulihkan</span>
                      </button>
                      {role === "admin" && (
                        <button
                          type="button"
                          onClick={() => {
                            const chosen = exams.filter(e => selectedIds.includes(e.id));
                            handleBatchExport(chosen);
                          }}
                          className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 font-medium hover:bg-neutral-100 dark:hover:bg-neutral-750 text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                        >
                          <Download className="h-3 w-3" />
                          <span>Export Word ZIP</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleBatchDelete}
                        className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-rose-600 dark:text-rose-400 font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <Trash className="h-3 w-3" />
                        <span>Hapus Permanen</span>
                      </button>
                    </>
                  )}
                </div>
              }
              activeKey={inspectedExam?.id}
              onRowClick={(exam) => setInspectedExamId(exam.id)}
              pagination={true}
              pageSize={10}
              pageSizeOptions={[10, 25, 50]}
              emptyTitle={
                ownerFilter === "mgmp"
                  ? "Belum Ada Bank Soal Rekan Se-Mapel"
                  : `Belum ada bank soal ${activeTab}`
              }
              emptySubtitle={
                ownerFilter === "mgmp"
                  ? "Bank soal dari rekan guru yang mengajar mata pelajaran yang sama (MGMP) akan ditampilkan di sini."
                  : "Mulai dengan membuat paket bank soal baru menggunakan tombol di atas."
              }
            />
          </div>

          {/* ═══════════════════════════════════════════════════════════════
              RIGHT SIDEBAR / INSPECTOR PANEL (Neon Style Reusable Component)
             ═══════════════════════════════════════════════════════════════ */}
          <NeonInspector>

            {/* 1. Detail Bank Soal Terpilih (Inspector) */}
            <InspectorSection>
              <InspectorHeader
                title="Detail Bank Soal"
                icon={BookOpen}
                badge={inspectedExam ? "Terpilih" : "Ringkasan"}
              />

              {inspectedExam ? (
                <div className="space-y-2.5 text-xs">
                  <InspectorField label="Judul Paket Soal">
                    <div className="font-semibold text-neutral-900 dark:text-neutral-100 leading-snug">
                      {inspectedExam.title}
                    </div>
                    {inspectedExam.examType && (
                      <div className="mt-1">
                        <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-semibold border", getExamTypeColorClass(inspectedExam.examType))}>
                          {inspectedExam.examType}
                        </span>
                      </div>
                    )}
                  </InspectorField>

                  <InspectorGrid>
                    <InspectorField
                      label={terminology.subject}
                      value={subjects.find((s: any) => s.id === inspectedExam.subjectId)?.name || (inspectedExam as any).subjectName || "-"}
                    />
                    <InspectorField
                      label={terminology.teacher}
                      value={teachers.find((t: any) => t.id === inspectedExam.teacherId)?.name || (inspectedExam as any).teacherName || "-"}
                    />
                  </InspectorGrid>

                  <InspectorGrid>
                    <InspectorField label="Periode Akademik">
                      <AcademicPeriodBadges
                        record={inspectedExam}
                        managedGroups={managedExamGroups}
                        showGroup={false}
                        showUnsetHint
                        className="mt-0.5"
                      />
                    </InspectorField>
                    <InspectorField
                      label="Agenda / Group"
                      value={resolveAcademicPeriod(inspectedExam, managedExamGroups).structuredGroup || "Tanpa Agenda"}
                    />
                  </InspectorGrid>

                  <div className="pt-1 border-t border-neutral-100 dark:border-neutral-800 space-y-2">
                    <InspectorField
                      label="Status Akses & Kolaborasi"
                      value={
                        role === "admin" ? (
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span className="text-xs text-neutral-600 dark:text-neutral-400 font-medium">
                              Akses Penuh Administrator
                            </span>
                            {inspectedExam.is_mgmp_shared && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20">
                                🤝 Dibagikan ke MGMP
                              </span>
                            )}
                          </div>
                        ) : isRealOwner(inspectedExam) ? (
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span className="text-xs text-neutral-600 dark:text-neutral-400 font-medium">
                              Bank Soal Saya
                            </span>
                            {inspectedExam.is_mgmp_shared && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20">
                                🤝 Dibagikan ke MGMP
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span
                              className="px-2 py-0.5 rounded text-[10px] font-semibold bg-sky-500/10 text-sky-700 dark:text-sky-400 border border-sky-500/20 cursor-help"
                              title={`Soal milik ${teachers.find((t: any) => t.id === (inspectedExam.teacherId || (inspectedExam as any).teacherid))?.name || (inspectedExam as any).teacherName || "rekan guru"}`}
                            >
                              👥 Soal milik {teachers.find((t: any) => t.id === (inspectedExam.teacherId || (inspectedExam as any).teacherid))?.name || (inspectedExam as any).teacherName || "Rekan Guru"}
                            </span>
                            {inspectedExam.is_mgmp_shared ? (
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20">
                                🤝 Kolaborasi Terbuka
                              </span>
                            ) : (
                              <span className="text-[10px] text-neutral-400">
                                (Hanya Baca / Salin)
                              </span>
                            )}
                          </div>
                        )
                      }
                    />

                    <InspectorField
                      label="Total Butir Soal"
                      value={
                        <span className="text-base font-mono font-bold text-neutral-900 dark:text-neutral-100 mt-0.5 block">
                          {questionCounts[inspectedExam.id] || 0} Soal
                        </span>
                      }
                    />
                  </div>

                  <InspectorActions>
                    <div className="grid grid-cols-2 gap-1.5">
                      <InspectorButton
                        variant="primary"
                        icon={BookOpen}
                        onClick={() => {
                          sessionStorage.setItem("activeQuestionsExamId", inspectedExam.id);
                          navigate("/admin/bank-soal/questions");
                        }}
                        title="Kelola Butir Soal"
                      >
                        Kelola
                      </InspectorButton>

                      <InspectorButton
                        variant="secondary"
                        icon={Eye}
                        onClick={() => navigate(`/admin/simulate/${inspectedExam.id}`)}
                        title="Simulasi Tampilan Siswa"
                      >
                        Simulasi
                      </InspectorButton>

                      {canEditExam(inspectedExam) && (
                        <InspectorButton
                          variant="secondary"
                          icon={Edit}
                          onClick={() => handleEditClick(inspectedExam)}
                          title="Edit Data Bank Soal"
                          className={role !== "admin" && !isOwner(inspectedExam) ? "col-span-1" : ""}
                        >
                          Edit
                        </InspectorButton>
                      )}

                      <InspectorButton
                        variant="secondary"
                        icon={Copy}
                        onClick={() => handleDuplicateExam(inspectedExam)}
                        title={isOwner(inspectedExam) ? "Duplikat Bank Soal" : "Salin ke Bank Soal Saya"}
                        className={!canEditExam(inspectedExam) ? "col-span-2" : ""}
                      >
                        {isOwner(inspectedExam) ? "Duplikat" : "Salin ke Koleksi"}
                      </InspectorButton>
                    </div>
                  </InspectorActions>
                </div>
              ) : (
                <InspectorEmpty message="Pilih salah satu bank soal untuk melihat inspeksi." />
              )}
            </InspectorSection>

            {/* 2. Pedoman Bank Soal */}
            <InspectorCard
              title="Pedoman Bank Soal"
              icon={FileText}
              description="Bank Soal dapat dihubungkan ke banyak Ruang Ujian. Perubahan butir soal tersinkronisasi otomatis ke seluruh ruangan yang aktif."
            >
              <div className="pt-1 flex flex-wrap gap-1 text-[10px] text-neutral-400">
                <span className="px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800">LaTeX Math</span>
                <span className="px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800">Listening Audio</span>
                <span className="px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800">PG Kompleks</span>
                <span className="px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800">Menjodohkan</span>
              </div>
            </InspectorCard>

          </NeonInspector>

        </div>
      </div>

      {/* Dialog Create/Edit (Neon Console Style) */}
      <Dialog open={isDialogOpen} onOpenChange={(open) => { if (!open && !isSubmitting) setIsDialogOpen(false); }}>
        <DialogContent className="max-w-lg w-[calc(100vw-1.5rem)] sm:w-full max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] overflow-hidden p-0 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0c0d0e] shadow-2xl flex flex-col gap-0">
          {/* Header Dialog */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/50 shrink-0 pr-12">
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                <BookOpen className="h-4 w-4" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 tracking-tight">
                    {dialogMode === "edit" ? "Edit Data Bank Soal" : "Tambah Bank Soal Baru"}
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-700">
                    {dialogMode === "edit" ? "Mode Edit" : "Paket Baru"}
                  </span>
                </div>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {dialogMode === "edit"
                    ? "Perbarui metadata, tipe evaluasi, atau penugasan guru pengampu."
                    : "Buat master ujian baru untuk menampung butir soal dan jadwal CBT."}
                </p>
              </div>
            </div>
          </div>

          {/* Form Body */}
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="p-5 sm:p-6 space-y-4 flex-1 min-h-0 overflow-y-auto">
              {/* Field 1: Judul Bank Soal & Group */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="exam-title-input" className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                    Judul Bank Soal
                    <span className="text-rose-500 font-bold">*</span>
                  </label>
                  <span className="text-[10px] font-mono text-neutral-400">Contoh: TO 1 TKA FISIKA</span>
                </div>
                <Input
                  id="exam-title-input"
                  value={formValues.title}
                  onChange={(e) => setFormValues({ ...formValues, title: e.target.value })}
                  required
                  placeholder="Masukkan judul bank soal..."
                  className="h-10 px-3.5 rounded-lg border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/60 text-xs text-neutral-900 dark:text-neutral-100 focus-visible:ring-1 focus-visible:ring-emerald-500 placeholder:text-neutral-400 transition-all"
                />
              </div>

              {/* Field 1b: Periode Akademik & Group */}
              <div className="rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/40 dark:bg-neutral-900/30 p-3.5">
                <AcademicPeriodFormFields
                  academicYear={formValues.academic_year}
                  semester={formValues.semester}
                  groupName={formValues.group_name}
                  onAcademicYearChange={(val) => setFormValues({ ...formValues, academic_year: val })}
                  onSemesterChange={(val) => setFormValues({ ...formValues, semester: val })}
                  onGroupNameChange={(val) => setFormValues({ ...formValues, group_name: val })}
                  activeAcademicYear={activeAcademicYear}
                  activeSemester={activeSemester}
                  managedAcademicYears={managedAcademicYears}
                  managedGroups={managedExamGroups}
                  existingYears={availableYears}
                  allowCustomYear={role === "admin"}
                  groupLabel="Agenda / Group Bank Soal"
                />
              </div>

              {/* Grid 2 Kolom: Jenis Evaluasi & Mata Pelajaran */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Jenis Bank Soal */}
                <div className="space-y-1.5">
                  <label htmlFor="exam-type-select" className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                    Jenis Evaluasi
                    <span className="text-rose-500 font-bold">*</span>
                  </label>
                  <div className="relative">
                    <select
                      id="exam-type-select"
                      value={formValues.examType}
                      onChange={(e) => setFormValues({ ...formValues, examType: e.target.value })}
                      required
                      className="w-full h-10 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/60 text-xs px-3.5 pr-8 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 focus:ring-emerald-500 appearance-none cursor-pointer transition-all"
                    >
                      <option value="Latihan">Latihan Biasa</option>
                      <option value="Ulangan">Ulangan Harian</option>
                      <option value="PTS">PTS (Tengah Semester)</option>
                      <option value="PAS">PAS / PAT (Akhir Semester)</option>
                      <option value="US">Ujian Sekolah (US)</option>
                      <option value="Tryout">Tryout CBT</option>
                    </select>
                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-400 pointer-events-none" />
                  </div>
                </div>

                {/* Mata Pelajaran */}
                <div className="space-y-1.5">
                  <label htmlFor="exam-subject-select" className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                    {terminology.subject}
                    <span className="text-rose-500 font-bold">*</span>
                  </label>
                  <div className="relative">
                    <select
                      id="exam-subject-select"
                      value={formValues.subjectId}
                      onChange={(e) => setFormValues({ ...formValues, subjectId: e.target.value })}
                      required
                      disabled={role !== "admin" && availableSubjectsForForm.length === 0}
                      className="w-full h-10 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/60 text-xs px-3.5 pr-8 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 focus:ring-emerald-500 appearance-none cursor-pointer transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      <option value="">
                        {role !== "admin" && availableSubjectsForForm.length === 0
                          ? `-- Belum ada ${terminology.subject} yang disetting admin --`
                          : `-- Pilih ${terminology.subject} --`}
                      </option>
                      {availableSubjectsForForm.map((s: any) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-400 pointer-events-none" />
                  </div>
                  {role !== "admin" && availableSubjectsForForm.length === 0 && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1 leading-tight">
                      Perhatian: Belum ada {terminology.subject.toLowerCase()} yang diatur Admin untuk akun Anda. Hubungi Admin sekolah untuk menambahkan mata pelajaran.
                    </p>
                  )}
                </div>
              </div>

              {/* Guru Pengampu (Khusus Admin) */}
              {role === "admin" && (
                <div className="space-y-1.5">
                  <label htmlFor="exam-teacher-select" className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                    {terminology.teacher} Pengampu
                    <span className="text-rose-500 font-bold">*</span>
                  </label>
                  <div className="relative">
                    <select
                      id="exam-teacher-select"
                      value={formValues.teacherId}
                      onChange={(e) => setFormValues({ ...formValues, teacherId: e.target.value })}
                      required
                      className="w-full h-10 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/60 text-xs px-3.5 pr-8 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 focus:ring-emerald-500 appearance-none cursor-pointer transition-all"
                    >
                      <option value="">-- Pilih {terminology.teacher} Pengampu --</option>
                      {teachers.map((t: any) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-400 pointer-events-none" />
                  </div>
                </div>
              )}

              {/* Kolaborasi MGMP Se-Mapel Switch */}
              <div className="rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-900/40 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                      <Users className="h-4 w-4" />
                    </span>
                    <div>
                      <label htmlFor="exam-mgmp-switch" className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 cursor-pointer block">
                        Kolaborasi MGMP (Guru Se-Mapel)
                      </label>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-tight">
                        Izinkan rekan guru yang mengajar mapel ini ikut mengedit & menambah butir soal
                      </p>
                    </div>
                  </div>
                  <NeonSwitch
                    id="exam-mgmp-switch"
                    checked={Boolean(formValues.is_mgmp_shared)}
                    onChange={(checked) => setFormValues(prev => ({ ...prev, is_mgmp_shared: checked }))}
                    size="sm"
                    variant="emerald"
                  />
                </div>
                {formValues.is_mgmp_shared && (
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400 bg-emerald-50/80 dark:bg-emerald-950/30 p-2 rounded-lg border border-emerald-500/20 flex items-center gap-1.5">
                    <Check className="h-3 w-3 shrink-0" />
                    <span>Kolaborasi aktif: Rekan guru se-mapel dapat menambah, mengedit, dan melengkapi butir soal di paket ini.</span>
                  </div>
                )}
              </div>

              {/* Tips Callout */}
              <div className="rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 p-3.5 flex items-start gap-3 text-xs text-neutral-600 dark:text-neutral-400">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                  <Lightbulb className="h-4 w-4" />
                </span>
                <div className="leading-relaxed text-[11px] pt-0.5">
                  <span className="font-semibold text-neutral-800 dark:text-neutral-200">Tips:</span> Bank Soal berfungsi sebagai master induk soal CBT. Setelah disimpan, Anda dapat langsung mengimpor dari Word, mengetik manual butir soal, atau menghubungkannya ke Ruang Ujian.
                </div>
              </div>
            </div>

            {/* Footer Bar */}
            <div className="px-5 py-3.5 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/50 flex items-center justify-between shrink-0">
              <NeonButton
                type="button"
                variant="secondary"
                size="sm"
                disabled={isSubmitting}
                onClick={() => setIsDialogOpen(false)}
              >
                Batal
              </NeonButton>
              <NeonButton
                type="submit"
                variant="primary"
                color="brand"
                size="sm"
                disabled={(role !== "admin" && availableSubjectsForForm.length === 0) || isSubmitting}
                loading={isSubmitting}
              >
                {dialogMode === "edit" ? "Perbarui Bank Soal" : "Simpan Bank Soal"}
              </NeonButton>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        isOpen={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={handleConfirmDelete}
        type="danger"
        title="Hapus Data Bank Soal"
        description={`Apakah Anda yakin ingin menghapus "${examToDelete?.title || ""}"? Seluruh soal di dalamnya juga akan hilang.`}
        confirmLabel="Hapus"
        isLoading={isDeleting}
      />

      <ConfirmationDialog
        isOpen={confirmDialog.isOpen}
        onClose={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}
        onConfirm={async () => {
          await confirmDialog.onConfirm();
          setConfirmDialog(prev => ({ ...prev, isOpen: false }));
        }}
        title={confirmDialog.title}
        description={confirmDialog.description}
        type={confirmDialog.type}
        confirmLabel={confirmDialog.confirmLabel}
        isLoading={confirmDialog.isLoading}
      />

      {/* Batch Export Progress Dialog */}
      <NeonProgressModal
        progress={{
          ...batchExportProgress,
          title: "Export Batch Arsip",
        }}
      />

      {/* Modal Atur Periode & Group Massal */}
      <NeonModal
        isOpen={batchGroupDialogOpen}
        onClose={() => setBatchGroupDialogOpen(false)}
        title="Atur Periode & Group Bank Soal"
        subtitle={`Tetapkan Tahun Ajaran, Semester, dan Group untuk ${selectedIds.length} bank soal terpilih.`}
        icon={Calendar}
        size="md"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <NeonButton
              type="button"
              variant="dangerGhost"
              size="sm"
              onClick={() => handleApplyBatchGroup("clear")}
            >
              Kosongkan Periode &amp; Group
            </NeonButton>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <NeonButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setBatchGroupDialogOpen(false)}
              >
                Batal
              </NeonButton>
              <NeonButton
                type="button"
                variant="primary"
                color="brand"
                size="sm"
                onClick={() => handleApplyBatchGroup("apply")}
                disabled={!batchAcademicYear && !batchSemester && !batchGroupInput.trim() && batchKeepExistingGroup}
              >
                Terapkan ke {selectedIds.length} Paket
              </NeonButton>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <AcademicPeriodFormFields
            academicYear={batchAcademicYear}
            semester={batchSemester}
            groupName={batchKeepExistingGroup ? "" : batchGroupInput}
            onAcademicYearChange={setBatchAcademicYear}
            onSemesterChange={setBatchSemester}
            onGroupNameChange={(val) => {
              setBatchKeepExistingGroup(false);
              setBatchGroupInput(val);
            }}
            activeAcademicYear={activeAcademicYear}
            activeSemester={activeSemester}
            managedAcademicYears={managedAcademicYears}
            managedGroups={managedExamGroups}
            existingYears={availableYears}
            allowCustomYear={role === "admin"}
            groupLabel="Agenda / Group Ujian"
          />

          <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-800 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={batchKeepExistingGroup}
              onChange={(e) => setBatchKeepExistingGroup(e.target.checked)}
              className="mt-0.5 rounded border-neutral-300 dark:border-neutral-700 text-emerald-600 focus:ring-emerald-500"
            />
            <span className="text-xs text-neutral-700 dark:text-neutral-300 leading-snug">
              Pertahankan agenda masing-masing bank soal (hanya perbarui Tahun Ajaran dan Semester).
            </span>
          </label>
        </div>
      </NeonModal>

      {/* Modal Duplikat / Salin Bank Soal dengan Target Periode */}
      <DuplicateExamModal
        isOpen={Boolean(duplicateModalExam)}
        onClose={() => setDuplicateModalExam(null)}
        sourceExam={duplicateModalExam}
        isMine={duplicateModalExam ? isOwner(duplicateModalExam) : true}
        activeAcademicYear={activeAcademicYear}
        activeSemester={activeSemester}
        managedAcademicYears={managedAcademicYears}
        managedGroups={managedExamGroups}
        existingYears={availableYears}
        allowCustomYear={role === "admin"}
        isSubmitting={isDuplicating}
        onConfirm={async (values) => {
          if (!duplicateModalExam) return;
          await executeDuplicateExam(duplicateModalExam, values);
        }}
      />

      {/* Batch Operation Progress Dialog */}
      <BatchProgressDialog progress={batchProgress} />
    </div>
  );
};

export default ExamsPage;
