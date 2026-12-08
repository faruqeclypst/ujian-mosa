import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Plus, Trash, Edit, Users, Archive, RotateCw, BookOpen, ClipboardList, Lock, Clock, Calendar, ChevronDown, ChevronRight, Power, PowerOff, Search, ShieldAlert, BarChart2, X, GitBranch, ExternalLink, Copy, Check, Filter, KeyRound, Activity, CheckSquare, MoreVertical, MoreHorizontal, Layers, Loader2 } from "lucide-react";
import { useNavigate, Link } from "react-router-dom";
import { Button } from "../../components/ui/button";
import { NeonButton } from "../../components/ui/NeonButton";
import { NeonModal } from "../../components/ui/NeonModal";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../../components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { Input } from "../../components/ui/input";
import FormField from "../../components/forms/FormField";
import { useExamData } from "../../context/ExamDataContext";
import { useAuth } from "../../context/AuthContext";
import {
  AcademicPeriodBadges,
  AcademicPeriodFilterFields,
  AcademicPeriodFormFields,
  ActivePeriodFilterChips,
} from "../../components/common/AcademicPeriodControls";
import {
  type AcademicYearFilterValue,
  type SemesterFilterValue,
  type SemesterType,
  extractStructuredGroup,
  getAcademicYearOptions,
  getStructuredGroupOptions,
  matchesPeriodAndGroupFilter,
  normalizeAcademicYear,
  normalizeSemester,
  resolveAcademicPeriod,
} from "../../lib/academicPeriod";
import { useTenant } from "../../context/TenantContext";
import { ConfirmationDialog } from "../../components/dialogs/ConfirmationDialog";
import { BatchProgressDialog, type BatchProgressState } from "../../components/dialogs/BatchProgressDialog";
import { useToast } from "../../components/ui/toast";
import { cn } from "../../lib/utils";
import { exportActiveRoomsToZip } from "../../lib/roomExcelExport";
import { getStudentExamUrl } from "../../utils/domainHelper";
import { useAsyncAction } from "../../hooks/useAsyncAction";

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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";

import { Skeleton } from "../../components/ui/skeleton";
import { Avatar, AvatarFallback } from "../../components/ui/avatar";
import { Badge } from "../../components/ui/badge";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "../../components/ui/tooltip";

export interface ExamRoomData {
  id: string;
  examId: string;
  classId: string | null;
  allClasses: boolean;
  token: string;
  start_time: string;
  end_time: string;
  duration: number;
  cheat_limit: number;
  submit_window?: number;
  max_questions?: number;
  randomize_questions?: boolean;
  examTitle?: string;
  className?: string;
  room_code?: string;
  token_updated_at?: string; // ISO string from PB
  status?: "archive" | "active" | null;
  room_name?: string;
  examTeacherId?: string;
  isDisabled?: boolean;
  subjectName?: string;
  teacherName?: string;
  show_result?: boolean;
  isActive?: boolean;
  is_exambro?: boolean;
  group_name?: string;
  academic_year?: string;
  semester?: string;
  examAcademicYear?: string;
  examSemester?: string;
  examGroupName?: string;
}

// Sub-komponen terisolasi untuk countdown sisa waktu token agar tidak memicu re-render seluruh halaman tiap detik
const TokenTimeLeftBadge = () => {
  const { timeLeft } = useExamData();
  if (!timeLeft) return null;
  return (
    <span className="font-mono text-[11px] text-amber-600 dark:text-amber-400 font-medium">
      ({timeLeft})
    </span>
  );
};

const TokenTimeLeftText = () => {
  const { timeLeft } = useExamData();
  return (
    <span className="font-mono text-neutral-700 dark:text-neutral-300 font-medium">
      {timeLeft || "Tidak Terbatas"}
    </span>
  );
};

