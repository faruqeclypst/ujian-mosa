import React, { useState, useEffect } from "react";
import { Skeleton } from "./skeleton";
import { cn } from "../../lib/utils";

interface SmartImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  containerClassName?: string;
  fallbackText?: string;
  showSkeleton?: boolean;
}

export const SmartImage = ({ 
  src, 
  alt, 
  className, 
  containerClassName, 
  fallbackText = "Gagal memuat gambar",
  showSkeleton = true,
  draggable,
  style,
  ...props 
}: SmartImageProps) => {
  const [isLoaded, setIsLoaded] = useState(false);
  const [isError, setIsError] = useState(false);

  // Reset state if src changes
  useEffect(() => {
    setIsLoaded(false);
    setIsError(false);
  }, [src]);

  if (!src) return null;

  return (
    <div data-smart-image="true" className={cn("relative overflow-hidden", containerClassName)}>
      {showSkeleton && !isLoaded && !isError && (
        <Skeleton className={cn("absolute inset-0 w-full h-full min-h-[100px]", className)} />
      )}
      
      {!isError ? (
        <img
          ref={(el) => {
            // Gambar yang sudah ada di cache browser (mis. hasil preload
            // soal) bisa selesai dimuat sebelum handler onLoad terpasang —
            // tandai langsung agar tidak terjebak di skeleton/opacity-0.
            if (el && el.complete && el.naturalWidth > 0) {
              setIsLoaded(true);
            }
          }}
          src={src}
          alt={alt || "Image"}
          loading="lazy"
          draggable={draggable ?? false}
          style={style}
          className={cn(
            "transition-opacity duration-500 will-change-opacity",
            isLoaded ? "opacity-100" : "opacity-0",
            className
          )}
          onLoad={() => setIsLoaded(true)}
          onError={() => {
            console.error("SmartImage load error for src:", src);
            setIsError(true);
          }}
          {...props}
        />
      ) : (
        <div className={cn(
          "bg-slate-100 dark:bg-slate-800 flex items-center justify-center p-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest text-center",
          className
        )}>
          {fallbackText}
        </div>
      )}
    </div>
  );
};
