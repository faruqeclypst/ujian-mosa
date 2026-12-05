import { generateExamCredentials } from "../utils/examCredentials";
import {
  GROUP_AGENDA_PRESETS,
  getAcademicYearOptions,
  getDefaultAcademicPeriod,
  getDefaultManagedAcademicYears,
  getStructuredGroupOptions,
  normalizeAcademicYear,
  normalizeSemester,
  parseStringArraySetting,
  type SemesterType,
} from "../lib/academicPeriod";
import { createContext, useContext, useEffect, useState, ReactNode, useCallback, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext";
import { useTenant } from "./TenantContext";

import type {
  Teacher, TeacherPayload,
  ClassData, ClassPayload,
  SubjectData, SubjectPayload,
  StudentData, StudentPayload
} from "../types/exam";

interface ExamDataContextType {
  teachers: Teacher[];
  classes: ClassData[];
  subjects: SubjectData[];
  students: StudentData[];
  studentsCount: number;
  studentsLoaded: boolean;
  ensureStudentsLoaded: () => void;
  examsCount: number;
  questionsCount: number;
  roomsCount: number;
  loading: boolean;

  // Teachers
  createTeacher: (payload: TeacherPayload) => Promise<void>;
  updateTeacher: (id: string, payload: Partial<TeacherPayload>) => Promise<void>;
  deleteTeacher: (id: string) => Promise<void>;

  // Classes
  createClass: (payload: ClassPayload) => Promise<void>;
  updateClass: (id: string, payload: Partial<ClassPayload>) => Promise<void>;
  deleteClass: (id: string) => Promise<void>;

  // Subjects
  createSubject: (payload: SubjectPayload) => Promise<void>;
  updateSubject: (id: string, payload: Partial<SubjectPayload>) => Promise<void>;
  deleteSubject: (id: string) => Promise<void>;

  // Students
  createStudent: (payload: StudentPayload) => Promise<void>;
  updateStudent: (id: string, payload: Partial<StudentPayload>) => Promise<void>;
  deleteStudent: (id: string) => Promise<void>;
  resetStudentPassword: (id: string) => Promise<void>;
  resetStudentPasswordBatch: (studentIds: string[], onProgress?: (current: number, total: number) => void) => Promise<void>;
  dismissResetRequest: (id: string) => Promise<void>;
  resetUserPassword: (userId: string) => Promise<void>;
  deleteStudentsBatch: (studentIds: string[]) => Promise<void>;
  updateStudentClassBatch: (studentIds: string[], newClassId: string) => Promise<void>;
  regenerateExamCredentials: (id: string, prefix?: string) => Promise<{ examUsername: string; examPassword: string }>;
  regenerateExamCredentialsBatch: (studentIds: string[], prefix?: string, onProgress?: (current: number, total: number) => void) => Promise<void>;

  // Universal Token
  universalToken: string;
  timeLeft: string;
  teacherFullAccess: boolean;
  teacherAIAccess: boolean;
  activeAcademicYear: string;
  activeSemester: SemesterType;
  managedAcademicYears: string[];
  managedExamGroups: string[];

  // Selisih jam perangkat terhadap jam server (ms): Date.now() - offset = waktu server
  serverOffset: number;
}

const ExamDataContext = createContext<ExamDataContextType | undefined>(undefined);

export const ExamDataProvider = ({ children }: { children: ReactNode }) => {
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [classes, setClasses] = useState<ClassData[]>([]);
  const [subjects, setSubjects] = useState<SubjectData[]>([]);
  const [students, setStudents] = useState<StudentData[]>([]);
  const [studentsCount, setStudentsCount] = useState(0);
  const [studentsLoaded, setStudentsLoaded] = useState(false);
  const studentsLoadedRef = useRef(false);
  const studentsLoadingRef = useRef(false);
  const [examsCount, setExamsCount] = useState(0);
  const [questionsCount, setQuestionsCount] = useState(0);
  const [roomsCount, setRoomsCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [universalToken, setUniversalToken] = useState("");
  const [tokenUpdatedAt, setTokenUpdatedAt] = useState<any>(null);
  const [timeLeft, setTimeLeft] = useState("--:--");
  const [serverOffset, setServerOffset] = useState(0);
  const [teacherFullAccess, setTeacherFullAccess] = useState(false);
  const [teacherAIAccess, setTeacherAIAccess] = useState(false);
  const [activeAcademicYear, setActiveAcademicYear] = useState<string>(() => getDefaultAcademicPeriod().academicYear);
  const [activeSemester, setActiveSemester] = useState<SemesterType>(() => getDefaultAcademicPeriod().semester);
  const [managedAcademicYears, setManagedAcademicYears] = useState<string[]>(() => getDefaultManagedAcademicYears());
  const [managedExamGroups, setManagedExamGroups] = useState<string[]>(() => [...GROUP_AGENDA_PRESETS]);
  const { role } = useAuth();
  const { pb: tenantPb } = useTenant();
  const pb = tenantPb!;


  // Helper untuk memuai data awal dan subscribe ke perubahan Realtime
  const setupRealtime = useCallback((collection: string, setter: (data: any[]) => void) => {
    // 1. Ambil data awal (Full List)
    pb.collection(collection).getFullList({ sort: '-created' })
      .then((data) => {
        setter(data.map(item => {
          const { id, ...rest } = item;
          return { id, ...rest };
        }));
      })
      .catch(err => console.error(`Error loading ${collection}:`, err));

    // 2. Subscribe ke perubahan Realtime
    return pb.collection(collection).subscribe("*", (e) => {
      pb.collection(collection).getFullList({ sort: '-created' })
        .then((data) => {
          setter(data.map(item => {
            const { id, ...rest } = item;
            const mapped = { id, ...rest } as any;

            // Khusus Siswa: Petakan username ke nisn jika perlu
            if (collection === "students") {
              mapped.nisn = item.username || item.nisn;
              mapped.gender = item.gender || "L";
              mapped.classId = item.classId || item.classid;
              mapped.hasChangedPassword = item.hasChangedPassword || false;
              mapped.resetRequested = item.resetRequested || "";
            }
            return mapped;
          }));
        });
    });
  }, []);

  // Field ringan untuk students — field berat/tidak dipakai UI admin
  // (fastHash 64 char × N siswa, tokenKey, activeSessionId) dibuang agar
  // fetch 10k siswa tidak memakan bandwidth/memori berlebih.
  const STUDENT_FIELDS =
    "id,username,name,email,emailVisibility,verified,classId,gender,birthPlace,birthDate,examNumber,room,session,photo,hasChangedPassword,resetRequested,examUsername,examPassword,created,updated";

  // Mapping record students -> StudentData (satu sumber kebenaran, dipakai
  // init critical, background load, dan realtime handler agar konsisten).
  const mapStudentRecord = useCallback((i: any) => {
    return {
      ...i,
      id: i.id,
      nisn: i.username || i.nisn,
      gender: i.gender || "L",
      classId: i.classId || i.classid || i.class_id,
      hasChangedPassword: i.hasChangedPassword || false,
      photo: i.photo || "",
      birthPlace: i.birthPlace || "",
      birthDate: i.birthDate || "",
      room: i.room || "",
      session: i.session || "",
      examNumber: i.examNumber || "",
      resetRequested: i.resetRequested || "",
      examUsername: i.examUsername || "",
      examPassword: i.examPassword || "",
    } as any;
  }, []);

  // TAHAP 1 (critical): data ringan yang wajib ada sebelum UI render.
  // Students TIDAK ikut di sini — 10k records bisa menggantung Promise.all
  // dan membuat setLoading(false) tidak pernah dipanggil (UI stuck).
  const initCritical = useCallback(async () => {
    try {
      setLoading(true);
      // Disable auto-cancellation globally to prevent AbortErrors during parallel fetches
      pb.autoCancellation(false);

      const [tData, cData, sMapel, eCount, qCount, rCount, sCount] = await Promise.all([
        pb.collection("teachers").getFullList({ sort: '-created' }),
        pb.collection("classes").getFullList({ sort: '-created' }),
        pb.collection("subjects").getFullList({ sort: '-created' }),
        pb.collection("exams").getList(1, 1).then(res => res.totalItems).catch(() => 0),
        pb.collection("questions").getList(1, 1).then(res => res.totalItems).catch(() => 0),
        pb.collection("exam_rooms").getList(1, 1, { filter: 'status != "archive"' }).then(res => res.totalItems).catch(() => 0),
        pb.collection("students").getList(1, 1).then(res => res.totalItems).catch(() => 0),
      ]);

      setTeachers(tData.map(i => ({ ...i, id: i.id } as any)));
      setClasses(cData.map(i => ({ ...i, id: i.id } as any)));
      setSubjects(sMapel.map(i => ({ ...i, id: i.id } as any)));
      setExamsCount(eCount);
      setQuestionsCount(qCount);
      setRoomsCount(rCount);
      setStudentsCount(sCount);

    } finally {
      setLoading(false);
    }
  }, [pb]);

  // TAHAP 2 (lazy): students TIDAK lagi dimuat otomatis untuk semua halaman
  // admin. Daftar penuh bisa 10rb record (puluhan request) dan membebani
  // PocketBase tenant, padahal sebagian besar halaman tidak membutuhkannya.
  // Pemuatan kini hanya terjadi saat rute yang butuh students dibuka
  // (lihat effect rute di bawah) atau komponen memanggil
  // ensureStudentsLoaded(). Sekali termuat, subscription realtime menjaga
  // datanya tetap segar secara incremental (murah).
  // Aman dari race dengan realtime subscription: fetch full-list adalah
  // source of truth dan selalu menang (dieksekusi terakhir), sementara
  // event incremental yang datang lebih dulu akan tertimpa oleh data
  // terbaru dari server — state akhir tetap konsisten.
  const loadStudentsBackground = useCallback(() => {
    if (studentsLoadedRef.current || studentsLoadingRef.current) return;
    studentsLoadingRef.current = true;
    pb.collection("students").getFullList({
      sort: '-created',
      fields: STUDENT_FIELDS,
    })
      .then((stData) => {
        setStudents(stData.map(mapStudentRecord));
        setStudentsCount(stData.length);
        studentsLoadedRef.current = true;
        setStudentsLoaded(true);
      })
      .catch(err => console.error("Error loading students (background):", err))
      .finally(() => { studentsLoadingRef.current = false; });
  }, [pb, mapStudentRecord]);

  const ensureStudentsLoaded = useCallback(() => {
    loadStudentsBackground();
  }, [loadStudentsBackground]);

  // Setelah students termuat penuh, studentsCount selalu mengikuti daftar
  // lokal (termasuk mutasi CRUD & event realtime incremental).
  useEffect(() => {
    if (studentsLoaded) setStudentsCount(students.length);
  }, [students, studentsLoaded]);

  // Rute-rute admin yang benar-benar membutuhkan daftar students penuh.
  const location = useLocation();
  useEffect(() => {
    const p = location.pathname;
    const needsStudents =
      p.startsWith("/admin/student") ||
      p.startsWith("/admin/cetak-kartu") ||
      p.startsWith("/admin/alumni") ||
      p.startsWith("/admin/classes") ||
      p.startsWith("/admin/monitoring") ||
      p.startsWith("/admin/penilaian") ||
      p.startsWith("/admin/ruang-ujian");
    if (needsStudents) loadStudentsBackground();
  }, [location.pathname, loadStudentsBackground]);

  useEffect(() => {
    let unsubscribeTeachers: any, unsubscribeClasses: any, unsubscribeSubjects: any, unsubscribeStudents: any;
    let unsubscribeExams: any, unsubscribeRooms: any, unsubscribeQuestions: any;

    const setup = async () => {
      pb.autoCancellation(false);
      // Tahap 1: data kritis (ringan) → UI boleh render.
      await initCritical();

      // Students TIDAK dimuat di sini lagi — pemuatan penuh kini lazy
      // per rute (lihat effect rute) agar halaman ringan tidak ikut
      // menanggung tarikan 10rb record.

      // Subscribe with incremental updates instead of initAll (re-fetch everything)
      unsubscribeTeachers = await pb.collection("teachers").subscribe("*", (e) => {
        if (e.action === "create") {
          setTeachers(prev => prev.find(i => i.id === e.record.id) ? prev : [e.record as any, ...prev]);
        }
        if (e.action === "update") setTeachers(prev => prev.map(item => item.id === e.record.id ? { ...item, ...e.record } as any : item));
        if (e.action === "delete") setTeachers(prev => prev.filter(item => item.id !== e.record.id));
      });

      unsubscribeClasses = await pb.collection("classes").subscribe("*", (e) => {
        if (e.action === "create") {
          setClasses(prev => prev.find(i => i.id === e.record.id) ? prev : [e.record as any, ...prev]);
        }
        if (e.action === "update") setClasses(prev => prev.map(item => item.id === e.record.id ? { ...item, ...e.record } as any : item));
        if (e.action === "delete") setClasses(prev => prev.filter(item => item.id !== e.record.id));
      });

      unsubscribeSubjects = await pb.collection("subjects").subscribe("*", (e) => {
        if (e.action === "create") {
          setSubjects(prev => prev.find(i => i.id === e.record.id) ? prev : [e.record as any, ...prev]);
        }
        if (e.action === "update") setSubjects(prev => prev.map(item => item.id === e.record.id ? { ...item, ...e.record } as any : item));
        if (e.action === "delete") setSubjects(prev => prev.filter(item => item.id !== e.record.id));
      });

      unsubscribeStudents = await pb.collection("students").subscribe("*", (e) => {
        if (e.action === "create") {
          setStudents(prev => {
            if (prev.find(i => i.id === e.record.id)) return prev;
            return [mapStudentRecord(e.record), ...prev];
          });
        }
        if (e.action === "update") {
          const m = mapStudentRecord(e.record);
          setStudents(prev => prev.map(item => item.id === e.record.id ? m : item));
        }
        if (e.action === "delete") setStudents(prev => prev.filter(item => item.id !== e.record.id));
      });

      // Count Sync Subscriptions
      unsubscribeExams = await pb.collection("exams").subscribe("*", async (e) => {
        console.log("🔔 Realtime Exam Event:", e.action);
        if (e.action === "create" || e.action === "delete") {
          const res = await pb.collection("exams").getList(1, 1).catch(() => ({ totalItems: 0 }));
          setExamsCount(res.totalItems);
        }
      });

      unsubscribeRooms = await pb.collection("exam_rooms").subscribe("*", async (e) => {
        console.log("🔔 Realtime Room Event:", e.action);
        if (e.action === "create" || e.action === "delete" || e.action === "update") {
          const res = await pb.collection("exam_rooms").getList(1, 1, { filter: 'status != "archive"' }).catch(() => ({ totalItems: 0 }));
          setRoomsCount(res.totalItems);
        }
      });

      unsubscribeQuestions = await pb.collection("questions").subscribe("*", async (e) => {
        console.log("🔔 Realtime Question Event:", e.action);
        if (e.action === "create" || e.action === "delete") {
          const res = await pb.collection("questions").getList(1, 1).catch(() => ({ totalItems: 0 }));
          setQuestionsCount(res.totalItems);
        }
      });
    };

    setup();
    return () => {
      if (unsubscribeTeachers) unsubscribeTeachers();
      if (unsubscribeClasses) unsubscribeClasses();
      if (unsubscribeSubjects) unsubscribeSubjects();
      if (unsubscribeStudents) unsubscribeStudents();
      if (unsubscribeExams) unsubscribeExams();
      if (unsubscribeRooms) unsubscribeRooms();
      if (unsubscribeQuestions) unsubscribeQuestions();
    };
  }, [pb, initCritical, loadStudentsBackground]);

  const settingsIdRef = useRef<string | null>(null);

  const applySettingsRecord = useCallback((s: any) => {
    if (!s) return;
    if (s.id) settingsIdRef.current = s.id;
    setUniversalToken(s.universal_token || "");
    setTokenUpdatedAt(s.universal_token_updated_at || s.updated || "");
    setTeacherFullAccess(s.teacher_full_access ?? s.teacherFullAccess ?? false);
    setTeacherAIAccess(s.teacher_ai_access ?? false);
    const defPeriod = getDefaultAcademicPeriod();
    const resolvedActiveYear = normalizeAcademicYear(s.active_academic_year) || defPeriod.academicYear;
    setActiveAcademicYear(resolvedActiveYear);
    setActiveSemester(normalizeSemester(s.active_semester) || defPeriod.semester);
    const parsedYears = parseStringArraySetting(s.academic_years);
    setManagedAcademicYears(
      parsedYears.length > 0
        ? getAcademicYearOptions(parsedYears, [], resolvedActiveYear)
        : getAcademicYearOptions(getDefaultManagedAcademicYears(), [], resolvedActiveYear)
    );
    setManagedExamGroups(getStructuredGroupOptions(parseStringArraySetting(s.exam_groups)));
  }, []);

  const fetchSettings = useCallback(async () => {
    if (!pb) return;
    try {
      pb.autoCancellation(false);
      const res = await pb.collection('settings').getList(1, 1, { sort: 'created', requestKey: null });
      if (res.items.length > 0) {
        applySettingsRecord(res.items[0]);
      }
    } catch (e) {
      console.error("❌ Error fetching settings/time:", e);
    }
  }, [pb, applySettingsRecord]);

  // --- Universal Token & Settings Sync ---
  useEffect(() => {
    fetchSettings();

    // Subscribe ke perubahan dan langsung update state untuk record settings kanonis
    const unsubscribe = pb.collection('settings').subscribe("*", (e) => {
      if (e.action === "update" || e.action === "create") {
        if (settingsIdRef.current && e.record.id !== settingsIdRef.current) return;
        applySettingsRecord(e.record);
      } else {
        fetchSettings();
      }
    });

    // Resync saat tab/laptop kembali aktif atau berkala tiap 60 dtk (pulih bila SSE WebSocket sempat putus)
    const syncInterval = setInterval(fetchSettings, 60000);
    const onVisible = () => {
      if (document.visibilityState === "visible") fetchSettings();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearInterval(syncInterval);
      document.removeEventListener("visibilitychange", onVisible);
      unsubscribe.then(unsub => unsub()).catch(() => {});
    };
  }, [pb, fetchSettings, applySettingsRecord]);

  // 🕒 Sinkronisasi waktu server: offset diambil dari header Date /api/health,
  // disegarkan berkala + setiap tab aktif lagi. Jam perangkat yang meleset,
  // terkoreksi NTP, atau berpindah zona tidak lagi menggeser jam aplikasi
  // (topbar & hitung mundur token sama-sama memakai waktu server).
  useEffect(() => {
    if (!pb) return;
    let cancelled = false;
    const syncTime = async () => {
      try {
        const res = await fetch(`${pb.baseUrl}/api/health`, { method: 'GET' });
        const serverDateStr = res.headers.get('Date');
        if (!cancelled && serverDateStr) {
          setServerOffset(Date.now() - new Date(serverDateStr).getTime());
        }
      } catch { /* gagal sinkron: pertahankan offset terakhir */ }
    };
    syncTime();
    const iv = setInterval(syncTime, 5 * 60 * 1000);
    const onVis = () => { if (document.visibilityState === 'visible') syncTime(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [pb]);

  useEffect(() => {
    if (!tokenUpdatedAt) return;
    let isUpdating = false;
    let unmounted = false;

    const timer = setInterval(async () => {
      // Gunakan waktu client yang dikoreksi dengan offset server
      const now = Date.now() - serverOffset;
      const updatedDate = new Date(tokenUpdatedAt).getTime();
      const nextUpdate = updatedDate + 10 * 60 * 1000;
      const diff = nextUpdate - now;

      if (diff <= 0) {
        setTimeLeft(prev => prev === "00:00" ? prev : "00:00");

        if (!isUpdating) {
          isUpdating = true;
          try {
            // /api/rotate-token bersifat atomik & idempoten per 9m30s di server:
            // dua laptop yang menembak bersamaan tetap menerima token yang sama persis.
            const res = await fetch(`${pb.baseUrl}/api/rotate-token`, { method: "POST" });
            if (res.ok) {
              const data = await res.json().catch(() => null);
              if (!unmounted && data?.token) {
                setUniversalToken(data.token);
                if (data.updated_at) setTokenUpdatedAt(data.updated_at);
                return;
              }
            }
            if (!unmounted) await fetchSettings();
          } catch {
            if (!unmounted) await fetchSettings();
          } finally {
            setTimeout(() => { isUpdating = false; }, 3000);
          }
        }
      } else {
        const m = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
        const s = Math.floor((diff % (1000 * 60)) / 1000);
        const formatted = `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
        setTimeLeft(prev => prev === formatted ? prev : formatted);
      }
    }, 1000);
    return () => {
      unmounted = true;
      clearInterval(timer);
    };
  }, [tokenUpdatedAt, serverOffset, pb, fetchSettings]);

  // --- Teacher Actions ---
  const createTeacher = async (payload: TeacherPayload) => {
    const defaultPass = "12345678";

    let safeUsername = (payload.username || "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (safeUsername.length < 3) {
      const codePart = (payload.code || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
      safeUsername = codePart ? `guru_${codePart}` : `guru_${Math.floor(100 + Math.random() * 900)}`;
    }
    const cleanPayload = { ...payload, username: safeUsername };

    // 1. Create Teacher Data Record (including username)
    const teacherRecord = await pb.collection("teachers").create(cleanPayload);
    setTeachers(prev => prev.find(i => i.id === teacherRecord.id) ? prev : [teacherRecord as any, ...prev]);

    // 2. Create Auth User Record for the Teacher using the provided username
    try {
      await pb.collection("users").create({
        username: safeUsername,
        password: defaultPass,
        passwordConfirm: defaultPass,
        name: cleanPayload.name,
        role: "teacher",
        teacherId: teacherRecord.id,
        hasChangedPassword: false,
      });
    } catch (err) {
      console.warn("User account creation warning:", err);
    }
  };

  const updateTeacher = async (id: string, payload: Partial<TeacherPayload>) => {
    const record = await pb.collection("teachers").update(id, payload);
    setTeachers(prev => prev.map(item => item.id === id ? { ...item, ...record } as any : item));
    // Also update name/username in users if changed
    try {
      const userRec = await pb.collection("users").getFirstListItem(`teacherId="${id}"`);
      if (userRec) {
        const updateData: any = {};
        if (payload.name) updateData.name = payload.name;
        if (payload.username) updateData.username = payload.username;

        if (Object.keys(updateData).length > 0) {
          await pb.collection("users").update(userRec.id, updateData);
        }
      }
    } catch (e) { }
  };

  const deleteTeacher = async (id: string) => {
    // Delete user account first if exists
    try {
      const userRec = await pb.collection("users").getFirstListItem(`teacherId="${id}"`);
      if (userRec) await pb.collection("users").delete(userRec.id);
    } catch (e) { }
    await pb.collection("teachers").delete(id);
    setTeachers(prev => prev.filter(item => item.id !== id));
  };

  const resetUserPassword = async (userId: string) => {
    const defaultPass = "12345678";
    await pb.collection("users").update(userId, {
      password: defaultPass,
      passwordConfirm: defaultPass,
      hasChangedPassword: false,
    });
  };

  // --- Class Actions ---
  const createClass = async (payload: ClassPayload) => {
    const record = await pb.collection("classes").create(payload);
    setClasses(prev => prev.find(i => i.id === record.id) ? prev : [record as any, ...prev]);
  };
  const updateClass = async (id: string, payload: Partial<ClassPayload>) => {
    const record = await pb.collection("classes").update(id, payload);
    setClasses(prev => prev.map(item => item.id === id ? { ...item, ...record } as any : item));
  };
  const deleteClass = async (id: string) => {
    await pb.collection("classes").delete(id);
    setClasses(prev => prev.filter(item => item.id !== id));
  };

  // --- Subject Actions ---
  const createSubject = async (payload: SubjectPayload) => {
    const record = await pb.collection("subjects").create(payload);
    setSubjects(prev => prev.find(i => i.id === record.id) ? prev : [record as any, ...prev]);
  };
  const updateSubject = async (id: string, payload: Partial<SubjectPayload>) => {
    const record = await pb.collection("subjects").update(id, payload);
    setSubjects(prev => prev.map(item => item.id === id ? { ...item, ...record } as any : item));
  };
  const deleteSubject = async (id: string) => {
    await pb.collection("subjects").delete(id);
    setSubjects(prev => prev.filter(item => item.id !== id));
  };

  // --- Student Actions ---
  const createStudent = async (payload: StudentPayload) => {
    const defaultPass = "12345678";
    const record = await pb.collection("students").create({
      username: payload.nisn,
      password: defaultPass,
      passwordConfirm: defaultPass,
      name: payload.name,
      gender: payload.gender || "L",
      classId: payload.classId,
      classid: payload.classId, // backup for lowercase field
      hasChangedPassword: false,
      photo: payload.photo || "",
      birthPlace: payload.birthPlace || "",
      birthDate: payload.birthDate || "",
      room: payload.room || "",
      session: payload.session || "",
      examNumber: payload.examNumber || "",
    });
    setStudents(prev => {
      if (prev.find(i => i.id === record.id)) return prev;
      const m = {
        ...record,
        id: record.id,
        nisn: record.username || record.nisn,
        gender: record.gender || "L",
        classId: record.classId || record.classid,
        photo: record.photo || "",
        birthPlace: record.birthPlace || "",
        birthDate: record.birthDate || "",
        room: record.room || "",
        session: record.session || "",
        examNumber: record.examNumber || "",
      } as any;
      return [m, ...prev];
    });
  };
  const updateStudent = async (id: string, payload: Partial<StudentPayload>) => {
    const updateData: any = {};
    if (payload.name !== undefined) updateData.name = payload.name;
    if (payload.nisn !== undefined) updateData.username = payload.nisn;
    if (payload.gender !== undefined) updateData.gender = payload.gender;
    if (payload.classId !== undefined) {
      updateData.classId = payload.classId;
      updateData.classid = payload.classId;
    }
    if (payload.photo !== undefined) updateData.photo = payload.photo;
    if (payload.birthPlace !== undefined) updateData.birthPlace = payload.birthPlace;
    if (payload.birthDate !== undefined) updateData.birthDate = payload.birthDate;
    if (payload.room !== undefined) updateData.room = payload.room;
    if (payload.session !== undefined) updateData.session = payload.session;
    if (payload.examNumber !== undefined) updateData.examNumber = payload.examNumber;
    if (payload.examUsername !== undefined) updateData.examUsername = payload.examUsername;
    if (payload.examPassword !== undefined) updateData.examPassword = payload.examPassword;

    const record = await pb.collection("students").update(id, updateData);
    setStudents(prev => {
      const m = {
        ...record,
        id: record.id,
        nisn: record.username || record.nisn,
        gender: record.gender || "L",
        classId: record.classId || record.classid,
        hasChangedPassword: record.hasChangedPassword || false,
        photo: record.photo || "",
        birthPlace: record.birthPlace || "",
        birthDate: record.birthDate || "",
        room: record.room || "",
        session: record.session || "",
        examNumber: record.examNumber || "",
      } as any;
      return prev.map(item => item.id === id ? m : item);
    });
  };
  const deleteStudent = async (id: string) => {
    await pb.collection("students").delete(id);
    setStudents(prev => prev.filter(item => item.id !== id));
  };
  const resetStudentPassword = async (id: string) => {
    const defaultPass = "12345678";
    await pb.collection("students").update(id, {
      password: defaultPass,
      passwordConfirm: defaultPass,
      hasChangedPassword: false,
      activeSessionId: "",
      fastHash: "", // Clear agar migrasi otomatis via bcrypt saat login berikutnya
      resetRequested: "",
    });
    setStudents(prev => prev.map(item => item.id === id ? { ...item, hasChangedPassword: false, resetRequested: "" } : item));
  };
  const dismissResetRequest = async (id: string) => {
    await pb.collection("students").update(id, {
      resetRequested: "",
    });
    setStudents(prev => prev.map(item => item.id === id ? { ...item, resetRequested: "" } : item));
  };
  const resetStudentPasswordBatch = async (studentIds: string[], onProgress?: (current: number, total: number) => void) => {
    const defaultPass = "12345678";
    const chunkSize = 10;
    for (let i = 0; i < studentIds.length; i += chunkSize) {
      const chunk = studentIds.slice(i, i + chunkSize);
      await Promise.all(chunk.map(id => pb.collection("students").update(id, {
        password: defaultPass,
        passwordConfirm: defaultPass,
        hasChangedPassword: false,
        activeSessionId: "",
        fastHash: "", // Clear agar migrasi otomatis via bcrypt saat login berikutnya
        resetRequested: "",
      })));
      if (onProgress) {
        onProgress(Math.min(i + chunkSize, studentIds.length), studentIds.length);
      }
    }
    setStudents(prev => prev.map(student =>
      studentIds.includes(student.id) ? { ...student, hasChangedPassword: false, resetRequested: "" } : student
    ));
  };
  const updateStudentClassBatch = async (studentIds: string[], newClassId: string) => {
    const chunkSize = 10;
    for (let i = 0; i < studentIds.length; i += chunkSize) {
      const chunk = studentIds.slice(i, i + chunkSize);
      await Promise.all(chunk.map(id => pb.collection("students").update(id, {
        classId: newClassId,
        classid: newClassId
      })));
    }
    setStudents(prev => prev.map(student =>
      studentIds.includes(student.id) ? { ...student, classId: newClassId, classid: newClassId } : student
    ));
  };
  const deleteStudentsBatch = async (studentIds: string[]) => {
    const chunkSize = 10;
    for (let i = 0; i < studentIds.length; i += chunkSize) {
      const chunk = studentIds.slice(i, i + chunkSize);
      await Promise.all(chunk.map(id => pb.collection("students").delete(id)));
    }
    setStudents(prev => prev.filter(student => !studentIds.includes(student.id)));
  };

  const regenerateExamCredentials = async (id: string, prefix = "TU") => {
    try {
      const res = await fetch(`${pb.baseUrl}/api/student/generate-exam-credentials`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": pb.authStore.token
        },
        body: JSON.stringify({ studentIds: [id], prefix, onlyEmpty: false }),
      });
      if (res.ok) {
        const data = await res.json();
        const cred = data.credentials?.[0];
        if (cred) {
          setStudents(prev => prev.map(item => item.id === id ? {
            ...item,
            examUsername: cred.examUsername,
            examPassword: cred.examPassword
          } : item));
          return { examUsername: cred.examUsername, examPassword: cred.examPassword };
        }
      }
    } catch (_) { }

    const student = students.find(s => s.id === id);
    const nisn = student?.nisn || (student as any)?.username || id.substring(0, 8);
    const creds = generateExamCredentials(nisn, prefix);

    await pb.collection("students").update(id, {
      examUsername: creds.examUsername,
      examPassword: creds.examPassword,
    });

    setStudents(prev => prev.map(item => item.id === id ? {
      ...item,
      examUsername: creds.examUsername,
      examPassword: creds.examPassword
    } : item));

    return creds;
  };

  const regenerateExamCredentialsBatch = async (
    studentIds: string[],
    prefix = "TU",
    onProgress?: (current: number, total: number) => void
  ) => {
    let usedFastEndpoint = false;
    try {
      const res = await fetch(`${pb.baseUrl}/api/student/generate-exam-credentials`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": pb.authStore.token
        },
        body: JSON.stringify({ studentIds, prefix, onlyEmpty: false }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.credentials && Array.isArray(data.credentials)) {
          const credsMap = new Map<string, { examUsername: string; examPassword: string }>(
            data.credentials.map((c: any) => [c.id, { examUsername: c.examUsername, examPassword: c.examPassword }])
          );
          setStudents(prev => prev.map(item => {
            const found = credsMap.get(item.id);
            if (found) {
              return { ...item, examUsername: found.examUsername, examPassword: found.examPassword };
            }
            return item;
          }));
        }
        usedFastEndpoint = true;
      } else {
        const errJson = await res.json().catch(() => null);
        console.warn("[REGENERATE_CREDS] Fast endpoint returned non-ok:", res.status, errJson);
      }
    } catch (err) {
      console.warn("[REGENERATE_CREDS] Fast endpoint fetch error:", err);
    }

    if (usedFastEndpoint) {
      if (onProgress) onProgress(studentIds.length, studentIds.length);
      return;
    }

    const chunkSize = 25;
    const studentMap = new Map(students.map(s => [s.id, s]));
    const updatedMap: Record<string, { examUsername: string; examPassword: string }> = {};

    for (let i = 0; i < studentIds.length; i += chunkSize) {
      const chunk = studentIds.slice(i, i + chunkSize);
      await Promise.all(chunk.map(async (id) => {
        const student = studentMap.get(id);
        const nisn = student?.nisn || (student as any)?.username || id.substring(0, 8);
        const creds = generateExamCredentials(nisn, prefix);
        updatedMap[id] = creds;
        await pb.collection("students").update(id, {
          examUsername: creds.examUsername,
          examPassword: creds.examPassword,
        });
      }));

      if (onProgress) {
        onProgress(Math.min(i + chunkSize, studentIds.length), studentIds.length);
      }
    }

    setStudents(prev => prev.map(item => {
      const creds = updatedMap[item.id];
      if (creds) {
        return { ...item, examUsername: creds.examUsername, examPassword: creds.examPassword };
      }
      return item;
    }));
  };

  return (
    <ExamDataContext.Provider
      value={{
        teachers,
        classes,
        subjects,
        students,
        studentsCount,
        studentsLoaded,
        ensureStudentsLoaded,
        examsCount,
        questionsCount,
        roomsCount,
        loading,
        createTeacher, updateTeacher, deleteTeacher,
        createClass, updateClass, deleteClass,
        createSubject, updateSubject, deleteSubject,
        createStudent, updateStudent, deleteStudent, resetStudentPassword, resetStudentPasswordBatch, dismissResetRequest, resetUserPassword, updateStudentClassBatch, deleteStudentsBatch, regenerateExamCredentials, regenerateExamCredentialsBatch,
        universalToken, timeLeft, teacherFullAccess, teacherAIAccess, activeAcademicYear, activeSemester, managedAcademicYears, managedExamGroups, serverOffset
      }}
    >
      {children}
    </ExamDataContext.Provider>
  );
};

export const useExamData = () => {
  const context = useContext(ExamDataContext);
  if (context === undefined) {
    throw new Error("useExamData must be used within a ExamDataProvider");
  }
  return context;
};
