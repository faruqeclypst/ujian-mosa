import { TooltipProvider } from "./components/ui/tooltip";
import { Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { IconContext } from "@phosphor-icons/react";
import { lazyWithRetry } from "./lib/lazyWithRetry";
import { PageLoadingFallback, RouteErrorBoundary } from "./components/layout/RouteErrorBoundary";

import AdminLayout from "./components/layout/AdminLayout";
import LoadingScreen from "./components/layout/LoadingScreen";
import { useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import { SidebarProvider } from "./context/SidebarContext";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import ChangePasswordPage from "./pages/ChangePasswordPage";
import ProfilePage from "./pages/ProfilePage";
import { ToastProvider } from "./components/ui/toast";

import { TenantProvider, useTenant } from "./context/TenantContext";
import { StudentAuthProvider, useStudentAuth } from "./context/StudentAuthContext";
import { AuthProvider } from "./context/AuthContext";
import { masterPb } from "./lib/pocketbase";
import ExambroGuard from "./components/auth/ExambroGuard";
import AppVersionGuard from "./components/auth/AppVersionGuard";
import OfflineServerGuard from "./components/auth/OfflineServerGuard";
import StudentLoginPage from "./pages/student/StudentLoginPage";
import GoogleAuthCallbackPage from "./pages/GoogleAuthCallbackPage";

const StudentDashboardPage = lazyWithRetry(() => import("./pages/student/StudentDashboardPage"));
const StudentProfilePage = lazyWithRetry(() => import("./pages/student/StudentProfilePage"));
const CBTPage = lazyWithRetry(() => import("./pages/student/CBTPage"));
const InterestSurveyPage = lazyWithRetry(() => import("./pages/student/InterestSurveyPage"));
const VerifyStudentCardPage = lazyWithRetry(() => import("./pages/student/VerifyStudentCardPage"));

import NotFoundPage from "./pages/NotFoundPage";
import { SplashScreen } from "@capacitor/splash-screen";
import { Capacitor } from "@capacitor/core";
import { getAppId, isBrowserApp } from "./lib/appVariant";

// Admin pages
const DashboardPage = lazyWithRetry(() => import("./pages/DashboardPage"));
const TeachersPage = lazyWithRetry(() => import("./pages/TeachersPage"));
const SubjectsPage = lazyWithRetry(() => import("./pages/SubjectsPage"));
const ClassesPage = lazyWithRetry(() => import("./pages/ClassesPage"));
const StudentsPage = lazyWithRetry(() => import("./pages/StudentsPage"));
const PrintExamCardsPage = lazyWithRetry(() => import("./pages/admin/PrintExamCardsPage"));
const AlumniPage = lazyWithRetry(() => import("./pages/AlumniPage"));
const UsersPage = lazyWithRetry(() => import("./pages/UsersPage"));
const SettingsPage = lazyWithRetry(() => import("./pages/SettingsPage"));
const ExamsPage = lazyWithRetry(() => import("./pages/admin/ExamsPage"));
const QuestionsPage = lazyWithRetry(() => import("./pages/admin/QuestionsPage"));
const QuestionFormPage = lazyWithRetry(() => import("./pages/admin/QuestionFormPage"));
const ExamRoomsPage = lazyWithRetry(() => import("./pages/admin/ExamRoomsPage"));
const MonitoringPage = lazyWithRetry(() => import("./pages/admin/MonitoringPage"));
const GradingPage = lazyWithRetry(() => import("./pages/admin/GradingPage"));
const StudentGradingDetailPage = lazyWithRetry(() => import("./pages/admin/StudentGradingDetailPage"));
const GuidePage = lazyWithRetry(() => import("./pages/admin/GuidePage"));
const ItemAnalysisPage = lazyWithRetry(() => import("./pages/admin/ItemAnalysisPage"));
const TokenViewPage = lazyWithRetry(() => import("./pages/TokenViewPage"));
const SchoolInvoicePage = lazyWithRetry(() => import("./pages/admin/SchoolInvoicePage"));
const ServerStatusPage = lazyWithRetry(() => import("./pages/admin/ServerStatusPage"));
const ExamSimulatePage = lazyWithRetry(() => import("./pages/admin/ExamSimulatePage"));
const DownloadAppsPage = lazyWithRetry(() => import("./pages/tenant/DownloadAppsPage"));
const VerifyDocumentPage = lazyWithRetry(() => import("./pages/public/VerifyDocumentPage"));

// Landing & SaaS pages
import LandingPage from "./pages/landing/LandingPage";
import RegisterSchoolPage from "./pages/landing/RegisterSchoolPage";
import FeaturesPage from "./pages/landing/FeaturesPage";
import SchoolNotFoundPage from "./pages/landing/SchoolNotFoundPage";
import SchoolSuspendedPage from "./pages/landing/SchoolSuspendedPage";
import SuperAdminLoginPage from "./pages/superadmin/SuperAdminLoginPage";
import SuperAdminDashboard from "./pages/superadmin/SuperAdminDashboard";
import SelectSchoolPage from "./pages/landing/SelectSchoolPage";
const CustomBrowserPage = lazyWithRetry(() => import("./pages/browser/CustomBrowserPage"));

import { ExamDataProvider } from "./context/ExamDataContext";
import CapacitorOverlay from "./components/auth/CapacitorOverlay";

const isPreloaderVisible = () => {
  if (typeof document === "undefined") return false;
  const el = document.getElementById("preloader");
  return Boolean(el && !el.classList.contains("preloader-hidden"));
};

// Helper to smoothly dismiss initial HTML preloader without flickering/restarting
const hidePreloader = () => {
  const el = document.getElementById("preloader");
  if (el && !el.classList.contains("preloader-hidden")) {
    el.classList.add("preloader-hidden");
    setTimeout(() => {
      try {
        el.remove();
      } catch (_) { }
    }, 350);
  }
};

// Helper untuk memperbarui favicon tab browser secara dinamis sesuai identitas sekolah
const updateFavicon = (url?: string | null) => {
  if (typeof document === "undefined") return;
  const targetHref = url && url.trim() ? url.trim() : "/favicon.png";
  let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  if (link.getAttribute("href") !== targetHref) {
    link.href = targetHref;
  }
};

// ============================================================
// Guards
// ============================================================
const StudentAuthGuard = ({ children }: { children: React.ReactNode }) => {
  const { student, loading } = useStudentAuth();
  if (loading) return <LoadingScreen />;
  if (!student) return <Navigate to="/exam" replace />;
  return <>{children}</>;
};

const AdminOnlyRoute = ({ children }: { children: React.ReactNode }) => {
  const { role, loading } = useAuth();
  if (loading) return <PageLoadingFallback />;
  if (role !== "admin") return <Navigate to="/admin" replace />;
  return <>{children}</>;
};

// ============================================================
// School App Content (when on a school subdomain)
// ============================================================
const SchoolAppContent = () => {
  const { user, loading: adminLoading } = useAuth();
  const { student, loading: studentLoading } = useStudentAuth();
  const { school, notFound, inactive, subscriptionStatus, loading: tenantLoading, pb } = useTenant();
  const location = useLocation();
  const isAdminRoute = location.pathname.startsWith("/admin");

  useEffect(() => {
    if (school) {
      document.title = `EXAMKU - ${school.name}`;
      const logoUrl = school.logo_url
        ? (school.logo_url.startsWith("http") || school.logo_url.startsWith("data:")
            ? school.logo_url
            : masterPb.files.getUrl(school as any, school.logo_url))
        : null;

      if (logoUrl) {
        updateFavicon(logoUrl);
      } else if (pb) {
        pb.collection("settings").getList(1, 1).then((res) => {
          if (res.items.length > 0) {
            const s = res.items[0];
            const tenantLogo = s.logoUrl || s.logo;
            if (tenantLogo) {
              const resolved = (tenantLogo.startsWith("http") || tenantLogo.startsWith("data:"))
                ? tenantLogo
                : pb.files.getUrl(s, tenantLogo);
              updateFavicon(resolved);
              return;
            }
          }
          updateFavicon("/favicon.png");
        }).catch(() => {
          updateFavicon("/favicon.png");
        });
      } else {
        updateFavicon("/favicon.png");
      }
    } else {
      updateFavicon("/favicon.png");
    }

    if (Capacitor.isNativePlatform()) {
      SplashScreen.hide().catch(err => console.warn("Splash hide error:", err));
    }
  }, [school, pb]);

  const isStudentRoute = location.pathname.startsWith("/exam") || location.pathname.startsWith("/cbt") || location.pathname.startsWith("/minat-bakat");
  const isPublicRoute = location.pathname.startsWith("/verifikasi-kartu") || location.pathname.startsWith("/verify-card") || location.pathname.startsWith("/validasi-dokumen") || location.pathname.startsWith("/verify-doc") || location.pathname.startsWith("/unduh") || location.pathname.startsWith("/token-view");

  // Route-aware auth loading: Rute publik tidak perlu menunggu auth, rute siswa hanya menunggu studentLoading, rute admin hanya menunggu adminLoading
  const isCurrentAuthLoading = isPublicRoute ? false : isAdminRoute ? adminLoading : isStudentRoute ? studentLoading : (adminLoading && studentLoading);

  useEffect(() => {
    if (!tenantLoading && !isCurrentAuthLoading) {
      hidePreloader();
    }
  }, [tenantLoading, isCurrentAuthLoading]);

  if (tenantLoading) {
    return isPreloaderVisible() ? null : <LoadingScreen />;
  }
  if (notFound || inactive) return <SchoolNotFoundPage />;

  // Jika sekolah dalam status ditangguhkan (> H+3 masa tenggang lewat atau dinonaktifkan):
  // Rute siswa diarahkan ke SchoolSuspendedPage. Rute admin tetap terbuka agar admin bisa bayar invoice.
  if (subscriptionStatus?.isSuspended && !isAdminRoute) {
    return <SchoolSuspendedPage />;
  }

  // Saat ditangguhkan, admin hanya boleh membuka halaman Invoice & Pengaturan
  // (untuk perpanjangan layanan). URL admin lain dialihkan ke Invoice.
  if (subscriptionStatus?.isSuspended && isAdminRoute) {
    const path = location.pathname.replace(/\/+$/, "") || "/admin";
    const allowedPrefixes = ["/admin/invoice", "/admin/pengaturan", "/admin/change-password"];
    const isLoginPage = path === "/admin" && !user;
    const isAllowed =
      isLoginPage || allowedPrefixes.some((p) => path === p || path.startsWith(p + "/"));
    if (!isAllowed) {
      return <Navigate to={user ? "/admin/invoice" : "/admin"} replace />;
    }
  }

  return (
    <OfflineServerGuard>
      {isCurrentAuthLoading ? (
        isPreloaderVisible() ? null : <LoadingScreen />
      ) : (
        <RouteErrorBoundary resetKey={location.pathname + location.search}>
          <Suspense fallback={<LoadingScreen />}>
            <Routes>
            {/* Siswa — /exam */}
            <Route
              path="/exam"
              element={
                <ExambroGuard>
                  {student && (student.hasChangedPassword || (typeof window !== "undefined" && sessionStorage.getItem("logged_via_exam_credentials") === "true")) ? (
                    <StudentDashboardPage />
                  ) : (
                    <StudentLoginPage />
                  )}
                </ExambroGuard>
              }
            />
            <Route
              path="/exam/profile"
              element={
                <ExambroGuard>
                  <StudentAuthGuard><StudentProfilePage /></StudentAuthGuard>
                </ExambroGuard>
              }
            />
            <Route
              path="/cbt"
              element={
                <ExambroGuard>
                  <StudentAuthGuard><CBTPage /></StudentAuthGuard>
                </ExambroGuard>
              }
            />
            <Route
              path="/cbt/:roomId"
              element={
                <ExambroGuard>
                  <StudentAuthGuard><CBTPage /></StudentAuthGuard>
                </ExambroGuard>
              }
            />
            <Route
              path="/minat-bakat"
              element={
                <ExambroGuard>
                  <StudentAuthGuard><InterestSurveyPage /></StudentAuthGuard>
                </ExambroGuard>
              }
            />

            {/* Admin — /admin */}
            <Route path="/admin/register" element={user ? <Navigate to="/admin" replace /> : <RegisterPage />} />
            <Route path="/admin/change-password" element={user ? <ChangePasswordPage /> : <Navigate to="/admin" replace />} />
            <Route path="/admin/profile" element={user ? <ProfilePage /> : <Navigate to="/admin" replace />} />

            <Route
              path="/admin"
              element={
                adminLoading ? (
                  <LoadingScreen />
                ) : (user && user.hasChangedPassword) ? (
                  <ExamDataProvider>
                    <AdminLayout />
                  </ExamDataProvider>
                ) : (
                  <LoginPage />
                )
              }
            >
              <Route index element={<DashboardPage />} />
              <Route path="subjects" element={<AdminOnlyRoute><SubjectsPage /></AdminOnlyRoute>} />
              <Route path="teachers" element={<AdminOnlyRoute><TeachersPage /></AdminOnlyRoute>} />
              <Route path="student" element={<StudentsPage />} />
              <Route path="cetak-kartu" element={<AdminOnlyRoute><PrintExamCardsPage /></AdminOnlyRoute>} />
              <Route path="alumni" element={<AdminOnlyRoute><AlumniPage /></AdminOnlyRoute>} />
              <Route path="classes" element={<AdminOnlyRoute><ClassesPage /></AdminOnlyRoute>} />
              <Route path="kelola-akun" element={<AdminOnlyRoute><UsersPage /></AdminOnlyRoute>} />
              <Route path="users" element={<Navigate to="/admin/kelola-akun" replace />} />
              <Route path="bank-soal" element={<ExamsPage />} />
              <Route path="bank-soal/questions" element={<QuestionsPage />} />
              <Route path="bank-soal/questions/new" element={<QuestionFormPage />} />
              <Route path="bank-soal/questions/:questionId/edit" element={<QuestionFormPage />} />
              <Route path="ruang-ujian" element={<ExamRoomsPage />} />
              <Route path="monitoring" element={<MonitoringPage />} />
              <Route path="penilaian" element={<GradingPage />} />
              <Route path="penilaian/:studentId" element={<StudentGradingDetailPage />} />
              <Route path="panduan" element={<GuidePage />} />
              <Route path="analisis-butir-soal" element={<ItemAnalysisPage />} />
              <Route path="pengaturan" element={<AdminOnlyRoute><SettingsPage /></AdminOnlyRoute>} />
              <Route path="status-server" element={<AdminOnlyRoute><ServerStatusPage /></AdminOnlyRoute>} />
              <Route path="invoice" element={<AdminOnlyRoute><SchoolInvoicePage /></AdminOnlyRoute>} />
              <Route path="unduh-aplikasi" element={<DownloadAppsPage />} />
              <Route path="unduh" element={<DownloadAppsPage />} />
            </Route>

            {/* Root redirect */}
            <Route path="/" element={<Navigate to="/exam" replace />} />
            <Route path="/login" element={<Navigate to="/admin" replace />} />
            <Route path="/token-view" element={<TokenViewPage />} />
            <Route path="/unduh" element={<DownloadAppsPage />} />
            <Route path="/download" element={<Navigate to="/unduh" replace />} />
            <Route path="/verifikasi-kartu" element={<VerifyStudentCardPage />} />
            <Route path="/verify-card" element={<Navigate to="/verifikasi-kartu" replace />} />
            <Route path="/validasi-dokumen" element={<VerifyDocumentPage />} />
            <Route path="/verify-doc" element={<Navigate to="/validasi-dokumen" replace />} />
            {/* Simulasi ujian untuk guru — full-screen seperti CBT siswa, guard di dalam komponen */}
            <Route path="/admin/simulate/:examId" element={<ExamSimulatePage />} />
            <Route path="/auth/google/callback" element={<GoogleAuthCallbackPage />} />
            <Route path="/admin/auth/google/callback" element={<GoogleAuthCallbackPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
        </RouteErrorBoundary>
      )}
    </OfflineServerGuard>
  );
};

// ============================================================
// Landing / Super Admin Content (examku.my.id)
// ============================================================
import SuperAdminInfraPage from "./pages/superadmin/SuperAdminInfraPage";
import SuperAdminAnalyticsPage from "./pages/superadmin/SuperAdminAnalyticsPage";
import SuperAdminSettingsPage from "./pages/superadmin/SuperAdminSettingsPage";
import SuperAdminInvoicePage from "./pages/superadmin/SuperAdminInvoicePage";
import SuperAdminMultiVpsDocsPage from "./pages/superadmin/SuperAdminMultiVpsDocsPage";
import SuperAdminOfflineLicensesPage from "./pages/superadmin/SuperAdminOfflineLicensesPage";
import PublicDocsPage from "./pages/docs/PublicDocsPage";

const LandingContent = () => {
  const location = useLocation();
  useEffect(() => {
    document.title = "EXAMKU: Platform CBT Online & Mandiri untuk Sekolah";
    updateFavicon("/favicon.png");
    if (Capacitor.isNativePlatform()) {
      SplashScreen.hide().catch(() => { });
    }
    hidePreloader();
  }, []);

  return (
    <RouteErrorBoundary resetKey={location.pathname + location.search}>
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/daftar" element={<RegisterSchoolPage />} />
          <Route path="/fitur" element={<FeaturesPage />} />
          <Route path="/superadmin" element={<SuperAdminDashboard />} />
          <Route path="/super_admin" element={<Navigate to="/superadmin" replace />} />
          <Route path="/super_admin/*" element={<Navigate to="/superadmin" replace />} />
          <Route path="/superadmin/offline-licenses" element={<SuperAdminOfflineLicensesPage />} />
          <Route path="/superadmin/offline_licenses" element={<Navigate to="/superadmin/offline-licenses" replace />} />
          <Route path="/superadmin/offline" element={<Navigate to="/superadmin/offline-licenses" replace />} />
          <Route path="/superadmin/infra" element={<SuperAdminInfraPage />} />
          <Route path="/superadmin/analytics" element={<SuperAdminAnalyticsPage />} />
          <Route path="/superadmin/settings" element={<SuperAdminSettingsPage />} />
          <Route path="/superadmin/invoice" element={<SuperAdminInvoicePage />} />
          <Route path="/superadmin/multi-vps-docs" element={<SuperAdminMultiVpsDocsPage />} />
          <Route path="/superadmin/docs" element={<Navigate to="/superadmin/multi-vps-docs" replace />} />
          <Route path="/docs" element={<PublicDocsPage />} />
          <Route path="/validasi-dokumen" element={<VerifyDocumentPage />} />
          <Route path="/verify-doc" element={<Navigate to="/validasi-dokumen" replace />} />
          <Route path="/superadmin/login" element={<SuperAdminLoginPage />} />
          <Route path="/pilih-sekolah" element={<SelectSchoolPage />} />
          <Route path="/pilih sekolah" element={<SelectSchoolPage />} />
          <Route path="/pilihsekolah" element={<SelectSchoolPage />} />
          <Route path="/browser" element={<CustomBrowserPage />} />
          <Route path="/auth/google/callback" element={<GoogleAuthCallbackPage />} />
          <Route path="/admin/auth/google/callback" element={<GoogleAuthCallbackPage />} />
          <Route path="*" element={<LandingPage />} />
        </Routes>
      </Suspense>
    </RouteErrorBoundary>
  );
};

// ============================================================
// App Root — determines which experience to render
// ============================================================
const AppRouter = () => {
  const { isLandingDomain, loading } = useTenant();
  const location = useLocation();
  const [isBrowserAppMode, setIsBrowserAppMode] = useState(false);

  useEffect(() => {
    // Aplikasi browser (examku.alfaprojects.com.browser) langsung ke /browser,
    // tidak load examku. Custom URL browser untuk Google Form dll.
    getAppId().then((id) => {
      if (isBrowserApp(id) && location.pathname !== "/browser") {
        setIsBrowserAppMode(true);
      }
    });
  }, []);

  if (loading) {
    return isPreloaderVisible() ? null : <LoadingScreen />;
  }

  if (isBrowserAppMode || location.pathname === '/browser') {
    return (
      <RouteErrorBoundary resetKey={location.pathname + location.search}>
        <Suspense fallback={<LoadingScreen />}>
          <CustomBrowserPage />
        </Suspense>
      </RouteErrorBoundary>
    );
  }

  if (isLandingDomain) {
    // Jika di mobile app, paksa ke halaman pilih sekolah (simulation mode untuk localhost tetap tersedia via /pilih-sekolah)
    const isAppMode = Capacitor.isNativePlatform();
    const isSpecialRoute = location.pathname.startsWith('/superadmin') || location.pathname.startsWith('/super_admin') || location.pathname === '/daftar' || location.pathname === '/fitur' || location.pathname === '/browser' || location.pathname.startsWith('/validasi-dokumen') || location.pathname.startsWith('/verify-doc');

    if (isAppMode && location.pathname !== '/pilih-sekolah' && !isSpecialRoute) {
      return (
        <Routes>
          <Route path="*" element={<SelectSchoolPage />} />
        </Routes>
      );
    }
    return <LandingContent />;
  }

  // School subdomain — wrap with auth providers that use tenant pb
  return (
    <StudentAuthProvider>
      <SchoolAppContent />
    </StudentAuthProvider>
  );
};

const App = () => {
  useEffect(() => {
    // Safety fallback: ensure preloader is removed even if error occurs
    const timer = setTimeout(() => {
      hidePreloader();
    }, 1800);
    return () => clearTimeout(timer);
  }, []);

  return (
    <IconContext.Provider
      value={{
        weight: "bold",
        mirrored: false,
      }}
    >
      <ThemeProvider defaultTheme="light">
        <ToastProvider>
          <TooltipProvider delayDuration={150}>
          <SidebarProvider>
            <TenantProvider>
              <AuthProvider>
                <AppVersionGuard>
                  <RouteErrorBoundary>
                    <AppRouter />
                  </RouteErrorBoundary>
                  <CapacitorOverlay />
                </AppVersionGuard>
              </AuthProvider>
            </TenantProvider>
          </SidebarProvider>
        </TooltipProvider>
        </ToastProvider>
      </ThemeProvider>
    </IconContext.Provider>
  );
};

export default App;
