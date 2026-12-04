import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { fadeUp } from "../lib/motion";
import { NeonButton } from "../components/ui/NeonButton";
import { useAuth } from "../context/AuthContext";
import { useTenant } from "../context/TenantContext";

function getSchoolInitials(name?: string | null): string {
  const clean = String(name || "").trim();
  if (!clean) return "EK";
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] || ""}${words[1][0] || ""}`.toUpperCase();
}

const NotFoundPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { school, pb } = useTenant();
  const [brandName, setBrandName] = useState<string>(() => school?.name || "EXAMKU");
  const [logoUrl, setLogoUrl] = useState<string>("");
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    if (school?.name) setBrandName(school.name);
    const directLogo = (school as { logo_url?: string; logo?: string } | null)?.logo_url
      || (school as { logo_url?: string; logo?: string } | null)?.logo
      || "";
    if (directLogo && (directLogo.startsWith("http") || directLogo.startsWith("data:"))) {
      setLogoUrl(directLogo);
      setLogoError(false);
      return;
    }
    if (!pb) return;

    let cancelled = false;
    pb.collection("settings")
      .getList(1, 1)
      .then((res) => {
        if (cancelled || res.items.length === 0) return;
        const data: Record<string, unknown> = res.items[0];
        const rawLogo = String(data.logoUrl || data.logo || "");
        const resolvedLogo =
          rawLogo && !rawLogo.startsWith("http") && !rawLogo.startsWith("data:")
            ? pb.files.getUrl(data as Parameters<typeof pb.files.getUrl>[0], rawLogo)
            : rawLogo;
        const rawName = String(data.name || "").trim();
        if (rawName && rawName !== "EXAMKU") {
          setBrandName(rawName);
        }
        if (resolvedLogo) {
          setLogoUrl(resolvedLogo);
          setLogoError(false);
        }
      })
      .catch(() => {
        // Fallback ke nama tenant dan inisial bila settings tidak dapat diakses
      });

    return () => {
      cancelled = true;
    };
  }, [pb, school]);

  const handlePrimaryAction = () => {
    navigate(user ? "/admin" : "/exam");
  };

  const handleSecondaryAction = () => {
    if (user) {
      if (window.history.length > 1) {
        navigate(-1);
      } else {
        navigate("/admin");
      }
      return;
    }
    navigate("/admin");
  };

  return (
    <main className="min-h-screen w-full bg-[#fbfbfb] dark:bg-[#0c0d0e] text-neutral-900 dark:text-neutral-100 flex items-center justify-center px-6 py-12 font-sans antialiased">
      <motion.div
        variants={fadeUp}
        initial="hidden"
        animate="visible"
        className="w-full max-w-md text-center"
      >
        {/* Identitas Portal & Sekolah */}
        <div className="inline-flex items-center gap-3 text-left mb-8 max-w-full">
          <div className="h-11 w-11 rounded-xl bg-emerald-950 dark:bg-emerald-900 text-white flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
            {logoUrl && !logoError ? (
              <img
                src={logoUrl}
                alt={brandName}
                className="h-full w-full object-contain p-1 bg-white dark:bg-neutral-900"
                onError={() => setLogoError(true)}
              />
            ) : (
              <span className="text-sm font-bold tracking-tight">
                {getSchoolInitials(brandName)}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 leading-tight">
              {user ? "Konsol Admin" : "Portal Ujian"}
            </p>
            <p className="text-base font-bold text-neutral-900 dark:text-neutral-100 leading-tight tracking-tight truncate">
              {brandName}
            </p>
          </div>
        </div>

        {/* Angka 404 */}
        <div
          aria-hidden="true"
          className="text-7xl sm:text-8xl font-extrabold tracking-tight tabular-nums text-emerald-700 dark:text-emerald-400 leading-none select-none"
        >
          404
        </div>

        <h1 className="mt-4 text-2xl sm:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
          Halaman tidak ditemukan
        </h1>

        <p className="mt-3 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          Halaman yang Anda cari tidak tersedia atau telah dipindahkan. Periksa kembali alamat URL, atau kembali ke salah satu halaman di bawah.
        </p>

        {/* Tombol Navigasi Utama & Sekunder */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <NeonButton
            type="button"
            variant="primary"
            size="lg"
            onClick={handlePrimaryAction}
          >
            {user ? "Ke Dashboard" : "Ke Portal Ujian"}
          </NeonButton>

          <NeonButton
            type="button"
            variant="secondary"
            size="lg"
            onClick={handleSecondaryAction}
            className="dark:text-neutral-200 dark:ring-neutral-700 dark:hover:bg-neutral-800 dark:active:bg-neutral-800"
          >
            {user ? "Halaman Sebelumnya" : "Masuk ke Admin"}
          </NeonButton>
        </div>
      </motion.div>
    </main>
  );
};

export default NotFoundPage;