const ExamRoomsPage = () => {
  const navigate = useNavigate();
  const { pb, terminology, school } = useTenant();
  const { user, role, teacherId } = useAuth();
  const { addToast } = useToast();
  const [rooms, setRooms] = useState<ExamRoomData[]>([]);
  const [exams, setExams] = useState<any[]>([]);
  const [examsLoading, setExamsLoading] = useState(true);
  const [examQuestionCounts, setExamQuestionCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"aktif" | "arsip">("aktif");

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<"create" | "edit">("create");
  const [selectedRoom, setSelectedRoom] = useState<ExamRoomData | null>(null);
  const [duplicatedSourceRoom, setDuplicatedSourceRoom] = useState<ExamRoomData | null>(null);

  const [examSearch, setExamSearch] = useState("");
  const [lastSelectedClassIndex, setLastSelectedClassIndex] = useState<number | null>(null);
  const [inspectedRoomId, setInspectedRoomId] = useState<string | null>(null);

  // Batch Selection State
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null);
  const [tableSearch, setTableSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "ongoing" | "waiting" | "finished" | "disabled">("all");
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [yearFilter, setYearFilter] = useState<AcademicYearFilterValue>("all");
  const [semesterFilter, setSemesterFilter] = useState<SemesterFilterValue>("all");
  const [examPickerYearFilter, setExamPickerYearFilter] = useState<AcademicYearFilterValue>("all");
  const [examPickerSemesterFilter, setExamPickerSemesterFilter] = useState<SemesterFilterValue>("all");
  const [batchGroupDialogOpen, setBatchGroupDialogOpen] = useState(false);
  const [batchAcademicYear, setBatchAcademicYear] = useState("");
  const [batchSemester, setBatchSemester] = useState<SemesterType | "">("");
  const [batchGroupInput, setBatchGroupInput] = useState("");
  const [batchKeepExistingGroup, setBatchKeepExistingGroup] = useState(false);
  const [batchRulesDialogOpen, setBatchRulesDialogOpen] = useState(false);
  const [batchUpdateSchedule, setBatchUpdateSchedule] = useState(true);
  const [batchStartTime, setBatchStartTime] = useState("");
  const [batchEndTime, setBatchEndTime] = useState("");
  const [batchUpdateDuration, setBatchUpdateDuration] = useState(false);
  const [batchDuration, setBatchDuration] = useState(90);
  const [batchMixedDurations, setBatchMixedDurations] = useState<number[]>([]);
  const [batchUpdateSubmitWindow, setBatchUpdateSubmitWindow] = useState(false);
  const [batchSubmitWindow, setBatchSubmitWindow] = useState(0);
  const [batchMixedSubmitWindows, setBatchMixedSubmitWindows] = useState<number[]>([]);
  const [batchUpdateCheatLimit, setBatchUpdateCheatLimit] = useState(false);
  const [batchCheatLimit, setBatchCheatLimit] = useState(2);
  const [batchMixedCheatLimits, setBatchMixedCheatLimits] = useState<number[]>([]);
  const [batchActivateRooms, setBatchActivateRooms] = useState(false);
  const [batchHasInactiveOrArchived, setBatchHasInactiveOrArchived] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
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
    setTableSearch("");
    setStatusFilter("all");
    setGroupFilter("all");
    setYearFilter("all");
    setSemesterFilter("all");
  }, [activeTab]);

  const [formValues, setFormValues] = useState({
    room_name: "",
    academic_year: "",
    semester: "" as SemesterType | "",
    group_name: "",
    examId: "",
    classId: "all",
    allClasses: true,
    token: "",
    start_time: "",
    end_time: "",
    duration: 90,
    cheat_limit: 2,
    submit_window: 50,
    max_questions: 0,
    randomize_questions: true,
    room_code: "",
    show_result: true,
    is_exambro: false,
  });

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [roomToDelete, setRoomToDelete] = useState<ExamRoomData | null>(null);
  const [showClassesRoom, setShowClassesRoom] = useState<ExamRoomData | null>(null);

  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    type: "info" | "warning" | "danger" | "success";
    confirmLabel: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: "",
    description: "",
    type: "info",
    confirmLabel: "Konfirmasi",
    onConfirm: () => { }
  });

  const {
    classes: examClasses, subjects, teachers: masterTeachers,
    universalToken, teacherFullAccess, activeAcademicYear, activeSemester,
    managedAcademicYears, managedExamGroups, loading: dataLoading,
    students
  } = useExamData();

  const isLoading = loading || dataLoading || examsLoading;

  const showAlert = (title: string, description: string, type: "success" | "danger" | "warning" | "info" = "info") => {
    if (type === "success" || type === "info") {
      addToast({ type, title, description, duration: 3000 });
      return;
    }
    setConfirmDialog({
      isOpen: true,
      title,
      description,
      type,
      confirmLabel: "OK",
      onConfirm: () => { }
    });
  };

  const [liveBreakdown, setLiveBreakdown] = useState<Record<string, number>>({});
  const [totalOngoing, setTotalOngoing] = useState(0);

  const isOwner = useCallback((room: ExamRoomData) => {
    const is_admin = role === "admin";
    const is_teacher_full = role === "teacher" && teacherFullAccess;
    const room_teacher_id = room.examTeacherId;
    const my_teacher_id = teacherId || user?.id;

    const owner_match = room_teacher_id === my_teacher_id;

    if (is_admin) return true;
    if (is_teacher_full) {
      return owner_match;
    }
    return false;
  }, [role, teacherFullAccess, teacherId, user?.id]);

  const canCreate = role === "admin" || (role === "teacher" && teacherFullAccess);

  const filteredRooms = useMemo(() => {
    return rooms.filter(r => {
      const isCorrectTab = activeTab === "arsip" ? r.status === "archive" : r.status !== "archive";
      if (!isCorrectTab) return false;

      // Jika Guru, hanya tampilkan yang miliknya
      if (role === "teacher") {
        return r.examTeacherId === teacherId;
      }

      // Admin tampilkan semua
      return true;
    });
  }, [rooms, activeTab, role, teacherId]);

  const inspectedRoom = useMemo(() => {
    if (inspectedRoomId) {
      const found = rooms.find(r => r.id === inspectedRoomId);
      if (found) return found;
    }
    return filteredRooms[0] || null;
  }, [inspectedRoomId, rooms, filteredRooms]);

  const selectableRooms = useMemo(() => {
    return filteredRooms.filter(r => isOwner(r));
  }, [filteredRooms, isOwner]);

  const structuredGroupOptions = useMemo(
    () => getStructuredGroupOptions(managedExamGroups),
    [managedExamGroups]
  );

  const availableYears = useMemo(() => {
    const existing: string[] = [];
    filteredRooms.forEach((r) => {
      const resolved = resolveAcademicPeriod(r, managedExamGroups);
      if (resolved.academicYear) existing.push(resolved.academicYear);
    });
    return getAcademicYearOptions(managedAcademicYears, existing, activeAcademicYear);
  }, [filteredRooms, managedExamGroups, managedAcademicYears, activeAcademicYear]);

  const availableExamYears = useMemo(() => {
    const existing: string[] = [];
    exams.forEach((e: any) => {
      const resolved = resolveAcademicPeriod(e, managedExamGroups);
      if (resolved.academicYear) existing.push(resolved.academicYear);
    });
    return getAcademicYearOptions(managedAcademicYears, existing, activeAcademicYear);
  }, [exams, managedExamGroups, managedAcademicYears, activeAcademicYear]);

  // Counter siswa aktif diambil dari agregasi SQL backend (/api/room-stats).
  // Cara lama (getFullList attempts terurut -updated + hitung di browser) rusak
  // di ruang besar: pagination bergeser selama ribuan attempt berubah bersamaan,
  // sehingga snapshot yang kembali tidak lengkap dan angka terlihat reset lalu
  // merangkak naik lagi. Agregasi SQL selalu utuh & konsisten dalam satu query.
  const fetchRoomStats = useCallback(async () => {
    if (!pb) return;
    try {
      const res: any = await pb.send("/api/room-stats", { method: "GET" });
      if (!res || typeof res !== "object") return;
      const allowedRoomIds = new Set(
        (role === "teacher"
          ? rooms.filter(r => r.examTeacherId === teacherId && r.status !== "archive")
          : rooms.filter(r => r.status !== "archive")
        ).map(r => r.id)
      );
      const bd: Record<string, number> = {};
      let total = 0;
      for (const [rid, v] of Object.entries(res)) {
        if (!allowedRoomIds.has(rid)) continue;
        const n = Number((v as any)?.ongoing) || 0;
        if (n > 0) bd[rid] = n;
        total += n;
      }
      setLiveBreakdown(bd);
      setTotalOngoing(total);
    } catch (err) { }
  }, [pb, rooms, role, teacherId]);

  // Fetch awal + polling berkala (setiap 15s saat tab aktif) & saat tab kembali fokus
  useEffect(() => {
    fetchRoomStats();
    if (!pb) return;
    const handleVisibility = () => {
      if (!document.hidden) fetchRoomStats();
    };
    document.addEventListener("visibilitychange", handleVisibility);

    const pollTimer = setInterval(() => {
      if (!document.hidden) fetchRoomStats();
    }, 15000);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      clearInterval(pollTimer);
    };
  }, [pb, fetchRoomStats]);

  // Sync Master Exams for Room creation selection
  useEffect(() => {
    const fetchExams = async () => {
      if (!pb) return;
      try {
        setExamsLoading(true);
        const [loaded, fastCounts] = await Promise.all([
          pb.collection('exams').getFullList({ sort: '-created' }),
          pb.send("/api/exam-question-counts", {}).catch(() => null)
        ]);
        setExams(loaded);

        if (fastCounts && typeof fastCounts === 'object') {
          setExamQuestionCounts(fastCounts);
        } else {
          try {
            const qList = await pb.collection('questions').getFullList({ fields: 'id,examId' });
            const counts: Record<string, number> = {};
            qList.forEach((q: any) => {
              const exId = q.examId || (q as any).examid;
              if (exId) counts[exId] = (counts[exId] || 0) + 1;
            });
            setExamQuestionCounts(counts);
          } catch (qErr) { }
        }
      } catch (e) { } finally {
        setExamsLoading(false);
      }
    };
    fetchExams();
  }, [pb]);

  // Sync Exam Rooms listing with single-request relation expansion
  const fetchRooms = useCallback(async () => {
    if (!pb) return;
    try {
      const loaded = await pb.collection('exam_rooms').getFullList({
        sort: '-created',
        expand: 'examId,examId.teacherId,examId.subjectId',
      });

      const mapped = loaded.map(room => {
        const sId = room.examId || (room as any).examid || (room.expand?.examId as any)?.id || "";
        const examObj = room.expand?.examId || exams.find(e => e.id === sId);
        const eTeacherId = examObj?.teacherId || (examObj as any)?.teacherid || examObj?.expand?.teacherId?.id || "";

        const startTime = room.start_time || (room as any).startTime || "";
        const endTime = room.end_time || (room as any).endTime || "";
        const roomName = room.room_name || (room as any).title || room.title || "";
        const clsId = room.classId || (room as any).classIds || "";
        const isOff = room.isDisabled !== undefined ? room.isDisabled : (room as any).isActive === false;

        const subjectObj = examObj?.expand?.subjectId || subjects.find(s => s.id === (examObj?.subjectId || (examObj as any)?.subjectid));
        const teacherObj = examObj?.expand?.teacherId || masterTeachers.find(t => t.id === eTeacherId);

        const clsData = room.classId || (room as any).classid || (room as any).classIds || (room as any).classids || "";
        let classList: string[] = [];
        if (Array.isArray(clsData)) {
          classList = clsData.map(id => String(id).trim()).filter(id => id && id.toLowerCase() !== "all");
        } else if (typeof clsData === 'string' && clsData.length > 0) {
          classList = clsData.split(",").map(id => id.trim()).filter(id => id && id.toLowerCase() !== "all");
        }

        const isAll = Boolean(
          room.allClasses ||
          (room as any).all_classes ||
          classList.length === 0 ||
          (examClasses.length > 0 && classList.length >= examClasses.length)
        );

        let className = `Semua ${terminology.class}`;
        if (!isAll) {
          const foundNames = classList.map(id => {
            const c = (examClasses || []).find(cl => cl.id === id);
            return c ? c.name : null;
          }).filter(Boolean);

          if (foundNames.length > 0) className = foundNames.join(", ");
          else className = classList.length > 0 ? `ID: ${classList[0].substring(0, 5)}...` : `Semua ${terminology.class}`;
        }

        const { id, ...rest } = room;
        return {
          id,
          ...rest,
          allClasses: isAll,
          all_classes: isAll,
          examId: sId,
          room_name: roomName,
          start_time: startTime,
          end_time: endTime,
          classId: clsId,
          isDisabled: isOff,
          examTitle: examObj?.title || "...",
          subjectName: subjectObj?.name || "N/A",
          teacherName: teacherObj?.name || "N/A",
          examTeacherId: eTeacherId,
          is_mgmp_shared: Boolean(examObj?.is_mgmp_shared),
          className: className,
          max_questions: Number(room.max_questions) || 0,
          randomize_questions: room.randomize_questions !== false,
          is_exambro: room.is_exambro || (room as any).isExambro || false,
          group_name: (room as any).group_name || "",
          academic_year: (room as any).academic_year || "",
          semester: (room as any).semester || "",
          examAcademicYear: (examObj as any)?.academic_year || "",
          examSemester: (examObj as any)?.semester || "",
          examGroupName: (examObj as any)?.group_name || "",
        } as any as ExamRoomData;
      });

      setRooms(mapped);
    } catch (e) {
      console.error("Error fetching rooms:", e);
    } finally {
      setLoading(false);
    }
  }, [subjects, masterTeachers, exams, examClasses, pb, terminology.class]);

  useEffect(() => {
    fetchRooms();

    const handleCopilotUpdate = () => { fetchRooms(); };
    window.addEventListener("exam-rooms-updated", handleCopilotUpdate);

    if (!pb) return () => { window.removeEventListener("exam-rooms-updated", handleCopilotUpdate); };
    const unsubscribe = pb.collection('exam_rooms').subscribe("*", (e) => {
      if (e.action === "create" || e.action === "update") {
        fetchRooms();
      } else if (e.action === "delete") {
        setRooms(prev => prev.filter(r => r.id !== e.record.id));
      }
    });
    return () => {
      unsubscribe.then(unsub => unsub());
    };
  }, [pb, fetchRooms]);


  const formatLocalDateTime = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}`;
  };

  const calculateEndTime = (start: string, durationMin: number) => {
    if (!start) return "";
    const startDate = new Date(start);
    if (isNaN(startDate.getTime())) return "";
    const endDate = new Date(startDate.getTime() + durationMin * 60000);
    return formatLocalDateTime(endDate);
  };

  const handleStartTimeChange = (val: string) => {
    setFormValues(prev => ({ ...prev, start_time: val }));
  };

  const handleDurationChange = (dur: number) => {
    setFormValues(prev => ({ ...prev, duration: dur }));
  };

  const handleSetNow = () => {
    const now = new Date();
    const end = new Date(now.getTime() + formValues.duration * 60 * 1000);
    setFormValues(prev => ({ ...prev, start_time: formatLocalDateTime(now), end_time: formatLocalDateTime(end) }));
  };

  const buildRoomFormValues = (
    room: ExamRoomData,
    overrides: Partial<typeof formValues> = {}
  ) => {
    const resolved = resolveAcademicPeriod(room, managedExamGroups);
    const examFallbackYear = normalizeAcademicYear((room as any).examAcademicYear);
    const examFallbackSem = normalizeSemester((room as any).examSemester);
    const examFallbackGroup = extractStructuredGroup((room as any).examGroupName, managedExamGroups);
    const rawClassIds = Array.isArray(room.classId)
      ? room.classId.join(",")
      : (room.classId || "");
    return {
      room_name: room.room_name || "",
      academic_year: resolved.academicYear || examFallbackYear,
      semester: resolved.semester || examFallbackSem,
      group_name: resolved.structuredGroup || examFallbackGroup,
      examId: room.examId,
      classId: room.allClasses ? "" : rawClassIds,
      allClasses: room.allClasses || false,
      token: room.token || "",
      start_time:
        room.start_time && !isNaN(new Date(room.start_time).getTime())
          ? formatLocalDateTime(new Date(room.start_time))
          : "",
      end_time:
        room.end_time && !isNaN(new Date(room.end_time).getTime())
          ? formatLocalDateTime(new Date(room.end_time))
          : "",
      duration: room.duration,
      cheat_limit: room.cheat_limit,
      submit_window: room.submit_window || 0,
      max_questions: room.max_questions || 0,
      randomize_questions: room.randomize_questions !== false,
      room_code: room.room_code || "",
      show_result: room.show_result !== false,
      is_exambro: room.is_exambro || false,
      ...overrides,
    };
  };

  const resetRoomPickerModalFilters = () => {
    setExamSearch("");
    setExamPickerYearFilter("all");
    setExamPickerSemesterFilter("all");
    setLastSelectedClassIndex(null);
  };

  const handleCreateClick = () => {
    resetRoomPickerModalFilters();
    setDialogMode("create");
    setSelectedRoom(null);
    setDuplicatedSourceRoom(null);
    setFormValues({
      room_name: "",
      academic_year: activeAcademicYear,
      semester: activeSemester,
      group_name: "",
      examId: "",
      classId: "all",
      allClasses: true,
      token: "",
      start_time: "",
      end_time: "",
      duration: 90,
      cheat_limit: 2,
      submit_window: 50,
      max_questions: 0,
      randomize_questions: true,
      room_code: "",
      show_result: true,
      is_exambro: false,
    });
    setIsDialogOpen(true);
  };

  // Salin jadwal, durasi, aturan, periode, & alokasi kelas untuk mapel lain.
  const handleDuplicateParamsClick = (room: ExamRoomData) => {
    resetRoomPickerModalFilters();
    setDialogMode("create");
    setSelectedRoom(null);
    setDuplicatedSourceRoom(room);
    const resolved = resolveAcademicPeriod(room, managedExamGroups);
    setFormValues(
      buildRoomFormValues(room, {
        room_name: "",
        examId: "",
        token: "",
        room_code: "",
        academic_year: resolved.academicYear || activeAcademicYear,
        semester: resolved.semester || activeSemester,
      })
    );
    setIsDialogOpen(true);
  };

  const handleEditClick = (room: ExamRoomData) => {
    resetRoomPickerModalFilters();
    setDialogMode("edit");
    setSelectedRoom(room);
    setDuplicatedSourceRoom(null);
    setFormValues(buildRoomFormValues(room));
    setIsDialogOpen(true);
  };

  const handleToggleDisabled = (room: ExamRoomData) => {
    const isCurrentlyActive = room.isActive !== false;
    setConfirmDialog({
      isOpen: true,
      title: isCurrentlyActive ? "Nonaktifkan Ruangan" : "Aktifkan Ruangan",
      description: isCurrentlyActive
        ? `Apakah Anda yakin ingin menonaktifkan "${room.room_name}"? ${terminology.student} tidak akan bisa masuk atau lanjut mengerjakan.`
        : `Aktifkan "${room.room_name}" sekarang agar ${terminology.student.toLowerCase()} bisa mulai mengerjakan?`,
      type: isCurrentlyActive ? "warning" : "info",
      confirmLabel: isCurrentlyActive ? "Nonaktifkan" : "Aktifkan",
      onConfirm: async () => {
        if (!pb) return;
        try {
          const newIsActive = !isCurrentlyActive;
          await pb.collection('exam_rooms').update(room.id, {
            isActive: newIsActive,
            isDisabled: !newIsActive
          });
          showAlert("Berhasil", `Ruang berhasil ${newIsActive ? "diaktifkan" : "dinonaktifkan"}.`, "success");
        } catch (e) {
          showAlert("Gagal", "Gagal mengubah status.", "danger");
        }
      }
    });
  };

  const handleArchiveRoom = async (room: ExamRoomData) => {
    setConfirmDialog({
      isOpen: true,
      title: "Arsipkan Ruangan",
      description: `Apakah Anda yakin ingin mengarsipkan ruang ujian "${room.room_name || room.examTitle}"?`,
      type: "warning",
      confirmLabel: "Arsipkan",
      onConfirm: async () => {
        if (!pb) return;
        try {
          await pb.collection('exam_rooms').update(room.id, {
            status: "archive",
            isActive: false,
            isDisabled: true
          });
          showAlert("Berhasil", "Ruang diarsipkan.", "success");
        } catch (e) {
          showAlert("Gagal", "Gagal mengarsipkan.", "danger");
        }
      }
    });
  };

  const handleRestoreRoom = async (room: ExamRoomData) => {
    setConfirmDialog({
      isOpen: true,
      title: "Pulihkan Ruangan",
      description: `Apakah Anda yakin ingin memulihkan ruang ujian "${room.room_name || room.examTitle}"?`,
      type: "info",
      confirmLabel: "Pulihkan",
      onConfirm: async () => {
        if (!pb) return;
        try {
          await pb.collection('exam_rooms').update(room.id, {
            status: null,
            isActive: true,
            isDisabled: false
          });
          showAlert("Berhasil", "Ruang dipulihkan.", "success");
        } catch (e) {
          showAlert("Gagal", "Gagal memulihkan.", "danger");
        }
      }
    });
  };

  const handleDeleteClick = (room: ExamRoomData) => {
    setRoomToDelete(room);
    setDeleteDialogOpen(true);
  };

  const [handleConfirmDelete, isDeleting] = useAsyncAction(async () => {
    if (!roomToDelete || !pb) return;
    try {
      await pb.collection('exam_rooms').delete(roomToDelete.id);
      showAlert("Berhasil", "Ruang dihapus.", "success");
      await fetchRooms();
    } catch (e) {
      showAlert("Gagal", "Gagal hapus.", "danger");
    } finally {
      setDeleteDialogOpen(false);
    }
  });

  const handleBatchToggleStatus = (enable: boolean) => {
    if (selectedIds.length === 0) return;
    const actionLabel = enable ? "Aktifkan" : "Nonaktifkan";
    const confirmTitle = `${actionLabel} Ruang Ujian Massal`;
    const confirmDesc = enable
      ? `Aktifkan ${selectedIds.length} ruang ujian terpilih agar ${terminology.student.toLowerCase()} bisa mulai mengerjakan?`
      : `Nonaktifkan ${selectedIds.length} ruang ujian terpilih? ${terminology.student} tidak akan bisa masuk atau lanjut mengerjakan.`;

    setConfirmDialog({
      isOpen: true,
      title: confirmTitle,
      description: confirmDesc,
      type: enable ? "info" : "warning",
      confirmLabel: actionLabel,
      onConfirm: async () => {
        if (!pb) return;
        setBatchProgress({
          isOpen: true,
          total: selectedIds.length,
          current: 0,
          message: `${actionLabel} ruang ujian...`,
          title: `${actionLabel} Ruang Ujian Massal`
        });
        try {
          for (let i = 0; i < selectedIds.length; i++) {
            await pb.collection('exam_rooms').update(selectedIds[i], {
              isActive: enable,
              isDisabled: !enable
            });
            setBatchProgress(prev => ({
              ...prev,
              current: i + 1,
              message: `Memproses (${i + 1}/${selectedIds.length})`
            }));
          }
          showAlert("Berhasil", `${selectedIds.length} ruang ujian berhasil ${enable ? "diaktifkan" : "dinonaktifkan"}.`, "success");
          setSelectedIds([]);
        } catch (e: any) {
          showAlert("Gagal", e.message || `Gagal mengubah status ruang ujian massal.`, "danger");
        } finally {
          setBatchProgress(prev => ({ ...prev, isOpen: false }));
        }
      }
    });
  };

  const handleBatchArchive = () => {
    if (selectedIds.length === 0) return;
    setConfirmDialog({
      isOpen: true,
      title: "Arsipkan Ruangan Massal",
      description: `Apakah Anda yakin ingin mengarsipkan ${selectedIds.length} ruang ujian terpilih?`,
      type: "warning",
      confirmLabel: "Arsipkan",
      onConfirm: async () => {
        if (!pb) return;
        setBatchProgress({
          isOpen: true,
          total: selectedIds.length,
          current: 0,
          message: "Mengarsipkan ruang ujian...",
          title: "Arsipkan Ruang Ujian Massal"
        });
        try {
          for (let i = 0; i < selectedIds.length; i++) {
            await pb.collection('exam_rooms').update(selectedIds[i], {
              status: "archive",
              isActive: false,
              isDisabled: true
            });
            setBatchProgress(prev => ({
              ...prev,
              current: i + 1,
              message: `Mengarsipkan (${i + 1}/${selectedIds.length})`
            }));
          }
          showAlert("Berhasil", `${selectedIds.length} ruang ujian berhasil diarsipkan.`, "success");
          setSelectedIds([]);
        } catch (e: any) {
          showAlert("Gagal", e.message || "Gagal mengarsipkan massal.", "danger");
        } finally {
          setBatchProgress(prev => ({ ...prev, isOpen: false }));
        }
      }
    });
  };

  const handleBatchRestore = () => {
    if (selectedIds.length === 0) return;
    setConfirmDialog({
      isOpen: true,
      title: "Pulihkan Ruangan Massal",
      description: `Apakah Anda yakin ingin memulihkan ${selectedIds.length} ruang ujian terpilih?`,
      type: "info",
      confirmLabel: "Pulihkan",
      onConfirm: async () => {
        if (!pb) return;
        setBatchProgress({
          isOpen: true,
          total: selectedIds.length,
          current: 0,
          message: "Memulihkan ruang ujian...",
          title: "Pulihkan Ruang Ujian Massal"
        });
        try {
          for (let i = 0; i < selectedIds.length; i++) {
            await pb.collection('exam_rooms').update(selectedIds[i], {
              status: null,
              isActive: true,
              isDisabled: false
            });
            setBatchProgress(prev => ({
              ...prev,
              current: i + 1,
              message: `Memulihkan (${i + 1}/${selectedIds.length})`
            }));
          }
          showAlert("Berhasil", `${selectedIds.length} ruang ujian berhasil dipulihkan.`, "success");
          setSelectedIds([]);
        } catch (e: any) {
          showAlert("Gagal", e.message || "Gagal memulihkan massal.", "danger");
        } finally {
          setBatchProgress(prev => ({ ...prev, isOpen: false }));
        }
      }
    });
  };

  const handleBatchDelete = () => {
    if (selectedIds.length === 0) return;
    setConfirmDialog({
      isOpen: true,
      title: "Hapus Ruangan Massal",
      description: `Hapus PERMANEN ${selectedIds.length} ruang ujian terpilih? Tindakan ini TIDAK DAPAT dikembalikan!`,
      type: "danger",
      confirmLabel: "Hapus",
      onConfirm: async () => {
        if (!pb) return;
        setBatchProgress({
          isOpen: true,
          total: selectedIds.length,
          current: 0,
          message: "Menghapus ruang ujian...",
          title: "Hapus Ruang Ujian Massal"
        });
        try {
          for (let i = 0; i < selectedIds.length; i++) {
            try {
              await pb.collection('exam_rooms').delete(selectedIds[i]);
            } catch (err) {
              console.error(`Gagal menghapus ruang ujian ${selectedIds[i]}:`, err);
            }
            setBatchProgress(prev => ({
              ...prev,
              current: i + 1,
              message: `Menghapus (${i + 1}/${selectedIds.length})`
            }));
          }
          showAlert("Berhasil", `${selectedIds.length} ruang ujian berhasil dihapus permanen.`, "success");
          setSelectedIds([]);
        } catch (e: any) {
          showAlert("Gagal", e.message || "Gagal menghapus massal.", "danger");
        } finally {
          setBatchProgress(prev => ({ ...prev, isOpen: false }));
        }
      }
    });
  };

  const openBatchPeriodModal = () => {
    const selectedRows = rooms.filter((r) => selectedIds.includes(r.id));
    const resolvedList = selectedRows.map((r) => resolveAcademicPeriod(r, managedExamGroups));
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
      title: "Atur Periode & Group Ruang Ujian"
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
        await pb.collection('exam_rooms').update(id, updatePayload);
        updatedMap[id] = {
          academic_year: cleanedYear,
          semester: cleanedSemester,
          ...(keepGroup ? {} : { group_name: cleanedGroup }),
        };
        setBatchProgress(prev => ({
          ...prev,
          current: i + 1,
          message: `Memperbarui ruang ujian (${i + 1}/${selectedIds.length})`
        }));
      }

      setRooms(prev => prev.map(r => (updatedMap[r.id] ? { ...r, ...updatedMap[r.id] } : r)));
      showAlert(
        "Berhasil",
        mode === "clear"
          ? `${selectedIds.length} ruang ujian berhasil dikosongkan periode dan group-nya.`
          : `${selectedIds.length} ruang ujian berhasil diperbarui periode dan group-nya.`,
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

  const openBatchRulesModal = () => {
    const selectedRows = rooms.filter((r) => selectedIds.includes(r.id));
    const durations = Array.from(new Set(selectedRows.map((r) => Number(r.duration) || 0).filter((d) => d > 0)));
    const submitWindows = Array.from(new Set(selectedRows.map((r) => Number(r.submit_window) || 0)));
    const cheatLimits = Array.from(new Set(selectedRows.map((r) => Number(r.cheat_limit) || 0)));

    const startStrings = Array.from(
      new Set(
        selectedRows
          .map((r) => (r.start_time && !isNaN(new Date(r.start_time).getTime()) ? formatLocalDateTime(new Date(r.start_time)) : ""))
          .filter(Boolean)
      )
    );
    const endStrings = Array.from(
      new Set(
        selectedRows
          .map((r) => (r.end_time && !isNaN(new Date(r.end_time).getTime()) ? formatLocalDateTime(new Date(r.end_time)) : ""))
          .filter(Boolean)
      )
    );

    const now = new Date();
    const defaultDuration = durations.length === 1 ? durations[0] : (durations[0] || 90);
    const defaultEnd = new Date(now.getTime() + Math.max(60, defaultDuration) * 60000);

    setBatchStartTime(startStrings.length === 1 ? startStrings[0] : formatLocalDateTime(now));
    setBatchEndTime(endStrings.length === 1 ? endStrings[0] : formatLocalDateTime(defaultEnd));

    setBatchDuration(defaultDuration);
    setBatchMixedDurations(durations.length > 1 ? durations : []);

    setBatchSubmitWindow(submitWindows.length === 1 ? submitWindows[0] : 0);
    setBatchMixedSubmitWindows(submitWindows.length > 1 ? submitWindows : []);

    setBatchCheatLimit(cheatLimits.length === 1 ? cheatLimits[0] : (cheatLimits[0] ?? 2));
    setBatchMixedCheatLimits(cheatLimits.length > 1 ? cheatLimits : []);

    const hasOff =
      activeTab === "arsip" ||
      selectedRows.some((r) => r.status === "archive" || r.isDisabled === true || r.isActive === false);
    setBatchHasInactiveOrArchived(hasOff);
    setBatchActivateRooms(hasOff);

    setBatchUpdateSchedule(true);
    setBatchUpdateDuration(false);
    setBatchUpdateSubmitWindow(false);
    setBatchUpdateCheatLimit(false);
    setBatchRulesDialogOpen(true);
  };

  const applyBatchSchedulePreset = (preset: "2h" | "1700" | "2359" | "duration") => {
    const now = new Date();
    if (preset === "duration") {
      const baseStart = batchStartTime && !isNaN(new Date(batchStartTime).getTime()) ? new Date(batchStartTime) : now;
      const mins = Math.max(1, Number(batchDuration) || 90);
      setBatchStartTime(formatLocalDateTime(baseStart));
      setBatchEndTime(formatLocalDateTime(new Date(baseStart.getTime() + mins * 60000)));
      return;
    }

    setBatchStartTime(formatLocalDateTime(now));
    if (preset === "2h") {
      setBatchEndTime(formatLocalDateTime(new Date(now.getTime() + 120 * 60000)));
    } else if (preset === "1700") {
      const end = new Date(now);
      end.setHours(17, 0, 0, 0);
      if (end.getTime() <= now.getTime()) end.setDate(end.getDate() + 1);
      setBatchEndTime(formatLocalDateTime(end));
    } else {
      const end = new Date(now);
      end.setHours(23, 59, 0, 0);
      if (end.getTime() <= now.getTime()) end.setDate(end.getDate() + 1);
      setBatchEndTime(formatLocalDateTime(end));
    }
  };

  const handleApplyBatchRules = async () => {
    if (selectedIds.length === 0 || !pb) return;

    const hasAnyAction =
      batchUpdateSchedule ||
      batchUpdateDuration ||
      batchUpdateSubmitWindow ||
      batchUpdateCheatLimit ||
      batchActivateRooms;

    if (!hasAnyAction) {
      showAlert("Peringatan", "Pilih minimal satu pengaturan yang ingin diperbarui.", "warning");
      return;
    }

    if (batchUpdateSchedule) {
      const startMs = new Date(batchStartTime).getTime();
      const endMs = new Date(batchEndTime).getTime();
      if (!batchStartTime || !batchEndTime || isNaN(startMs) || isNaN(endMs)) {
        showAlert("Gagal", "Waktu mulai dan waktu berakhir harus diisi dengan format yang valid.", "danger");
        return;
      }
      if (endMs <= startMs) {
        showAlert("Gagal", "Waktu berakhir harus lebih lambat daripada waktu mulai.", "danger");
        return;
      }
    }

    if (batchUpdateDuration && (!batchDuration || batchDuration < 1)) {
      showAlert("Gagal", "Durasi ujian minimal 1 menit.", "danger");
      return;
    }

    if (batchUpdateSubmitWindow && batchSubmitWindow < 0) {
      showAlert("Gagal", "Menit kumpul dibuka tidak boleh bernilai negatif.", "danger");
      return;
    }

    if (batchUpdateCheatLimit && batchCheatLimit < 0) {
      showAlert("Gagal", "Toleransi cheat tidak boleh bernilai negatif.", "danger");
      return;
    }

    const updatePayload: Record<string, any> = {};
    const localPatch: Partial<ExamRoomData> = {};

    if (batchUpdateSchedule) {
      const startIso = new Date(batchStartTime).toISOString();
      const endIso = new Date(batchEndTime).toISOString();
      updatePayload.startTime = startIso;
      updatePayload.start_time = startIso;
      updatePayload.endTime = endIso;
      updatePayload.end_time = endIso;
      localPatch.start_time = startIso;
      localPatch.end_time = endIso;
    }

    if (batchUpdateDuration) {
      const dur = Math.max(1, Number(batchDuration));
      updatePayload.duration = dur;
      localPatch.duration = dur;
    }

    if (batchUpdateSubmitWindow) {
      const sw = Math.max(0, Number(batchSubmitWindow) || 0);
      updatePayload.submit_window = sw;
      localPatch.submit_window = sw;
    }

    if (batchUpdateCheatLimit) {
      const cl = Math.max(0, Number(batchCheatLimit) || 0);
      updatePayload.cheat_limit = cl;
      localPatch.cheat_limit = cl;
    }

    if (batchActivateRooms) {
      updatePayload.isActive = true;
      updatePayload.isDisabled = false;
      updatePayload.status = "active";
      localPatch.isActive = true;
      localPatch.isDisabled = false;
      localPatch.status = "active";
    }

    setBatchRulesDialogOpen(false);
    setBatchProgress({
      isOpen: true,
      total: selectedIds.length,
      current: 0,
      message: "Memperbarui jadwal dan aturan ruang ujian...",
      title: "Atur Jadwal & Aturan Massal",
    });

    try {
      for (let i = 0; i < selectedIds.length; i++) {
        await pb.collection("exam_rooms").update(selectedIds[i], updatePayload);
        setBatchProgress((prev) => ({
          ...prev,
          current: i + 1,
          message: `Memperbarui ruang ujian (${i + 1}/${selectedIds.length})`,
        }));
      }

      if (batchActivateRooms && activeTab === "arsip") {
        await fetchRooms();
      } else {
        setRooms((prev) =>
          prev.map((r) => (selectedIds.includes(r.id) ? { ...r, ...localPatch } : r))
        );
      }

      const activeParts: string[] = [];
      if (batchUpdateSchedule) activeParts.push("jadwal");
      if (batchUpdateDuration) activeParts.push("durasi");
      if (batchUpdateSubmitWindow) activeParts.push("kumpul ke");
      if (batchUpdateCheatLimit) activeParts.push("toleransi cheat");
      if (batchActivateRooms) activeParts.push("status aktif");

      showAlert(
        "Berhasil",
        `${selectedIds.length} ruang ujian berhasil diperbarui (${activeParts.join(", ")}).`,
        "success"
      );
      setSelectedIds([]);
    } catch (e: any) {
      showAlert("Gagal", e.message || "Gagal memperbarui jadwal dan aturan massal.", "danger");
    } finally {
      setBatchProgress((prev) => ({ ...prev, isOpen: false }));
    }
  };

  const [handleSubmit, isSubmitting] = useAsyncAction(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formValues.examId) {
      showAlert("Gagal", "Pilih bank soal terlebih dahulu.", "danger");
      return;
    }

    const finalClassIds = formValues.allClasses
      ? (examClasses || []).map(c => c.id)
      : formValues.classId.split(",").filter(Boolean);

    const data = {
      title: formValues.room_name,
      room_name: formValues.room_name,
      academic_year: normalizeAcademicYear(formValues.academic_year),
      semester: normalizeSemester(formValues.semester),
      group_name: (formValues.group_name || "").trim(),
      examId: formValues.examId,
      startTime: new Date(formValues.start_time).toISOString(),
      start_time: new Date(formValues.start_time).toISOString(),
      endTime: new Date(formValues.end_time).toISOString(),
      end_time: new Date(formValues.end_time).toISOString(),
      classIds: finalClassIds,
      classId: finalClassIds,
      allClasses: formValues.allClasses,
      all_classes: formValues.allClasses,
      duration: Number(formValues.duration),
      cheat_limit: Number(formValues.cheat_limit),
      submit_window: Number(formValues.submit_window),
      max_questions: Number(formValues.max_questions) || 0,
      randomize_questions: formValues.randomize_questions !== false,
      room_code: formValues.room_code,
      show_result: formValues.show_result,
      is_exambro: formValues.is_exambro,
      isActive: true,
      status: "active",
      isDisabled: false
    };

    if (!pb) return;

    try {
      if (dialogMode === "edit" && selectedRoom) {
        await pb.collection('exam_rooms').update(selectedRoom.id, data);
      } else {
        await pb.collection('exam_rooms').create(data);
      }
      setIsDialogOpen(false);
      setDuplicatedSourceRoom(null);
      await fetchRooms();
      showAlert("Berhasil", "Data berhasil disimpan.", "success");
    } catch (e) {
      console.error("Save error:", e);
      showAlert("Gagal", "Gagal simpan.", "danger");
    }
  });

  const handleQuestionsClick = useCallback((room: ExamRoomData) => {
    const eId = room.examId || (room as any).examid || (room as any).expand?.examId?.id;
    if (!eId) {
      showAlert("Peringatan", "Ruang ujian ini belum terhubung dengan bank soal.", "warning");
      return;
    }
    sessionStorage.setItem("activeQuestionsExamId", eId);
    navigate(`/admin/bank-soal/questions`);
  }, [navigate, showAlert]);

  const handleMonitorClick = (room: ExamRoomData) => {
    sessionStorage.setItem("activeMonitoringRoomId", room.id);
    navigate(`/admin/monitoring?roomId=${room.id}`);
  };

  const isRoomActive = selectedRoom ? (
    (liveBreakdown[selectedRoom.id] || 0) > 0 ||
    (Date.now() >= new Date(selectedRoom.start_time).getTime() && Date.now() <= new Date(selectedRoom.end_time).getTime())
  ) : false;
  const isEditRestricted = dialogMode === "edit" && isRoomActive;
  const filteredExams = useMemo(() => {
    const q = examSearch.trim().toLowerCase();
    return exams
      .filter((e) => e.status !== "archive") // Sembunyikan bank soal yang diarsipkan
      .filter((e) => role === "admin" || e.teacherId === teacherId || e.id === formValues.examId)
      .filter((e) => matchesPeriodAndGroupFilter(e, examPickerYearFilter, examPickerSemesterFilter, "all", managedExamGroups))
      .filter((e) => {
        if (!q) return true;
        const subjectName = subjects.find((s: any) => s.id === (e.subjectId || e.subjectid))?.name || "";
        const teacherName = masterTeachers.find((t: any) => t.id === (e.teacherId || e.teacherid))?.name || "";
        const resolved = resolveAcademicPeriod(e, managedExamGroups);
        return [
          e.title,
          subjectName,
          teacherName,
          resolved.academicYear,
          resolved.semester,
          resolved.structuredGroup,
        ].some((v) => String(v || "").toLowerCase().includes(q));
      });
  }, [examSearch, examPickerYearFilter, examPickerSemesterFilter, exams, role, teacherId, subjects, masterTeachers, formValues.examId, managedExamGroups]);

  const visibleExamOptions = useMemo(() => {
    const selected = exams.find((e) => e.id === formValues.examId);
    const list = [...filteredExams];
    if (selected && !list.some((e) => e.id === selected.id)) list.unshift(selected);
    // Move selected to top
    if (selected) {
      const idx = list.findIndex((e) => e.id === selected.id);
      if (idx > 0) {
        list.splice(idx, 1);
        list.unshift(selected);
      }
    }
    return list;
  }, [filteredExams, exams, formValues.examId]);

  const sortedClasses = useMemo(() => [...examClasses].sort((a: any, b: any) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { numeric: true })), [examClasses]);

  const handleClassToggle = (classId: string, checked: boolean, shiftKey: boolean) => {
    const idx = sortedClasses.findIndex((c: any) => c.id === classId);
    let current = formValues.classId ? formValues.classId.split(",").filter(Boolean) : [];

    if (shiftKey && lastSelectedClassIndex !== null && idx !== -1) {
      const [start, end] = [lastSelectedClassIndex, idx].sort((a, b) => a - b);
      const rangeIds = sortedClasses.slice(start, end + 1).map((c: any) => c.id);
      current = checked
        ? Array.from(new Set([...current, ...rangeIds]))
        : current.filter((id) => !rangeIds.includes(id));
    } else if (checked) {
      current = Array.from(new Set([...current, classId]));
    } else {
      current = current.filter((id) => id !== classId);
    }

    setLastSelectedClassIndex(idx === -1 ? null : idx);
    setFormValues({ ...formValues, classId: current.join(",") });
  };

  const [isExporting, setIsExporting] = useState(false);
  const handleExportZip = async (customRooms?: ExamRoomData[]) => {
    const isArchive = activeTab === "arsip";
    const targetRooms = customRooms || filteredRooms;
    if (targetRooms.length === 0) {
      showAlert("Info", `Tidak ada ruang ujian ${isArchive ? "arsip" : "aktif"} untuk diexport.`, "info");
      return;
    }
    setIsExporting(true);
    try {
      const dateStr = new Date().toISOString().split('T')[0];
      const customFilename = customRooms
        ? `Rekap_${customRooms.length}_Ruang_Terpilih_${dateStr}.zip`
        : isArchive
          ? `Rekap_Semua_Ruang_Arsip_${dateStr}.zip`
          : `Rekap_Semua_Ruang_Aktif_${dateStr}.zip`;

      await exportActiveRoomsToZip({
        rooms: targetRooms,
        students,
        examClasses,
        pb,
        terminology,
        filename: customFilename
      });
      addToast({ title: "Ekspor Berhasil", description: `File ZIP berisi rekap ujian berhasil diunduh.`, type: "success" });
    } catch (e: any) {
      console.error("Gagal export ZIP ruang:", e);
      showAlert("Gagal", `Gagal mengekspor data ke ZIP: ${e?.message || "Terjadi kesalahan"}`, "danger");
    } finally {
      setIsExporting(false);
    }
  };

  // ── Status Filter Counts & Dynamic Display Data ──
  const statusCounts = useMemo(() => {
    const counts = { all: filteredRooms.length, ongoing: 0, waiting: 0, finished: 0, disabled: 0 };
    const now = Date.now();
    filteredRooms.forEach(r => {
      if (r.isDisabled) {
        counts.disabled++;
        return;
      }
      const start = new Date(r.start_time).getTime();
      const end = new Date(r.end_time).getTime();
      if (now >= start && now <= end) {
        counts.ongoing++;
      } else if (now < start) {
        counts.waiting++;
      } else {
        counts.finished++;
      }
    });
    return counts;
  }, [filteredRooms]);

  const displayRooms = useMemo(() => {
    let list = filteredRooms;

    if (statusFilter !== "all") {
      const now = Date.now();
      list = list.filter(r => {
        if (statusFilter === "disabled") return r.isDisabled;
        if (r.isDisabled) return false;
        const start = new Date(r.start_time).getTime();
        const end = new Date(r.end_time).getTime();
        if (statusFilter === "ongoing") return now >= start && now <= end;
        if (statusFilter === "waiting") return now < start;
        if (statusFilter === "finished") return now > end;
        return true;
      });
    }

    list = list.filter((r) => matchesPeriodAndGroupFilter(r, yearFilter, semesterFilter, groupFilter, managedExamGroups));

    const q = tableSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(r => {
        const roomName = String(r.room_name || r.examTitle || "").toLowerCase();
        const teacherName = String(r.teacherName || "").toLowerCase();
        const subjectName = String(r.subjectName || "").toLowerCase();
        const className = String(r.className || "").toLowerCase();
        const roomCode = String(r.room_code || "").toLowerCase();
        const token = String(r.token || "").toLowerCase();
        const examTitle = String(r.examTitle || "").toLowerCase();
        const resolved = resolveAcademicPeriod(r, managedExamGroups);
        const groupName = resolved.structuredGroup.toLowerCase();
        const yearStr = resolved.academicYear.toLowerCase();
        const semStr = resolved.semester.toLowerCase();
        return (
          roomName.includes(q) ||
          teacherName.includes(q) ||
          subjectName.includes(q) ||
          className.includes(q) ||
          roomCode.includes(q) ||
          token.includes(q) ||
          examTitle.includes(q) ||
          groupName.includes(q) ||
          yearStr.includes(q) ||
          semStr.includes(q)
        );
      });
    }

    return list;
  }, [filteredRooms, statusFilter, yearFilter, semesterFilter, groupFilter, tableSearch, managedExamGroups]);

  // ── Helper: Hitung status, jadwal & kelas ruang ujian ──
  const getRoomScheduleMeta = (room: ExamRoomData) => {
    const s = new Date(room.start_time);
    const e = new Date(room.end_time);
    const valid = !isNaN(s.getTime()) && !isNaN(e.getTime());
    const sDate = valid ? s.toLocaleDateString("id-ID", { day: "2-digit", month: "short" }) : "--";
    const eDate = valid ? e.toLocaleDateString("id-ID", { day: "2-digit", month: "short" }) : "--";
    const sTime = valid ? `${s.getHours().toString().padStart(2, "0")}:${s.getMinutes().toString().padStart(2, "0")}` : "--:--";
    const eTime = valid ? `${e.getHours().toString().padStart(2, "0")}:${e.getMinutes().toString().padStart(2, "0")}` : "--:--";

    const dateText = sDate === eDate ? `${sDate}, ${sTime}–${eTime}` : `${sDate} ${sTime}–${eDate} ${eTime}`;
    const activeStudents = liveBreakdown[room.id] || 0;

    const now = Date.now();
    const start = s.getTime();
    const end = e.getTime();

    let label = "Berjalan";
    let badgeStyle = "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30";
    let dot: React.ReactNode = <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse mr-1" />;

    if (room.status === "archive") {
      label = "Arsip";
      badgeStyle = "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border-neutral-200 dark:border-neutral-700";
      dot = null;
    } else if (room.isDisabled) {
      label = "Nonaktif";
      badgeStyle = "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20";
      dot = null;
    } else if (now < start) {
      label = "Menunggu";
      badgeStyle = "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/20";
      dot = null;
    } else if (now > end) {
      label = "Selesai";
      badgeStyle = "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border-neutral-200 dark:border-neutral-700";
      dot = null;
    }

    const isAll = Boolean(
      room.allClasses ||
      (room as any).all_classes ||
      room.className === `Semua ${terminology.class}` ||
      room.className?.toLowerCase()?.includes("semua")
    );

    const classList = isAll
      ? (examClasses || []).map(c => c.name)
      : (room.className || "")
        .split(", ")
        .map(s => s.trim())
        .filter(s => s && !s.toLowerCase().startsWith("semua"));

    const totalCount = isAll ? (examClasses.length || classList.length) : classList.length;

    const classLabel = totalCount > 0
      ? `${totalCount} ${terminology.class}`
      : `Tanpa ${terminology.class}`;

    return {
      dateText,
      activeStudents,
      label,
      badgeStyle,
      dot,
      isAll,
      totalCount,
      classList,
      classLabel,
    };
  };

  // ── Neon Table Columns Definition ──
  const neonColumns: NeonTableColumn<ExamRoomData>[] = useMemo(() => [
    {
      key: "room_name",
      header: "Ruang Ujian",
      className: "w-auto min-w-0",
      headerClassName: "w-auto min-w-0 whitespace-nowrap",
      render: (room) => {
        const meta = getRoomScheduleMeta(room);

        return (
          <div className="flex flex-col gap-1 min-w-0 py-0.5">
            {/* Baris 1: Nama Ruang + Status (Mobile) + Kiosk + Live */}
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              <span
                className="text-[13px] font-bold tracking-tight text-neutral-900 dark:text-neutral-100 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors truncate max-w-[200px] sm:max-w-[280px]"
                title={room.room_name || room.examTitle || "Tanpa Nama"}
              >
                {room.room_name || room.examTitle || "Tanpa Nama"}
              </span>

              <AcademicPeriodBadges record={room} managedGroups={managedExamGroups} compact />

              {/* Status Pill on Mobile */}
              <span
                className={cn(
                  "md:hidden inline-flex items-center px-1.5 py-0.2 rounded-full text-[10px] font-semibold border shrink-0",
                  meta.badgeStyle
                )}
              >
                {meta.dot}
                {meta.label}
              </span>

              {room.is_exambro && (
                <span
                  className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[9px] font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 shrink-0"
                  title="Wajib Kiosk Exambro"
                >
                  <ShieldAlert className="h-2.5 w-2.5" />
                  <span>Kiosk</span>
                </span>
              )}

              {/* Live Badge on Mobile */}
              {meta.activeStudents > 0 && (
                <span className="md:hidden inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 animate-pulse shrink-0">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  {meta.activeStudents} live
                </span>
              )}
            </div>

            {/* Baris 2: Mapel • Pengampu (Hover tooltip info bank soal + klik untuk lari ke butir soal) */}
            <div className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400 min-w-0">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleQuestionsClick(room);
                    }}
                    className="inline-flex items-center gap-1.5 min-w-0 text-left hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors group/mapel cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-emerald-500 rounded px-1 -ml-1 py-0.5"
                    title="Klik untuk membuka bank soal"
                  >
                    <span className="font-medium text-neutral-700 dark:text-neutral-300 group-hover/mapel:text-emerald-600 dark:group-hover/mapel:text-emerald-400 group-hover/mapel:underline truncate">
                      {room.subjectName || "Semua Mapel"}
                    </span>
                    {room.teacherName && (
                      <>
                        <span className="text-neutral-300 dark:text-neutral-700 shrink-0">•</span>
                        <span className="truncate text-neutral-500 dark:text-neutral-400 group-hover/mapel:text-emerald-600 dark:group-hover/mapel:text-emerald-400">
                          {room.teacherName}
                        </span>
                      </>
                    )}
                    <ExternalLink className="h-2.5 w-2.5 opacity-0 group-hover/mapel:opacity-100 transition-opacity text-emerald-500 shrink-0" />
                  </button>
                </TooltipTrigger>
                <TooltipContent
                  side="top"
                  align="start"
                  sideOffset={6}
                  className="z-50 p-3 rounded-xl bg-neutral-900/95 dark:bg-[#111214]/95 text-white backdrop-blur-md border border-neutral-700/80 dark:border-neutral-800 shadow-2xl max-w-sm animate-in fade-in-0 zoom-in-95 pointer-events-none"
                >
                  <div className="flex items-center justify-between gap-3 pb-2 mb-2 border-b border-neutral-800 text-[11px] font-bold tracking-tight">
                    <span className="text-neutral-300 flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-emerald-400" />
                      Paket Bank Soal Terhubung
                    </span>
                    {(room.group_name || room.examGroupName) && (
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        {room.group_name || room.examGroupName}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1 text-xs">
                    <div className="font-semibold text-white leading-snug">
                      {room.examTitle || "Tanpa Judul Bank Soal"}
                    </div>
                    <div className="text-[11px] text-neutral-400 flex items-center gap-1.5">
                      <span>Mapel: <strong className="text-neutral-200">{room.subjectName || "-"}</strong></span>
                      <span>•</span>
                      <span>Guru: <strong className="text-neutral-200">{room.teacherName || "-"}</strong></span>
                    </div>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-neutral-800 text-[10px] text-emerald-400 flex items-center gap-1 font-medium">
                    <ExternalLink className="w-3 h-3" />
                    <span>Klik untuk membuka & kelola butir soal</span>
                  </div>
                </TooltipContent>
              </Tooltip>
            </div>

            {/* Jadwal on Mobile */}
            <div className="md:hidden flex items-center gap-1.5 text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
              <Clock className="h-3 w-3 text-neutral-400 shrink-0" />
              <span>{meta.dateText}</span>
              <span className="px-1 py-0.2 rounded text-[10px] bg-neutral-100 dark:bg-neutral-800 text-neutral-500 border border-neutral-200/60 dark:border-neutral-750 shrink-0">
                {room.duration}m
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: "schedule",
      header: "Jadwal & Kelas",
      className: "hidden md:table-cell md:w-[36%] md:min-w-[170px]",
      headerClassName: "hidden md:table-cell md:w-[36%] md:min-w-[170px] whitespace-nowrap",
      render: (room) => {
        const meta = getRoomScheduleMeta(room);
        const classList = meta.classList;

        return (
          <div className="flex flex-col gap-1 min-w-0 py-0.5">
            {/* Baris 1: Status Pill + Kelas Pill + Live Status */}
            <div className="flex items-center gap-1.5 flex-nowrap min-w-0">
              <span
                className={cn(
                  "inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold border shrink-0",
                  meta.badgeStyle
                )}
              >
                {meta.dot}
                {meta.label}
              </span>

              {/* Kelas dengan Radix Tooltip Hover Popover (Desktop) */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={(e) => {
                      if (!meta.isAll && classList.length > 2) {
                        e.stopPropagation();
                        setShowClassesRoom(room);
                      }
                    }}
                    className={cn(
                      "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer shrink-0 focus:outline-none focus:ring-1 focus:ring-emerald-500/40",
                      meta.totalCount > 0
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25 hover:bg-emerald-500/20 hover:border-emerald-500/40"
                        : "bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700 hover:border-emerald-500/50 hover:text-emerald-600 dark:hover:text-emerald-400"
                    )}
                  >
                    <Users className="h-2.5 w-2.5 opacity-70" />
                    <span>{meta.classLabel}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent
                  side="top"
                  align="center"
                  sideOffset={6}
                  className="z-50 p-3 rounded-xl bg-neutral-900/95 dark:bg-[#111214]/95 text-white backdrop-blur-md border border-neutral-700/80 dark:border-neutral-800 shadow-2xl max-w-xs animate-in fade-in-0 zoom-in-95 pointer-events-none"
                >
                  <div className="flex items-center justify-between gap-3 pb-2 mb-2 border-b border-neutral-800 dark:border-neutral-800 text-[11px] font-bold tracking-tight">
                    <span className="text-neutral-300 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-emerald-400" />
                      Daftar {terminology.class} Terdaftar
                    </span>
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                      {meta.isAll ? `Semua (${examClasses.length || classList.length})` : `${classList.length} ${terminology.class}`}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto pr-1">
                    {meta.isAll ? (
                      <div className="space-y-1.5 w-full">
                        <p className="text-[11px] text-neutral-400 leading-relaxed">
                          Semua {examClasses.length || classList.length} {terminology.class.toLowerCase()} aktif dapat mengakses ujian ini:
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {classList.slice(0, 15).map((clsName, idx) => (
                            <span
                              key={idx}
                              className="px-1.5 py-0.5 rounded bg-white/10 dark:bg-neutral-800 text-emerald-300 text-[10px] font-medium border border-neutral-700/60"
                            >
                              {clsName}
                            </span>
                          ))}
                          {classList.length > 15 && (
                            <span className="text-[10px] text-neutral-400 self-center">
                              +{classList.length - 15} lainnya
                            </span>
                          )}
                        </div>
                      </div>
                    ) : classList.length > 0 ? (
                      classList.map((clsName, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded-md bg-white/10 dark:bg-neutral-800 text-emerald-300 border border-neutral-700/70 text-[11px] font-medium"
                        >
                          {clsName}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-neutral-400">Belum ada kelas dipilih</span>
                    )}
                  </div>

                  {!meta.isAll && classList.length > 2 && (
                    <div className="mt-2 pt-1.5 border-t border-neutral-800 text-[10px] text-neutral-400 text-center">
                      Klik tombol untuk melihat detail kelas
                    </div>
                  )}
                </TooltipContent>
              </Tooltip>

              {meta.activeStudents > 0 && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 animate-pulse shrink-0">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  {meta.activeStudents} live
                </span>
              )}
            </div>

            {/* Baris 2: Waktu Compact & Durasi */}
            <div className="flex items-center gap-1.5 text-[11px] font-mono text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
              <Clock className="h-3 w-3 text-neutral-400 shrink-0" />
              <span>{meta.dateText}</span>
              <span className="px-1 py-0.2 rounded text-[10px] bg-neutral-100 dark:bg-neutral-800 text-neutral-500 border border-neutral-200/60 dark:border-neutral-750 shrink-0">
                {room.duration}m
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: "actions",
      header: "Aksi",
      className: "w-[88px] sm:w-[124px] text-right shrink-0 whitespace-nowrap",
      headerClassName: "w-[88px] sm:w-[124px] text-right shrink-0 whitespace-nowrap",
      align: "right",
      render: (room) => {
        const owner = isOwner(room);
        return (
          <div
            className="flex justify-end items-center gap-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 1. Quick Action Utama: Monitor Live CBT */}
            <button
              type="button"
              className="h-8 w-8 rounded-lg flex items-center justify-center bg-white dark:bg-neutral-850 border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors shadow-2xs cursor-pointer shrink-0"
              onClick={() => handleMonitorClick(room)}
              title="Monitor Realtime CBT"
            >
              <Search className="h-4 w-4" />
            </button>

            {/* 2. Quick Action Kedua: Penilaian & Rekap Nilai (Tampil di sm+) */}
            <button
              type="button"
              className="hidden sm:flex h-8 w-8 rounded-lg items-center justify-center bg-white dark:bg-neutral-850 border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors shadow-2xs cursor-pointer shrink-0"
              onClick={() => navigate(`/admin/penilaian?roomId=${room.id}`)}
              title="Penilaian & Rekap Nilai"
            >
              <CheckSquare className="h-4 w-4" />
            </button>

            {/* 3. Dropdown Menu Seragam (Aksi lainnya terpadu di dalam dropdown - UKURAN SAMA PERSIS) */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="h-8 w-8 rounded-lg flex items-center justify-center bg-white dark:bg-neutral-850 border border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors shadow-2xs cursor-pointer shrink-0"
                  title="Menu Aksi Lainnya"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 p-1 rounded-xl shadow-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 z-[100]">
                {/* 0. Monitor (Tampil di layar mobile saat tombol quick monitor tersembunyi) */}
                <DropdownMenuItem
                  onClick={() => handleMonitorClick(room)}
                  className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg sm:hidden text-neutral-700 dark:text-neutral-300 focus:bg-neutral-100 dark:focus:bg-neutral-800"
                >
                  <Search className="h-3.5 w-3.5 text-neutral-400 dark:text-neutral-500 shrink-0" />
                  <span>Monitor</span>
                </DropdownMenuItem>

                {/* 1. Bank Soal */}
                <DropdownMenuItem
                  onClick={() => handleQuestionsClick(room)}
                  className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-neutral-700 dark:text-neutral-300 focus:bg-neutral-100 dark:focus:bg-neutral-800"
                >
                  <BookOpen className="h-3.5 w-3.5 text-neutral-400 dark:text-neutral-500 shrink-0" />
                  <span>Bank Soal</span>
                </DropdownMenuItem>

                {/* 2. Penilaian */}
                <DropdownMenuItem
                  onClick={() => navigate(`/admin/penilaian?roomId=${room.id}`)}
                  className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-neutral-700 dark:text-neutral-300 focus:bg-neutral-100 dark:focus:bg-neutral-800"
                >
                  <CheckSquare className="h-3.5 w-3.5 text-neutral-400 dark:text-neutral-500 shrink-0" />
                  <span>Penilaian</span>
                </DropdownMenuItem>

                {/* 3. Analisis */}
                <DropdownMenuItem
                  onClick={() => navigate(`/admin/analisis-butir-soal?roomId=${room.id}&examId=${room.examId || ""}`)}
                  className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-neutral-700 dark:text-neutral-300 focus:bg-neutral-100 dark:focus:bg-neutral-800"
                >
                  <BarChart2 className="h-3.5 w-3.5 text-neutral-400 dark:text-neutral-500 shrink-0" />
                  <span>Analisis</span>
                </DropdownMenuItem>

                {/* 4. Edit */}
                {owner && (
                  <DropdownMenuItem
                    onClick={() => handleEditClick(room)}
                    className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-neutral-700 dark:text-neutral-300 focus:bg-neutral-100 dark:focus:bg-neutral-800"
                  >
                    <Edit className="h-3.5 w-3.5 text-neutral-400 dark:text-neutral-500 shrink-0" />
                    <span>Edit</span>
                  </DropdownMenuItem>
                )}

                {/* 4b. Duplikat Parameter Ruang (untuk mapel lain di jadwal & durasi yang sama) */}
                {canCreate && (
                  <DropdownMenuItem
                    onClick={() => handleDuplicateParamsClick(room)}
                    className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-neutral-700 dark:text-neutral-300 focus:bg-neutral-100 dark:focus:bg-neutral-800"
                  >
                    <Copy className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Duplikat Parameter</span>
                  </DropdownMenuItem>
                )}

                {/* 5. Nonaktif / Aktifkan */}
                {owner && (
                  <DropdownMenuItem
                    onClick={() => handleToggleDisabled(room)}
                    className={cn(
                      "text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg",
                      room.isDisabled
                        ? "text-emerald-600 dark:text-emerald-400 focus:bg-emerald-50 dark:focus:bg-emerald-950/40 focus:text-emerald-600"
                        : "text-rose-600 dark:text-rose-400 focus:bg-rose-50 dark:focus:bg-rose-950/40 focus:text-rose-600"
                    )}
                  >
                    {room.isDisabled ? (
                      <>
                        <Power className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                        <span>Aktifkan</span>
                      </>
                    ) : (
                      <>
                        <PowerOff className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                        <span>Nonaktif</span>
                      </>
                    )}
                  </DropdownMenuItem>
                )}

                {/* 6. Arsipkan / Pulihkan / Hapus */}
                {owner && (
                  <>
                    <DropdownMenuSeparator className="my-1 border-neutral-100 dark:border-neutral-800" />
                    {activeTab === "aktif" ? (
                      <DropdownMenuItem
                        onClick={() => handleArchiveRoom(room)}
                        className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-amber-600 dark:text-amber-400 focus:text-amber-600 focus:bg-amber-50 dark:focus:bg-amber-950/40"
                      >
                        <Archive className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                        <span>Arsipkan</span>
                      </DropdownMenuItem>
                    ) : (
                      <>
                        <DropdownMenuItem
                          onClick={() => handleRestoreRoom(room)}
                          className="text-xs font-medium cursor-pointer flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 focus:text-emerald-600 focus:bg-emerald-50 dark:focus:bg-emerald-950/40"
                        >
                          <RotateCw className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                          <span>Pulihkan</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => handleDeleteClick(room)}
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
  ], [inspectedRoom, liveBreakdown, terminology, isOwner, canCreate, handleQuestionsClick, handleMonitorClick, navigate, handleEditClick, handleDuplicateParamsClick, handleToggleDisabled, handleArchiveRoom, handleRestoreRoom, handleDeleteClick, activeTab]);

  return (
    <div className="w-full min-h-screen bg-white dark:bg-[#0c0d0e] text-neutral-900 dark:text-neutral-100 font-sans overflow-x-hidden">
      <div className="max-w-[1520px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_300px] 2xl:grid-cols-[1fr_320px] gap-6 items-start">

          {/* ═══════════════════════════════════════════════════════════════
              CENTER / MAIN CONTENT
             ═══════════════════════════════════════════════════════════════ */}
          <div className="min-w-0 space-y-6">

            {/* 1. Header Bar: Title & Primary Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-50">
                  Ruang Ujian &amp; Sesi CBT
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
                    <GitBranch className="h-3.5 w-3.5 text-neutral-500" />
                    <span>ruang-ujian</span>
                  </div>
                </div>
              </div>

              {/* Action Buttons Top Right: Bersih & Tidak Semak */}
              <div className="flex items-center gap-2 shrink-0">
                {canCreate && (
                  <button
                    type="button"
                    onClick={handleCreateClick}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white rounded-md shadow-xs transition-colors cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Buka Ruang</span>
                  </button>
                )}
              </div>
            </div>

            {/* 2. Clean Horizontal Tabs: Ruang Aktif vs Ruang Diarsipkan */}
            <NeonTabs
              activeTab={activeTab}
              onChange={setActiveTab}
              tabs={[
                {
                  id: "aktif",
                  label: "Ruang Aktif",
                  count: rooms.filter(r => r.status !== "archive").length,
                  indicator: true,
                },
                {
                  id: "arsip",
                  label: "Ruang Diarsipkan",
                  count: rooms.filter(r => r.status === "archive").length,
                },
              ]}
            />

            {/* 3. Stats Strip (4 Kartu Ringkas, Elegan, Sama Ukuran dengan Bank Soal) */}
            <NeonStatGrid cols={4}>
              <NeonStatCard
                label="Total Ruang Ujian"
                value={rooms.length}
                unit="ruang"
                isLoading={isLoading}
              />

              <NeonStatCard
                label="Ruang Ujian Aktif"
                indicator={true}
                value={rooms.filter(r => r.status !== "archive").length}
                unit="ruang"
                isLoading={isLoading}
              />

              <NeonStatCard
                label={`${terminology.student} Aktif`}
                indicator={true}
                value={totalOngoing}
                unit={terminology.student.toLowerCase()}
                isLoading={isLoading}
              />

              <NeonStatCard
                label={<span className="whitespace-nowrap">Token Universal</span>}
                indicator={<TokenTimeLeftBadge />}
                value={
                  <code className="tracking-wider">
                    {universalToken || "------"}
                  </code>
                }
                actionSlot={
                  universalToken ? (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(universalToken);
                        setCopiedToken(true);
                        addToast({
                          type: "success",
                          title: "Token Disalin",
                          description: `Token Universal ${universalToken} disalin ke clipboard.`
                        });
                        setTimeout(() => setCopiedToken(false), 2000);
                      }}
                      className="h-7 w-7 rounded flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-200/50 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                      title="Salin Token Universal"
                    >
                      {copiedToken ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  ) : null
                }
              />
            </NeonStatGrid>

            {/* 3. Main Neon Table Section */}
            <TooltipProvider delayDuration={150}>
              <NeonTable
                data={displayRooms}
                columns={neonColumns}
                keyExtractor={(r) => r.id}
                isLoading={isLoading}
                title="Daftar Ruang Ujian & Sesi CBT"
                subtitle="Klik baris ruangan untuk melihat inspeksi parameter & status live di panel sebelah kanan."
                searchValue={tableSearch}
                onSearchChange={setTableSearch}
                searchPlaceholder="Cari ruang ujian, pengampu, mapel, kelas, token..."
                filterSlot={
                  <>
                    <NeonFilterPopover
                      title="Filter Ruang Ujian"
                      activeCount={
                        (yearFilter !== "all" ? 1 : 0) +
                        (semesterFilter !== "all" ? 1 : 0) +
                        (groupFilter !== "all" ? 1 : 0) +
                        (statusFilter !== "all" ? 1 : 0)
                      }
                      onReset={() => {
                        setStatusFilter("all");
                        setGroupFilter("all");
                        setYearFilter("all");
                        setSemesterFilter("all");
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
                        records={filteredRooms}
                      />

                      {/* Group Filter */}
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

                      {/* Status Filter */}
                      <NeonFilterField label="Status Ruangan">
                        <NeonFilterSelect
                          value={statusFilter}
                          onChange={(e) => setStatusFilter(e.target.value as any)}
                        >
                          <option value="all">Semua Status ({statusCounts.all})</option>
                          <option value="ongoing">Sedang Berjalan ({statusCounts.ongoing})</option>
                          <option value="waiting">Menunggu Dimulai ({statusCounts.waiting})</option>
                          <option value="finished">Selesai ({statusCounts.finished})</option>
                          {statusCounts.disabled > 0 && (
                            <option value="disabled">Nonaktif ({statusCounts.disabled})</option>
                          )}
                        </NeonFilterSelect>
                      </NeonFilterField>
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
                      className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-emerald-700 dark:text-emerald-400 font-medium hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-[11px] transition-colors cursor-pointer flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      <Calendar className="h-3 w-3" />
                      <span>Atur Periode &amp; Group</span>
                    </button>
                    <button
                      type="button"
                      onClick={openBatchRulesModal}
                      className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-emerald-700 dark:text-emerald-400 font-medium hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-[11px] transition-colors cursor-pointer flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      <Clock className="h-3 w-3" />
                      <span>Atur Jadwal &amp; Aturan</span>
                    </button>
                    {activeTab === "aktif" ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleBatchToggleStatus(true)}
                          className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-emerald-600 dark:text-emerald-400 font-medium hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-[11px] transition-colors cursor-pointer"
                        >
                          Aktifkan
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBatchToggleStatus(false)}
                          className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-rose-600 dark:text-rose-400 font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] transition-colors cursor-pointer"
                        >
                          Nonaktifkan
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const chosen = rooms.filter(r => selectedIds.includes(r.id));
                            handleExportZip(chosen);
                          }}
                          disabled={isExporting}
                          className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-blue-600 dark:text-blue-400 font-medium hover:bg-blue-50 dark:hover:bg-blue-950/40 text-[11px] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          Export Rekap
                        </button>
                        <button
                          type="button"
                          onClick={handleBatchArchive}
                          className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-amber-600 dark:text-amber-400 font-medium hover:bg-amber-50 dark:hover:bg-amber-950/40 text-[11px] transition-colors cursor-pointer"
                        >
                          Arsipkan
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={handleBatchRestore}
                          className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-indigo-600 dark:text-indigo-400 font-medium hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-[11px] transition-colors cursor-pointer"
                        >
                          Pulihkan
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const chosen = rooms.filter(r => selectedIds.includes(r.id));
                            handleExportZip(chosen);
                          }}
                          disabled={isExporting}
                          className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-blue-600 dark:text-blue-400 font-medium hover:bg-blue-50 dark:hover:bg-blue-950/40 text-[11px] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          Export Rekap
                        </button>
                        <button
                          type="button"
                          onClick={handleBatchDelete}
                          className="px-2 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-rose-600 dark:text-rose-400 font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] transition-colors cursor-pointer"
                        >
                          Hapus Permanen
                        </button>
                      </>
                    )}
                  </div>
                }
                activeKey={inspectedRoom?.id}
                onRowClick={(room) => setInspectedRoomId(room.id)}
                emptyTitle={activeTab === "aktif" ? "Belum Ada Ruang Ujian Aktif" : "Belum Ada Ruang Ujian Arsip"}
                emptySubtitle={
                  tableSearch
                    ? "Tidak ada ruang ujian yang sesuai dengan kriteria filter atau pencarian Anda."
                    : "Jadwalkan ruang ujian CBT baru untuk memulai sesi pengerjaan ujian."
                }
                emptyAction={
                  canCreate && activeTab === "aktif" ? (
                    <button
                      type="button"
                      onClick={handleCreateClick}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white rounded-md shadow-xs transition-colors cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Buka Ruang Ujian Baru</span>
                    </button>
                  ) : null
                }
              />
            </TooltipProvider>

          </div>

          {/* ═══════════════════════════════════════════════════════════════
              RIGHT SIDEBAR / INSPECTOR PANEL (Neon Style Reusable Component)
             ═══════════════════════════════════════════════════════════════ */}
          <NeonInspector>

            {/* 1. Detail Ruang Terpilih (Inspector) */}
            <InspectorSection>
              <InspectorHeader
                title="Detail Ruang Ujian"
                icon={GitBranch}
                badge={inspectedRoom ? "Terpilih" : "Ringkasan"}
              />

              {inspectedRoom ? (
                <div className="space-y-2.5 text-xs">
                  <InspectorField
                    label="Nama Ruangan"
                    value={inspectedRoom.room_name || inspectedRoom.examTitle || "Tanpa Nama"}
                  />

                  <InspectorField label="Pengampu & Mata Pelajaran">
                    <button
                      type="button"
                      onClick={() => handleQuestionsClick(inspectedRoom)}
                      className="w-full text-left font-normal text-neutral-700 dark:text-neutral-300 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors group cursor-pointer focus:outline-none flex items-center justify-between gap-1 py-0.5"
                      title="Klik untuk membuka butir soal bank soal ini"
                    >
                      <span className="truncate">{`${inspectedRoom.teacherName} • ${inspectedRoom.subjectName}`}</span>
                      <ExternalLink className="h-3 w-3 text-neutral-400 group-hover:text-emerald-500 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                    </button>
                  </InspectorField>

                  <InspectorField label="Paket Bank Soal">
                    <button
                      type="button"
                      onClick={() => handleQuestionsClick(inspectedRoom)}
                      className="w-full flex items-center justify-between gap-1.5 text-left font-medium text-emerald-600 dark:text-emerald-400 hover:underline group cursor-pointer focus:outline-none py-0.5"
                      title="Klik untuk membuka & kelola butir soal ini"
                    >
                      <span className="flex items-center gap-1.5 min-w-0 truncate">
                        <BookOpen className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate font-semibold">{inspectedRoom.examTitle || "Tanpa Judul Bank Soal"}</span>
                      </span>
                      <ExternalLink className="h-3 w-3 shrink-0 text-emerald-500 opacity-70 group-hover:opacity-100" />
                    </button>
                  </InspectorField>

                  <InspectorField label="Periode Akademik">
                    <AcademicPeriodBadges
                      record={inspectedRoom}
                      managedGroups={managedExamGroups}
                      showGroup={false}
                      showUnsetHint
                      className="mt-0.5"
                    />
                  </InspectorField>

                  <InspectorGrid>
                    <InspectorField
                      label="Agenda / Group"
                      value={resolveAcademicPeriod(inspectedRoom, managedExamGroups).structuredGroup || "Tanpa Agenda"}
                    />
                    <InspectorField
                      label={`Alokasi ${terminology.student}`}
                      value={inspectedRoom.className || `Semua ${terminology.class}`}
                    />
                  </InspectorGrid>

                  <InspectorField
                    label="Durasi Pengerjaan"
                    value={`${inspectedRoom.duration} Menit`}
                  />

                  <InspectorGrid>
                    <InspectorField label={`${terminology.student} Sedang Aktif`}>
                      <div className="flex items-center gap-1.5 font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        <span>{liveBreakdown[inspectedRoom.id] || 0} {terminology.student}</span>
                      </div>
                    </InspectorField>
                    <InspectorField
                      label="Status Ruangan"
                      value={inspectedRoom.isDisabled ? "Nonaktif" : "Aktif / Siap"}
                    />
                  </InspectorGrid>

                  <InspectorActions>
                    <div className="grid grid-cols-2 gap-1.5">
                      <InspectorButton
                        variant="primary"
                        icon={Search}
                        onClick={() => handleMonitorClick(inspectedRoom)}
                        title="Buka Live Monitoring Ruangan"
                      >
                        Monitor
                      </InspectorButton>
                      <InspectorButton
                        variant="secondary"
                        icon={BookOpen}
                        onClick={() => handleQuestionsClick(inspectedRoom)}
                        title="Buka & Kelola Butir Soal"
                      >
                        Bank Soal
                      </InspectorButton>
                      <InspectorButton
                        variant="secondary"
                        icon={CheckSquare}
                        onClick={() => navigate(`/admin/penilaian?roomId=${inspectedRoom.id}`)}
                        title="Buka Lembar Penilaian Ruangan"
                      >
                        Penilaian
                      </InspectorButton>
                      {isOwner(inspectedRoom) && (
                        <InspectorButton
                          variant="secondary"
                          icon={Edit}
                          onClick={() => handleEditClick(inspectedRoom)}
                          title="Edit Parameter Ruang Ujian"
                        >
                          Edit
                        </InspectorButton>
                      )}
                      {canCreate && (
                        <InspectorButton
                          variant="secondary"
                          icon={Copy}
                          onClick={() => handleDuplicateParamsClick(inspectedRoom)}
                          title="Duplikat jadwal, durasi, aturan & kelas untuk mapel lain"
                        >
                          Duplikat
                        </InspectorButton>
                      )}
                      <InspectorButton
                        variant="secondary"
                        icon={BarChart2}
                        onClick={() => navigate(`/admin/analisis-butir-soal?roomId=${inspectedRoom.id}&examId=${inspectedRoom.examId || ""}`)}
                        title="Buka Analisis Butir Soal"
                        className={
                          isOwner(inspectedRoom) !== canCreate ? "col-span-2" : undefined
                        }
                      >
                        Analisis
                      </InspectorButton>
                    </div>
                  </InspectorActions>
                </div>
              ) : (
                <InspectorEmpty message="Pilih atau arahkan kursor ke salah satu ruang ujian." />
              )}
            </InspectorSection>

            {/* 2. Token Sesi & Parameter Global */}
            <InspectorSection divided>
              <InspectorHeader
                title="Token & Akses Peserta"
                icon={Lock}
              />

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-neutral-500 dark:text-neutral-400">Token Universal</span>
                  <span className="font-mono font-bold text-neutral-900 dark:text-neutral-100 bg-neutral-100 dark:bg-neutral-800 px-1.5 py-0.5 rounded border border-neutral-200 dark:border-neutral-700">
                    {universalToken || "------"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-neutral-500 dark:text-neutral-400">Sisa Waktu Token</span>
                  <TokenTimeLeftText />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-neutral-500 dark:text-neutral-400">Mode Proteksi</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    Kiosk Exambro Wajib
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-neutral-500 dark:text-neutral-400">Batas Pelanggaran</span>
                  <span className="text-neutral-700 dark:text-neutral-300">
                    Otomatis Kunci
                  </span>
                </div>
              </div>
            </InspectorSection>

            {/* 3. Link Cepat Portal Siswa */}
            <InspectorCard
              title="Portal Akses Peserta"
              icon={ExternalLink}
              description="Siswa dapat langsung membuka portal login ujian menggunakan domain sekolah atau Exambro."
            >
              <InspectorButton
                variant="secondary"
                icon={Copy}
                onClick={() => {
                  const url = getStudentExamUrl(school?.slug);
                  navigator.clipboard.writeText(url);
                  addToast({ title: "Tautan Disalin", description: `${url} disalin ke clipboard.`, type: "success" });
                }}
              >
                Salin Link Ujian {terminology.student}
              </InspectorButton>
            </InspectorCard>

          </NeonInspector>
        </div>
      </div>

      {/* Dialog Create/Edit (Neon Console Split Pane) */}
      <Dialog
        open={isDialogOpen}
        onOpenChange={(open) => {
          if (!open && !isSubmitting) {
            setIsDialogOpen(false);
            setDuplicatedSourceRoom(null);
          }
        }}
      >
        <DialogContent className="max-w-5xl w-[calc(100vw-1.5rem)] sm:w-full h-[min(88vh,720px)] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] overflow-hidden p-0 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0c0d0e] shadow-2xl flex flex-col">

          {/* 1. Header Dialog */}
          <div className="flex items-center justify-between px-5 py-3 border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0c0d0e] shrink-0">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                {duplicatedSourceRoom ? <Copy className="h-4 w-4" /> : <BookOpen className="h-4 w-4" />}
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                    {dialogMode === "edit"
                      ? "Edit Ruang Ujian"
                      : duplicatedSourceRoom
                        ? "Duplikat Parameter Ruang"
                        : "Buka Ruang Ujian Baru"}
                  </h2>
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border border-neutral-200/60 dark:border-neutral-700/60">
                    {dialogMode === "edit"
                      ? "Edit Mode"
                      : duplicatedSourceRoom
                        ? "Salin Parameter"
                        : "Sesi Ujian"}
                  </span>
                </div>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  {duplicatedSourceRoom
                    ? `Parameter jadwal, durasi, aturan & target kelas disalin dari "${duplicatedSourceRoom.room_name || duplicatedSourceRoom.examTitle}".`
                    : "Konfigurasikan bank soal, jadwal pelaksanaan, aturan anti-cheat, dan distribusi peserta."}
                </p>
              </div>
            </div>
          </div>

          {/* 2. Main Content: 2-Pane Split (Kiri: Bank Soal, Kanan: Form Konfigurasi) */}
          <div className="grid grid-cols-1 md:grid-cols-12 flex-1 min-h-0 overflow-hidden">

            {/* Pane Kiri: Pemilihan Bank Soal (col-span-5) */}
            <div className="md:col-span-5 border-r border-neutral-200 dark:border-neutral-800 flex flex-col bg-neutral-50/40 dark:bg-neutral-900/20 min-h-0">

              {/* Header List Bank Soal */}
              <div className="p-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between shrink-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  1. Pilih Bank Soal
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-neutral-200/60 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">
                  {filteredExams.length} bank
                </span>
              </div>

              {/* Search & Filter Periode Bank Soal */}
              <div className="p-2.5 border-b border-neutral-200 dark:border-neutral-800 shrink-0 space-y-2">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-400" />
                  <Input
                    placeholder="Cari judul / mapel / guru..."
                    value={examSearch}
                    onChange={(e) => setExamSearch(e.target.value)}
                    disabled={isEditRestricted}
                    className="pl-8 pr-2.5 h-8 text-xs rounded-md bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 focus-visible:ring-1 focus-visible:ring-emerald-500"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    aria-label="Filter Tahun Ajaran Bank Soal"
                    value={examPickerYearFilter}
                    onChange={(e) => setExamPickerYearFilter(e.target.value)}
                    disabled={isEditRestricted}
                    className="h-7 px-2 text-[11px] rounded border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 focus:outline-none focus-visible:ring-1 focus-visible:ring-emerald-500"
                  >
                    <option value="all">Semua TA</option>
                    {availableExamYears.map((yr) => (
                      <option key={yr} value={yr}>
                        TA {yr}{yr === activeAcademicYear ? " (Aktif)" : ""}
                      </option>
                    ))}
                  </select>
                  <div className="inline-flex items-center p-0.5 rounded bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    {(["all", "Ganjil", "Genap"] as const).map((sem) => (
                      <button
                        key={sem}
                        type="button"
                        disabled={isEditRestricted}
                        onClick={() => setExamPickerSemesterFilter(sem)}
                        className={cn(
                          "px-2 h-6 rounded text-[11px] transition-colors cursor-pointer",
                          examPickerSemesterFilter === sem
                            ? sem === "Ganjil"
                              ? "bg-amber-100 text-amber-900 dark:bg-amber-900/70 dark:text-amber-100 font-semibold"
                              : sem === "Genap"
                                ? "bg-sky-100 text-sky-900 dark:bg-sky-900/70 dark:text-sky-100 font-semibold"
                                : "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 font-semibold"
                            : "text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        )}
                      >
                        {sem === "all" ? "Semua" : sem}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* List Bank Soal yang Sleek */}
              <div className={`flex-1 overflow-y-auto p-2 space-y-1.5 ${isEditRestricted ? "opacity-60 pointer-events-none" : ""}`}>
                {filteredExams.length === 0 ? (
                  <div className="py-12 text-center text-xs text-neutral-400">
                    <Search className="h-6 w-6 mx-auto mb-2 text-neutral-300 dark:text-neutral-600" />
                    Tidak ada bank soal yang cocok
                  </div>
                ) : (
                  visibleExamOptions.map((e) => {
                    const subjectName = subjects.find((m: any) => m.id === (e.subjectId || e.subjectid))?.name || "-";
                    const teacherName = masterTeachers.find((t: any) => t.id === (e.teacherId || e.teacherid))?.name || "-";
                    const qCount = examQuestionCounts[e.id];
                    const selected = formValues.examId === e.id;

                    return (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => {
                          if (dialogMode === "create") {
                            const resolved = resolveAcademicPeriod(e, managedExamGroups);
                            if (duplicatedSourceRoom) {
                              setFormValues((prev) => ({
                                ...prev,
                                examId: e.id,
                                academic_year: prev.academic_year || resolved.academicYear || activeAcademicYear,
                                semester: prev.semester || resolved.semester || activeSemester,
                                group_name: prev.group_name.trim() ? prev.group_name : resolved.structuredGroup,
                              }));
                            } else {
                              const prevExam = exams.find((x: any) => x.id === formValues.examId);
                              const prevGroup = prevExam
                                ? resolveAcademicPeriod(prevExam, managedExamGroups).structuredGroup
                                : "";
                              const shouldSyncGroup = !formValues.group_name.trim() || formValues.group_name.trim() === prevGroup;
                              setFormValues({
                                ...formValues,
                                examId: e.id,
                                academic_year: resolved.academicYear || formValues.academic_year || activeAcademicYear,
                                semester: resolved.semester || formValues.semester || activeSemester,
                                group_name: shouldSyncGroup ? resolved.structuredGroup : formValues.group_name,
                              });
                            }
                          } else {
                            setFormValues({ ...formValues, examId: e.id });
                          }
                        }}
                        className={cn(
                          "w-full text-left p-2.5 rounded-lg border transition-all cursor-pointer select-none relative group",
                          selected
                            ? "bg-emerald-500/[0.08] dark:bg-emerald-500/[0.12] border-emerald-500/50 text-neutral-900 dark:text-neutral-100 shadow-2xs"
                            : "bg-white dark:bg-neutral-900/60 border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700 hover:bg-neutral-100/50 dark:hover:bg-neutral-850/50 text-neutral-700 dark:text-neutral-300"
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className={cn("text-xs font-semibold leading-snug line-clamp-2", selected ? "text-emerald-700 dark:text-emerald-400" : "text-neutral-800 dark:text-neutral-200")}>
                            {e.title}
                          </span>
                        </div>

                        <AcademicPeriodBadges record={e} managedGroups={managedExamGroups} compact className="mt-1.5" />

                        <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400 mt-1 truncate">
                          <span className="font-medium text-neutral-700 dark:text-neutral-300">{subjectName}</span>
                          <span>•</span>
                          <span className="truncate">{teacherName}</span>
                        </div>

                        <div className="flex items-center justify-between text-[10px] font-mono text-neutral-400 dark:text-neutral-500 mt-1.5 pt-1.5 border-t border-neutral-100 dark:border-neutral-850">
                          <span>{qCount !== undefined ? `${qCount} Butir Soal` : "Soal termuat"}</span>
                          {selected && (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-sans font-semibold">
                              <Check className="h-3 w-3" />
                              Terpilih
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Status Pemilihan di Bottom Pane Kiri */}
              {formValues.examId && (
                <div className="p-2.5 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0c0d0e] shrink-0 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-neutral-500 truncate max-w-[200px]">
                      Terpilih: <b className="text-neutral-800 dark:text-neutral-200">{exams.find((x: any) => x.id === formValues.examId)?.title || "Soal"}</b>
                    </span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
                      Siap
                    </span>
                  </div>
                </div>
              )}

            </div>

            {/* Pane Kanan: Konfigurasi Ruang & Jadwal (col-span-7) */}
            <div className="md:col-span-7 flex flex-col min-h-0 bg-white dark:bg-[#0c0d0e]">

              {/* Header Pane Kanan */}
              <div className="p-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between shrink-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  2. Konfigurasi Ruangan & Aturan
                </span>
                <span className="text-[10px] text-neutral-400">
                  Sesuaikan parameter ujian
                </span>
              </div>

              {/* Scrollable Form Body */}
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {isEditRestricted && (
                  <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 p-2.5 rounded-md text-xs">
                    <Lock className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <span>Ujian berlangsung. Beberapa konfigurasi bank soal dikunci agar tidak merusak data siswa.</span>
                  </div>
                )}

                {duplicatedSourceRoom && (
                  <div className="flex items-start gap-2 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 p-2.5 rounded-lg text-xs">
                    <Copy className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-semibold leading-snug">
                        Parameter disalin dari {duplicatedSourceRoom.room_name || duplicatedSourceRoom.examTitle}
                      </p>
                      <p className="text-[11px] text-emerald-800 dark:text-emerald-300 leading-snug">
                        Pilih Bank Soal mapel baru di panel kiri lalu isi Nama Ruang Ujian. Jadwal, durasi ({formValues.duration} menit), aturan, periode ({formValues.academic_year || activeAcademicYear} - {formValues.semester || activeSemester}), dan target kelas tetap dipertahankan.
                      </p>
                    </div>
                  </div>
                )}

                <form id="room-form" onSubmit={handleSubmit} className="space-y-5">

                  {/* 1. Nama Ruangan & Periode Akademik */}
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                          Nama Ruang Ujian <span className="text-rose-500">*</span>
                        </label>
                        {!formValues.room_name.trim() && formValues.examId && (() => {
                          const chosenTitle = exams.find((x: any) => x.id === formValues.examId)?.title;
                          if (!chosenTitle) return null;
                          return (
                            <button
                              type="button"
                              onClick={() => setFormValues((prev) => ({ ...prev, room_name: chosenTitle }))}
                              className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer truncate max-w-[220px]"
                              title={`Isi dengan "${chosenTitle}"`}
                            >
                              Pakai judul bank soal
                            </button>
                          );
                        })()}
                      </div>
                      <Input
                        placeholder={
                          duplicatedSourceRoom
                            ? "Contoh: Nama mapel & tingkat baru (cth: Bahasa Indonesia, X)"
                            : "Contoh: Ruang 01 / Gelombang 1"
                        }
                        value={formValues.room_name}
                        onChange={(e) => setFormValues({ ...formValues, room_name: e.target.value })}
                        required
                        className="h-9 text-xs rounded-md bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 focus-visible:ring-1 focus-visible:ring-emerald-500"
                      />
                      <p className="text-[10px] text-neutral-400 mt-1">Muncul pada kartu tes &amp; login siswa.</p>
                    </div>

                    <div className="rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/40 dark:bg-neutral-900/30 p-3 space-y-2.5">
                      {formValues.examId && (() => {
                        const chosenExam = exams.find((x: any) => x.id === formValues.examId);
                        if (!chosenExam) return null;
                        const examRes = resolveAcademicPeriod(chosenExam, managedExamGroups);
                        const differs =
                          (examRes.academicYear && examRes.academicYear !== formValues.academic_year) ||
                          (examRes.semester && examRes.semester !== formValues.semester) ||
                          (examRes.structuredGroup && examRes.structuredGroup !== formValues.group_name.trim());
                        if (!differs) return null;
                        return (
                          <div className="flex items-center justify-between gap-2 pb-2 border-b border-neutral-200/70 dark:border-neutral-800 text-[11px]">
                            <span className="text-neutral-600 dark:text-neutral-400 truncate">
                              Periode Bank Soal: {examRes.academicYear || "-"} {examRes.semester || ""} {examRes.structuredGroup ? `(${examRes.structuredGroup})` : ""}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setFormValues((prev) => ({
                                  ...prev,
                                  academic_year: examRes.academicYear || prev.academic_year,
                                  semester: examRes.semester || prev.semester,
                                  group_name: examRes.structuredGroup || prev.group_name,
                                }))
                              }
                              className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline shrink-0 cursor-pointer"
                            >
                              Samakan
                            </button>
                          </div>
                        );
                      })()}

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
                        groupLabel="Agenda / Group Ruang Ujian"
                        compact
                      />
                    </div>
                  </div>

                  {/* 2. Jadwal Pelaksanaan */}
                  <div className="pt-2 border-t border-neutral-100 dark:border-neutral-850">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-800 dark:text-neutral-200 mb-2.5">
                      <Calendar className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Jadwal Pelaksanaan</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                          Waktu Mulai
                        </label>
                        <Input
                          type="datetime-local"
                          value={formValues.start_time}
                          onChange={(e) => handleStartTimeChange(e.target.value)}
                          required
                          className="h-8 text-xs font-mono rounded-md bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 focus-visible:ring-1 focus-visible:ring-emerald-500"
                        />
                        {/* Quick Presets */}
                        <div className="flex flex-wrap items-center gap-1 mt-1.5">
                          <span className="text-[10px] text-neutral-400 mr-0.5">Preset:</span>
                          {[
                            { label: "Skrg", handler: handleSetNow },
                            { label: "07:45", h: 7, m: 45 },
                            { label: "09:40", h: 9, m: 40 },
                            { label: "10:10", h: 10, m: 10 },
                            { label: "11:40", h: 11, m: 40 },
                          ].map((p) => (
                            <button
                              key={p.label}
                              type="button"
                              onClick={p.handler ?? (() => {
                                const s = new Date(); s.setHours(p.h!, p.m!, 0, 0);
                                setFormValues(prev => ({ ...prev, start_time: formatLocalDateTime(s), end_time: formatLocalDateTime(new Date(s.getTime() + prev.duration * 60000)) }));
                              })}
                              className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 transition-colors cursor-pointer"
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                          Waktu Berakhir
                        </label>
                        <Input
                          type="datetime-local"
                          value={formValues.end_time}
                          onChange={(e) => setFormValues({ ...formValues, end_time: e.target.value })}
                          required
                          className="h-8 text-xs font-mono rounded-md bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 focus-visible:ring-1 focus-visible:ring-emerald-500"
                        />
                        <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1">Batas akhir akses token sesi pengerjaan.</p>
                      </div>
                    </div>
                  </div>

                  {/* 3. Durasi, Integritas & Parameter */}
                  <div className="pt-2 border-t border-neutral-100 dark:border-neutral-850">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-800 dark:text-neutral-200 mb-2.5">
                      <Clock className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Durasi & Integritas Ujian</span>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                          Durasi (Menit)
                        </label>
                        <Input
                          type="number"
                          value={formValues.duration || ""}
                          onChange={(e) => handleDurationChange(e.target.value === "" ? 0 : parseInt(e.target.value) || 0)}
                          required
                          className="h-8 text-xs font-mono rounded-md bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 focus-visible:ring-1 focus-visible:ring-emerald-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                          Toleransi Cheat
                        </label>
                        <Input
                          type="number"
                          value={formValues.cheat_limit || ""}
                          onChange={(e) => setFormValues({ ...formValues, cheat_limit: e.target.value === "" ? 0 : parseInt(e.target.value) || 0 })}
                          required
                          className="h-8 text-xs font-mono rounded-md bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 focus-visible:ring-1 focus-visible:ring-emerald-500"
                        />
                        <p className="text-[10px] text-neutral-400 mt-0.5">x keluar aplikasi</p>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                          Kumpul Dibuka
                        </label>
                        <Input
                          type="number"
                          placeholder="0 = Kapan saja"
                          value={formValues.submit_window || ""}
                          onChange={(e) => setFormValues({ ...formValues, submit_window: e.target.value === "" ? 0 : parseInt(e.target.value) || 0 })}
                          className="h-8 text-xs font-mono rounded-md bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 focus-visible:ring-1 focus-visible:ring-emerald-500"
                        />
                        <p className="text-[10px] text-neutral-400 mt-0.5">Menit ke-</p>
                      </div>
                    </div>
                  </div>

                  {/* 4. Distribusi Soal & Pengacakan */}
                  <div className="pt-2 border-t border-neutral-100 dark:border-neutral-850">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                            Jumlah Butir Soal
                          </label>
                          {formValues.examId && examQuestionCounts[formValues.examId] !== undefined && (
                            <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                              Max {examQuestionCounts[formValues.examId]}
                            </span>
                          )}
                        </div>
                        <Input
                          type="number"
                          placeholder="0 = Semua"
                          value={formValues.max_questions || ""}
                          onChange={(e) => setFormValues({ ...formValues, max_questions: e.target.value === "" ? 0 : parseInt(e.target.value) || 0 })}
                          className="h-8 text-xs font-mono rounded-md bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 focus-visible:ring-1 focus-visible:ring-emerald-500"
                        />
                        <p className="text-[10px] text-neutral-400 mt-0.5">
                          {formValues.max_questions && formValues.max_questions > 0
                            ? `Ambil acak ${formValues.max_questions} soal`
                            : "Semua soal diujikan"}
                        </p>
                      </div>

                      {/* Acak Soal Toggle */}
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                          Pengacakan Soal
                        </label>
                        <label className="flex items-center justify-between h-8 px-2.5 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-850 cursor-pointer transition-colors select-none">
                          <span className="text-xs text-neutral-700 dark:text-neutral-300">Acak Butir & Opsi</span>
                          <div className="relative inline-flex items-center shrink-0">
                            <input
                              type="checkbox"
                              className="sr-only peer"
                              checked={formValues.randomize_questions !== false}
                              onChange={(e) => setFormValues({ ...formValues, randomize_questions: e.target.checked })}
                            />
                            <div className="w-7 h-4 bg-neutral-300 dark:bg-neutral-700 peer-focus:outline-none rounded-full peer peer-checked:bg-emerald-500 peer-checked:after:translate-x-3 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-3 after:w-3 after:transition-all shadow-2xs" />
                          </div>
                        </label>
                        <p className="text-[10px] text-neutral-400 mt-0.5">Acak urutan A–E & butir</p>
                      </div>

                      {/* Hasil Ujian Toggle */}
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                          Hasil ke Peserta
                        </label>
                        <label className="flex items-center justify-between h-8 px-2.5 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-850 cursor-pointer transition-colors select-none">
                          <span className="text-xs text-neutral-700 dark:text-neutral-300">Tampilkan Nilai</span>
                          <div className="relative inline-flex items-center shrink-0">
                            <input
                              type="checkbox"
                              className="sr-only peer"
                              checked={formValues.show_result !== false}
                              onChange={(e) => setFormValues({ ...formValues, show_result: e.target.checked })}
                            />
                            <div className="w-7 h-4 bg-neutral-300 dark:bg-neutral-700 peer-focus:outline-none rounded-full peer peer-checked:bg-emerald-500 peer-checked:after:translate-x-3 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-3 after:w-3 after:transition-all shadow-2xs" />
                          </div>
                        </label>
                        <p className="text-[10px] text-neutral-400 mt-0.5">Siswa dapat melihat skor</p>
                      </div>
                    </div>
                  </div>

                  {/* 5. Target Kelas */}
                  <div className="pt-2 border-t border-neutral-100 dark:border-neutral-850">
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                          Target {terminology.class}
                        </span>
                        <p className="text-[11px] text-neutral-400">
                          {formValues.allClasses
                            ? `Seluruh ${examClasses.length} kelas aktif diikutsertakan ke ruangan ini.`
                            : "Pilih kelas spesifik yang dapat mengakses ruangan."}
                        </p>
                      </div>

                      <div className="inline-flex p-0.5 rounded-md bg-neutral-100 dark:bg-neutral-850 border border-neutral-200 dark:border-neutral-750 text-xs">
                        <button
                          type="button"
                          onClick={() => setFormValues({ ...formValues, allClasses: true, classId: "" })}
                          className={cn(
                            "px-2.5 py-1 rounded text-xs transition-colors cursor-pointer",
                            formValues.allClasses
                              ? "bg-white dark:bg-neutral-900 font-semibold text-neutral-900 dark:text-neutral-100 shadow-2xs"
                              : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200"
                          )}
                        >
                          Semua {terminology.class}
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormValues({ ...formValues, allClasses: false })}
                          className={cn(
                            "px-2.5 py-1 rounded text-xs transition-colors cursor-pointer",
                            !formValues.allClasses
                              ? "bg-white dark:bg-neutral-900 font-semibold text-neutral-900 dark:text-neutral-100 shadow-2xs"
                              : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200"
                          )}
                        >
                          Pilih Parsial
                        </button>
                      </div>
                    </div>

                    {!formValues.allClasses && (
                      <div className="border border-neutral-200 dark:border-neutral-800 rounded-lg p-2.5 bg-neutral-50/50 dark:bg-neutral-900/40">
                        <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                          {[...examClasses]
                            .sort((a: any, b: any) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { numeric: true }))
                            .map((c: any) => {
                              const isChecked = formValues.classId ? formValues.classId.split(",").includes(c.id) : false;
                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={(e) => handleClassToggle(c.id, !isChecked, e.shiftKey)}
                                  className={cn(
                                    "px-2 py-0.5 rounded text-xs font-medium border transition-colors select-none cursor-pointer",
                                    isChecked
                                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/40 font-semibold"
                                      : "bg-white dark:bg-neutral-850 text-neutral-600 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700"
                                  )}
                                >
                                  {c.name}
                                </button>
                              );
                            })}
                        </div>
                        <p className="text-[10px] text-neutral-400 mt-2">
                          💡 Tahan <kbd className="px-1 py-0.5 rounded bg-neutral-200 dark:bg-neutral-800 font-mono text-[9px]">Shift</kbd> + klik untuk rentang kelas.
                        </p>
                      </div>
                    )}
                  </div>

                </form>
              </div>

            </div>

          </div>

          {/* 3. Footer Sticky */}
          <div className="px-5 py-3 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50/90 dark:bg-neutral-900/60 backdrop-blur-xs flex items-center justify-between shrink-0">
            <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate max-w-md hidden sm:block">
              {formValues.examId && (
                <span>Siap meluncurkan ujian dengan bank soal terpilih.</span>
              )}
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <NeonButton
                type="button"
                variant="secondary"
                size="sm"
                disabled={isSubmitting}
                onClick={() => {
                  setIsDialogOpen(false);
                  setDuplicatedSourceRoom(null);
                }}
              >
                Batal
              </NeonButton>
              <NeonButton
                type="submit"
                form="room-form"
                variant="primary"
                color="brand"
                size="sm"
                disabled={!formValues.examId || isSubmitting}
                loading={isSubmitting}
              >
                {dialogMode === "edit" ? "Perbarui Ruangan" : "Buka Ruangan"}
              </NeonButton>
            </div>
          </div>

        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        isOpen={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={handleConfirmDelete}
        type="danger"
        title="Hapus Ruang Ujian"
        description={`Apakah Anda yakin ingin menghapus ruang ujian ini? Data pengerjaan ${terminology.student} akan hilang.`}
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
      />

      {/* Modal Daftar Kelas (Jika banyak) */}
      <NeonModal
        isOpen={!!showClassesRoom}
        onClose={() => setShowClassesRoom(null)}
        title={`Daftar ${terminology.class} Terdaftar`}
        subtitle={`Ruang: ${showClassesRoom?.room_name || showClassesRoom?.examTitle}`}
        icon={Users}
        size="sm"
        footer={
          <NeonButton
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setShowClassesRoom(null)}
            className="w-full"
          >
            Tutup
          </NeonButton>
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {(showClassesRoom?.className || "").split(", ").map((cls, idx) => (
            <div key={idx} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-850 border border-neutral-200/80 dark:border-neutral-800 text-xs font-semibold text-neutral-800 dark:text-neutral-200">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.7)]"></span>
              <span>{cls}</span>
            </div>
          ))}
        </div>
      </NeonModal>

      {/* Modal Atur Periode & Group Massal */}
      <NeonModal
        isOpen={batchGroupDialogOpen}
        onClose={() => setBatchGroupDialogOpen(false)}
        title="Atur Periode & Group Ruang Ujian"
        subtitle={`Tetapkan Tahun Ajaran, Semester, dan Group untuk ${selectedIds.length} ruang ujian terpilih.`}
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
                Terapkan ke {selectedIds.length} Ruang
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
              Pertahankan nama group masing-masing ruang ujian (hanya perbarui Tahun Ajaran dan Semester).
            </span>
          </label>
        </div>
      </NeonModal>

      {/* Modal Atur Jadwal & Aturan Massal */}
      <NeonModal
        isOpen={batchRulesDialogOpen}
        onClose={() => setBatchRulesDialogOpen(false)}
        title="Atur Jadwal & Aturan Massal"
        subtitle={`Mengubah ${selectedIds.length} ruang ujian terpilih. Target kelas, bank soal, nama ruang, dan jawaban peserta sebelumnya tetap dipertahankan.`}
        icon={Clock}
        size="md"
        footer={
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 w-full">
            <span className="text-xs text-neutral-600 dark:text-neutral-300 text-center sm:text-left">
              {(() => {
                const count =
                  (batchUpdateSchedule ? 1 : 0) +
                  (batchUpdateDuration ? 1 : 0) +
                  (batchUpdateSubmitWindow ? 1 : 0) +
                  (batchUpdateCheatLimit ? 1 : 0) +
                  (batchActivateRooms ? 1 : 0);
                return count > 0
                  ? `${count} bagian akan diterapkan`
                  : "Centang minimal 1 bagian di atas";
              })()}
            </span>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <NeonButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setBatchRulesDialogOpen(false)}
              >
                Batal
              </NeonButton>
              <NeonButton
                type="button"
                variant="primary"
                color="brand"
                size="sm"
                onClick={handleApplyBatchRules}
                disabled={
                  !batchUpdateSchedule &&
                  !batchUpdateDuration &&
                  !batchUpdateSubmitWindow &&
                  !batchUpdateCheatLimit &&
                  !batchActivateRooms
                }
              >
                Terapkan ke {selectedIds.length} Ruang
              </NeonButton>
            </div>
          </div>
        }
      >
        <div className="space-y-3">
          {/* 1. Jadwal Pelaksanaan */}
          <div
            className={cn(
              "rounded-xl border p-3.5 transition-colors",
              batchUpdateSchedule
                ? "border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-950/15"
                : "border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/40"
            )}
          >
            <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
              <span className="flex items-center gap-2.5 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                <input
                  type="checkbox"
                  checked={batchUpdateSchedule}
                  onChange={(e) => setBatchUpdateSchedule(e.target.checked)}
                  className="h-4 w-4 rounded border-neutral-300 dark:border-neutral-700 text-emerald-600 focus-visible:ring-emerald-500"
                />
                <Calendar className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Ubah Jadwal Pelaksanaan</span>
              </span>
              <span className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
                {batchUpdateSchedule ? "Akan diperbarui" : "Tetap"}
              </span>
            </label>

            {batchUpdateSchedule && (
              <div className="mt-3 pt-3 border-t border-neutral-200/80 dark:border-neutral-800 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="batch-start-time"
                      className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1"
                    >
                      Waktu Mulai
                    </label>
                    <Input
                      id="batch-start-time"
                      type="datetime-local"
                      value={batchStartTime}
                      onChange={(e) => setBatchStartTime(e.target.value)}
                      className="h-9 text-xs font-mono rounded-lg bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 focus-visible:ring-2 focus-visible:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="batch-end-time"
                      className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1"
                    >
                      Waktu Berakhir (Batas Akses)
                    </label>
                    <Input
                      id="batch-end-time"
                      type="datetime-local"
                      value={batchEndTime}
                      onChange={(e) => setBatchEndTime(e.target.value)}
                      className="h-9 text-xs font-mono rounded-lg bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 focus-visible:ring-2 focus-visible:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:gap-1.5">
                  <span className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mr-0.5">
                    Cepat (Susulan):
                  </span>
                  {[
                    { id: "2h" as const, label: "Skrg (+2 Jam)" },
                    { id: "1700" as const, label: "Skrg - 17:00" },
                    { id: "2359" as const, label: "Skrg - 23:59" },
                    { id: "duration" as const, label: `Ikuti Durasi (+${batchDuration || 90}m)` },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyBatchSchedulePreset(p.id)}
                      className="min-h-[38px] sm:min-h-[30px] px-2.5 py-1 rounded-md text-[11px] font-medium bg-white dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <p className="text-[11px] text-neutral-600 dark:text-neutral-300 leading-relaxed">
                  Jendela waktu boleh dibuka panjang untuk sesi susulan. Timer tiap peserta tetap mengikuti Durasi masing-masing ruangan.
                </p>
              </div>
            )}
          </div>

          {/* 2. Durasi, Kumpul Dibuka & Toleransi Cheat */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {/* Durasi */}
            <div
              className={cn(
                "rounded-xl border p-3 transition-colors",
                batchUpdateDuration
                  ? "border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-950/15"
                  : "border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/40"
              )}
            >
              <label className="flex items-start gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={batchUpdateDuration}
                  onChange={(e) => setBatchUpdateDuration(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-neutral-300 dark:border-neutral-700 text-emerald-600 focus-visible:ring-emerald-500"
                />
                <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 leading-tight">
                  Durasi (Menit)
                </span>
              </label>

              {batchUpdateDuration ? (
                <div className="mt-2.5">
                  <Input
                    type="number"
                    min={1}
                    aria-label="Durasi baru dalam menit"
                    value={batchDuration || ""}
                    onChange={(e) => setBatchDuration(e.target.value === "" ? 0 : parseInt(e.target.value, 10) || 0)}
                    className="h-9 text-xs font-mono rounded-lg bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 focus-visible:ring-2 focus-visible:ring-emerald-500"
                  />
                  {batchMixedDurations.length > 1 && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1 leading-tight">
                      Saat ini beragam ({batchMixedDurations.join(", ")}m)
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-2 text-[11px] text-neutral-600 dark:text-neutral-400 leading-snug">
                  {batchMixedDurations.length > 1
                    ? `Tetap beragam (${batchMixedDurations.slice(0, 3).join(", ")}m)`
                    : `Tetap ${batchDuration} menit`}
                </p>
              )}
            </div>

            {/* Kumpul Dibuka */}
            <div
              className={cn(
                "rounded-xl border p-3 transition-colors",
                batchUpdateSubmitWindow
                  ? "border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-950/15"
                  : "border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/40"
              )}
            >
              <label className="flex items-start gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={batchUpdateSubmitWindow}
                  onChange={(e) => setBatchUpdateSubmitWindow(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-neutral-300 dark:border-neutral-700 text-emerald-600 focus-visible:ring-emerald-500"
                />
                <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 leading-tight">
                  Kumpul Dibuka
                </span>
              </label>

              {batchUpdateSubmitWindow ? (
                <div className="mt-2.5 space-y-1.5">
                  <Input
                    type="number"
                    min={0}
                    aria-label="Menit kumpul dibuka"
                    placeholder="0 = Bebas"
                    value={batchSubmitWindow === 0 ? "0" : batchSubmitWindow || ""}
                    onChange={(e) => setBatchSubmitWindow(e.target.value === "" ? 0 : Math.max(0, parseInt(e.target.value, 10) || 0))}
                    className="h-9 text-xs font-mono rounded-lg bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 focus-visible:ring-2 focus-visible:ring-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => setBatchSubmitWindow(0)}
                    className="w-full min-h-[38px] sm:min-h-[30px] py-1 px-2 rounded-md text-[11px] font-medium bg-white dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                  >
                    Set 0 (Kumpul Kapan Saja)
                  </button>
                </div>
              ) : (
                <p className="mt-2 text-[11px] text-neutral-600 dark:text-neutral-400 leading-snug">
                  {batchMixedSubmitWindows.length > 1
                    ? "Tetap beragam per ruang"
                    : batchSubmitWindow > 0
                      ? `Tetap menit ke-${batchSubmitWindow}`
                      : "Tetap bebas (0)"}
                </p>
              )}
            </div>

            {/* Toleransi Cheat */}
            <div
              className={cn(
                "rounded-xl border p-3 transition-colors",
                batchUpdateCheatLimit
                  ? "border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-950/15"
                  : "border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/40"
              )}
            >
              <label className="flex items-start gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={batchUpdateCheatLimit}
                  onChange={(e) => setBatchUpdateCheatLimit(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-neutral-300 dark:border-neutral-700 text-emerald-600 focus-visible:ring-emerald-500"
                />
                <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 leading-tight">
                  Toleransi Cheat
                </span>
              </label>

              {batchUpdateCheatLimit ? (
                <div className="mt-2.5">
                  <Input
                    type="number"
                    min={0}
                    aria-label="Toleransi cheat keluar aplikasi"
                    value={batchCheatLimit === 0 ? "0" : batchCheatLimit || ""}
                    onChange={(e) => setBatchCheatLimit(e.target.value === "" ? 0 : Math.max(0, parseInt(e.target.value, 10) || 0))}
                    className="h-9 text-xs font-mono rounded-lg bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 focus-visible:ring-2 focus-visible:ring-emerald-500"
                  />
                  <p className="text-[11px] text-neutral-600 dark:text-neutral-400 mt-1 leading-tight">
                    x keluar aplikasi
                  </p>
                </div>
              ) : (
                <p className="mt-2 text-[11px] text-neutral-600 dark:text-neutral-400 leading-snug">
                  {batchMixedCheatLimits.length > 1
                    ? "Tetap beragam per ruang"
                    : `Tetap ${batchCheatLimit}x keluar`}
                </p>
              )}
            </div>
          </div>

          {/* 3. Opsi Aktifkan / Pulihkan dari Arsip */}
          <label
            className={cn(
              "flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer select-none transition-colors",
              batchActivateRooms
                ? "border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-950/15"
                : "border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50"
            )}
          >
            <input
              type="checkbox"
              checked={batchActivateRooms}
              onChange={(e) => setBatchActivateRooms(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-neutral-300 dark:border-neutral-700 text-emerald-600 focus-visible:ring-emerald-500"
            />
            <span className="text-xs text-neutral-800 dark:text-neutral-200 leading-snug">
              <span className="font-semibold flex items-center gap-1.5">
                <Power className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                Aktifkan &amp; pulihkan ruang ujian terpilih
              </span>
              <span className="block text-[11px] text-neutral-600 dark:text-neutral-400 mt-0.5">
                {batchHasInactiveOrArchived
                  ? "Terdeteksi ada ruang berstatus nonaktif atau arsip. Centang agar peserta susulan bisa masuk kembali."
                  : "Opsional: memastikan seluruh ruang terpilih berstatus aktif dan siap diakses siswa."}
              </span>
            </span>
          </label>
        </div>
      </NeonModal>

      {/* Batch Operation Progress Dialog */}
      <BatchProgressDialog progress={batchProgress} />
    </div>
  );
};

export default ExamRoomsPage;
