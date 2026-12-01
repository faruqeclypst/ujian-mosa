import { useEffect, useLayoutEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { lockViewportDocumentScroll } from "../lib/cbtWarmup";

export const CBT_SHELL_CLASS =
  "fixed inset-x-0 top-0 bg-slate-50 dark:bg-slate-950 overflow-hidden select-none font-sans";

const CBT_HEADER_BASE_CLASS =
  "fixed top-0 inset-x-0 z-50 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-100 dark:border-slate-800 h-auto px-2.5 sm:px-8 flex items-center justify-between shadow-sm";

export const CBT_HEADER_CLASS =
  `${CBT_HEADER_BASE_CLASS} min-h-[2.85rem] sm:min-h-[calc(4.5rem+env(safe-area-inset-top,0px))] pt-[max(0.35rem,calc(env(safe-area-inset-top,0px)+0.25rem))] pb-1.5 sm:pt-[env(safe-area-inset-top,0px)] sm:pb-0`;

export const CBT_HEADER_ANDROID_NATIVE_CLASS =
  `${CBT_HEADER_BASE_CLASS} min-h-[2.85rem] sm:min-h-[4.5rem] py-1.5 sm:py-0`;

export const CBT_MOBILE_FOOTER_CLASS =
  "fixed bottom-0 inset-x-0 z-40 lg:hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-100 dark:border-slate-800 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] sm:px-6 sm:pt-4 sm:pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] flex justify-between items-center shadow-[0_-4px_20px_-4px_rgba(0,0,0,0.06)]";

/**
 * Di APK Android EXAMKU, MainActivity.applyNotchToWebView() sudah memberi
 * margin fisik WebView tepat di bawah notch kamera sehingga header web tidak perlu
 * menambahkan env(safe-area-inset-top) lagi (mencegah ruang putih kosong dobel).
 */
export function shouldApplyWebTopSafeArea(): boolean {
  if (typeof window === "undefined") return false;
  const isNativeAndroid =
    (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") ||
    Boolean((window as unknown as { NativeExamBridge?: unknown }).NativeExamBridge) ||
    /mosaexambro/i.test(navigator.userAgent);
  return !isNativeAndroid;
}

export interface CBTViewportMetrics {
  setHeaderEl: (el: HTMLElement | null) => void;
  setFooterEl: (el: HTMLDivElement | null) => void;
  headerClassName: string;
  viewportHeight: number;
  headerHeight: number;
  footerHeight: number;
  middleHeight: number | undefined;
}

/**
 * Mengelola layout viewport fixed untuk halaman CBT & Simulasi agar topbar selalu
 * menempel di atas, tombol navigasi mobile selalu mengambang di bawah (termasuk di SEB iOS),
 * dan area soal tepat berada di antara keduanya tanpa rubber-band seluruh layar.
 */
export function useCBTViewportLayout(): CBTViewportMetrics {
  const [headerEl, setHeaderEl] = useState<HTMLElement | null>(null);
  const [footerEl, setFooterEl] = useState<HTMLDivElement | null>(null);

  const [metrics, setMetrics] = useState(() => {
    const vh =
      typeof window !== "undefined"
        ? Math.round(window.visualViewport?.height || window.innerHeight || 0)
        : 0;
    return {
      viewportHeight: vh,
      headerHeight: 48,
      footerHeight: 0,
      isKeyboardOpen: false,
    };
  });

  useEffect(() => lockViewportDocumentScroll(), []);

  useLayoutEffect(() => {
    if (typeof window === "undefined") return;

    const measure = () => {
      const vv = window.visualViewport;
      const winH = window.innerHeight || 0;
      const vh = Math.round(vv?.height || winH);
      const isKeyboardOpen = !!vv && winH > 0 && winH - vv.height > 120;
      const hh = headerEl ? Math.ceil(headerEl.getBoundingClientRect().height) : 0;
      const fh = footerEl ? Math.ceil(footerEl.getBoundingClientRect().height) : 0;

      setMetrics((prev) => {
        if (
          prev.viewportHeight === vh &&
          prev.headerHeight === hh &&
          prev.footerHeight === fh &&
          prev.isKeyboardOpen === isKeyboardOpen
        ) {
          return prev;
        }
        return {
          viewportHeight: vh,
          headerHeight: hh,
          footerHeight: fh,
          isKeyboardOpen,
        };
      });
    };

    measure();

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro) {
      if (headerEl) ro.observe(headerEl);
      if (footerEl) ro.observe(footerEl);
    }

    const vv = window.visualViewport;
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    vv?.addEventListener("resize", measure);

    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
      vv?.removeEventListener("resize", measure);
    };
  }, [headerEl, footerEl]);

  const effectiveFooterHeight = metrics.isKeyboardOpen ? 0 : metrics.footerHeight;
  const middleHeight =
    metrics.viewportHeight > 0
      ? Math.max(160, metrics.viewportHeight - metrics.headerHeight - effectiveFooterHeight)
      : undefined;

  const headerClassName = shouldApplyWebTopSafeArea()
    ? CBT_HEADER_CLASS
    : CBT_HEADER_ANDROID_NATIVE_CLASS;

  return {
    setHeaderEl,
    setFooterEl,
    headerClassName,
    viewportHeight: metrics.viewportHeight,
    headerHeight: metrics.headerHeight,
    footerHeight: metrics.footerHeight,
    middleHeight,
  };
}
