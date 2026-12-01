import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight } from "lucide-react";
import { cn } from "../../lib/utils";

interface DropdownMenuContextProps {
  open: boolean;
  setOpen: (open: boolean) => void;
  triggerRef: React.RefObject<HTMLDivElement>;
  contentRef: React.RefObject<HTMLDivElement>;
  menuId: string;
  activeSubId: string | null;
  setActiveSubId: React.Dispatch<React.SetStateAction<string | null>>;
}

const DropdownMenuContext = React.createContext<DropdownMenuContextProps | undefined>(undefined);

const useDropdownMenu = () => {
  const context = React.useContext(DropdownMenuContext);
  if (!context) {
    throw new Error('useDropdownMenu must be used within a DropdownMenu');
  }
  return context;
};

interface DropdownMenuProps {
  children: React.ReactNode;
}

const DropdownMenu: React.FC<DropdownMenuProps> = ({ children }) => {
  const [open, setOpen] = React.useState(false);
  const [activeSubId, setActiveSubId] = React.useState<string | null>(null);
  const triggerRef = React.useRef<HTMLDivElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const menuId = React.useId();

  React.useEffect(() => {
    if (!open) {
      setActiveSubId(null);
      return;
    }

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const targetEl = event.target as HTMLElement | null;
      if (triggerRef.current?.contains(target)) {
        return;
      }
      if (contentRef.current?.contains(target)) {
        return;
      }
      if (targetEl?.closest?.(`[data-dropdown-menu-portal="${menuId}"]`)) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, menuId]);

  return (
    <DropdownMenuContext.Provider value={{ open, setOpen, triggerRef, contentRef, menuId, activeSubId, setActiveSubId }}>
      <div ref={triggerRef} className={cn("inline-flex items-center justify-center shrink-0", open ? "z-50" : "z-auto")} data-dropdown-menu>
        {children}
      </div>
    </DropdownMenuContext.Provider>
  );
};

interface DropdownMenuTriggerProps {
  children: React.ReactNode;
  asChild?: boolean;
}

const DropdownMenuTrigger: React.FC<DropdownMenuTriggerProps> = ({ children, asChild }) => {
  const { open, setOpen } = useDropdownMenu();

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setOpen(!open);
  };

  if (asChild && React.isValidElement(children)) {
    return React.cloneElement(children, {
      onClick: (e: React.MouseEvent) => {
        handleClick(e);
        if (typeof (children.props as any).onClick === 'function') {
          (children.props as any).onClick(e);
        }
      },
      ...children.props
    });
  }

  return (
    <div onClick={handleClick} className="inline-block cursor-pointer">
      {children}
    </div>
  );
};

interface DropdownMenuContentProps {
  children: React.ReactNode;
  align?: "start" | "center" | "end";
  className?: string;
  sideOffset?: number;
  portal?: boolean;
}

const DropdownMenuContent: React.FC<DropdownMenuContentProps> = ({
  children,
  align = "start",
  className,
  sideOffset = 6,
  portal = true
}) => {
  const { open, triggerRef, contentRef, menuId } = useDropdownMenu();
  const [coords, setCoords] = React.useState<{ top: number; left?: number; right?: number } | null>(null);

  const updatePosition = React.useCallback(() => {
    if (!triggerRef.current) return;
    const triggerRect = triggerRef.current.getBoundingClientRect();
    const contentEl = contentRef.current;
    const contentHeight = contentEl ? contentEl.offsetHeight : 140;
    const contentWidth = contentEl ? contentEl.offsetWidth : 192;
    const padding = 8;

    // If bottom would overflow viewport and top has enough space, flip above
    const spaceBelow = window.innerHeight - triggerRect.bottom;
    const placeAbove = spaceBelow < contentHeight + sideOffset && triggerRect.top > contentHeight + sideOffset;

    let top = placeAbove
      ? Math.max(padding, triggerRect.top - contentHeight - sideOffset)
      : Math.min(window.innerHeight - contentHeight - padding, triggerRect.bottom + sideOffset);

    let left: number | undefined;
    let right: number | undefined;

    if (align === "end") {
      const calculatedRight = window.innerWidth - triggerRect.right;
      if (window.innerWidth - calculatedRight - contentWidth < padding) {
        left = padding;
        right = undefined;
      } else {
        right = Math.max(padding, calculatedRight);
      }
    } else if (align === "center") {
      const centerX = triggerRect.left + triggerRect.width / 2;
      let calculatedLeft = centerX - contentWidth / 2;
      calculatedLeft = Math.max(padding, Math.min(calculatedLeft, window.innerWidth - contentWidth - padding));
      left = calculatedLeft;
    } else {
      let calculatedLeft = triggerRect.left;
      calculatedLeft = Math.max(padding, Math.min(calculatedLeft, window.innerWidth - contentWidth - padding));
      left = calculatedLeft;
    }

    setCoords({ top, left, right });
  }, [triggerRef, contentRef, align, sideOffset]);

  React.useLayoutEffect(() => {
    if (!open) return;
    updatePosition();

    const handleScrollOrResize = () => {
      updatePosition();
    };

    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    return () => {
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [open, updatePosition]);

  if (!open) return null;

  const contentElement = (
    <div
      ref={contentRef}
      data-dropdown-menu-content
      data-dropdown-menu-portal={menuId}
      style={
        portal
          ? {
              position: "fixed",
              top: coords ? `${coords.top}px` : "-9999px",
              left: coords?.left !== undefined ? `${coords.left}px` : undefined,
              right: coords?.right !== undefined ? `${coords.right}px` : undefined,
              opacity: coords ? 1 : 0,
              zIndex: 99999
            }
          : undefined
      }
      className={cn(
        portal ? "" : "absolute mt-2",
        "min-w-[8rem] max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-1rem)] overflow-y-auto rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-1 text-neutral-900 dark:text-neutral-100 shadow-xl",
        "animate-in fade-in-0 zoom-in-95",
        className
      )}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );

  if (portal && typeof document !== "undefined") {
    return createPortal(contentElement, document.body);
  }

  return contentElement;
};

interface DropdownMenuItemProps {
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
  disabled?: boolean;
}

const DropdownMenuItem: React.FC<DropdownMenuItemProps> = ({
  children,
  onClick,
  className,
  disabled
}) => {
  const { setOpen } = useDropdownMenu();

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    onClick?.();
    setOpen(false);
  };

  return (
    <div
      className={cn(
        "relative flex cursor-pointer select-none items-center rounded-lg px-2.5 py-1.5 text-xs outline-none transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300",
        disabled && "opacity-50 pointer-events-none cursor-not-allowed",
        className
      )}
      onClick={handleClick}
    >
      {children}
    </div>
  );
};

interface DropdownMenuCheckboxItemProps {
  children: React.ReactNode;
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  className?: string;
}

const DropdownMenuCheckboxItem: React.FC<DropdownMenuCheckboxItemProps> = ({
  children,
  checked = false,
  onCheckedChange,
  className
}) => {
  return (
    <div
      className={cn(
        "relative flex cursor-pointer select-none items-center rounded-lg py-1.5 pl-8 pr-2 text-xs outline-none transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300",
        className
      )}
      onClick={(e) => {
        e.stopPropagation();
        onCheckedChange?.(!checked);
      }}
    >
      <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
        {checked && <Check className="h-4 w-4" />}
      </span>
      {children}
    </div>
  );
};

interface DropdownMenuLabelProps {
  children: React.ReactNode;
  className?: string;
}

const DropdownMenuLabel: React.FC<DropdownMenuLabelProps> = ({ children, className }) => {
  return (
    <div className={cn("px-2.5 py-1.5 text-xs font-semibold text-neutral-500 dark:text-neutral-400", className)}>
      {children}
    </div>
  );
};

interface DropdownMenuSeparatorProps {
  className?: string;
}

const DropdownMenuSeparator: React.FC<DropdownMenuSeparatorProps> = ({ className }) => {
  return <div className={cn("-mx-1 my-1 h-px bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-800", className)} />;
};

interface DropdownMenuSubContextProps {
  subOpen: boolean;
  setSubOpen: React.Dispatch<React.SetStateAction<boolean>>;
  subTriggerRef: React.RefObject<HTMLDivElement>;
  subContentRef: React.RefObject<HTMLDivElement>;
  openSubImmediate: () => void;
  closeSubWithDelay: () => void;
  isMobileInline: boolean;
}

const DropdownMenuSubContext = React.createContext<DropdownMenuSubContextProps | undefined>(undefined);

const useDropdownMenuSub = () => {
  const context = React.useContext(DropdownMenuSubContext);
  if (!context) {
    throw new Error("DropdownMenuSubTrigger/Content must be used within DropdownMenuSub");
  }
  return context;
};

interface DropdownMenuSubProps {
  children: React.ReactNode;
}

const DropdownMenuSub: React.FC<DropdownMenuSubProps> = ({ children }) => {
  const { activeSubId, setActiveSubId } = useDropdownMenu();
  const subId = React.useId();
  const subOpen = activeSubId === subId;
  const setSubOpen: React.Dispatch<React.SetStateAction<boolean>> = React.useCallback(
    (value) => {
      setActiveSubId((prev) => {
        const next = typeof value === "function" ? value(prev === subId) : value;
        return next ? subId : prev === subId ? null : prev;
      });
    },
    [setActiveSubId, subId]
  );
  const [isMobileInline, setIsMobileInline] = React.useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 640 : false
  );
  const subTriggerRef = React.useRef<HTMLDivElement>(null);
  const subContentRef = React.useRef<HTMLDivElement>(null);
  const closeTimerRef = React.useRef<number | null>(null);

  const clearCloseTimer = React.useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const openSubImmediate = React.useCallback(() => {
    clearCloseTimer();
    setActiveSubId(subId);
  }, [clearCloseTimer, setActiveSubId, subId]);

  const closeSubWithDelay = React.useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setActiveSubId((prev) => (prev === subId ? null : prev));
    }, 130);
  }, [clearCloseTimer, setActiveSubId, subId]);

  React.useEffect(() => {
    const handleResize = () => {
      setIsMobileInline(window.innerWidth < 640);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  React.useEffect(() => {
    return () => clearCloseTimer();
  }, [clearCloseTimer]);

  return (
    <DropdownMenuSubContext.Provider
      value={{
        subOpen,
        setSubOpen,
        subTriggerRef,
        subContentRef,
        openSubImmediate,
        closeSubWithDelay,
        isMobileInline,
      }}
    >
      <div className="relative">{children}</div>
    </DropdownMenuSubContext.Provider>
  );
};

interface DropdownMenuSubTriggerProps {
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
}

const DropdownMenuSubTrigger: React.FC<DropdownMenuSubTriggerProps> = ({
  children,
  className,
  disabled,
}) => {
  const {
    subOpen,
    setSubOpen,
    subTriggerRef,
    openSubImmediate,
    closeSubWithDelay,
    isMobileInline,
  } = useDropdownMenuSub();

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    if (isMobileInline) {
      setSubOpen((prev) => !prev);
    } else {
      openSubImmediate();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === "Enter" || e.key === " " || e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      if (isMobileInline && (e.key === "Enter" || e.key === " ")) {
        setSubOpen((prev) => !prev);
      } else {
        openSubImmediate();
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      setSubOpen(false);
    }
  };

  return (
    <div
      ref={subTriggerRef}
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={subOpen}
      tabIndex={disabled ? -1 : 0}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => {
        if (!disabled && !isMobileInline) openSubImmediate();
      }}
      onMouseLeave={() => {
        if (!disabled && !isMobileInline) closeSubWithDelay();
      }}
      className={cn(
        "relative flex cursor-pointer select-none items-center justify-between gap-2 rounded-lg px-2.5 py-2 sm:py-1.5 text-xs outline-none transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800 focus-visible:ring-2 focus-visible:ring-emerald-500/40 text-neutral-700 dark:text-neutral-300",
        subOpen && "bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100",
        disabled && "opacity-50 pointer-events-none cursor-not-allowed",
        className
      )}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">{children}</div>
      <ChevronRight
        className={cn(
          "h-3.5 w-3.5 text-neutral-400 shrink-0 transition-transform duration-150",
          subOpen && isMobileInline && "rotate-90 text-emerald-600 dark:text-emerald-400"
        )}
      />
    </div>
  );
};

interface DropdownMenuSubContentProps {
  children: React.ReactNode;
  className?: string;
  sideOffset?: number;
}

const DropdownMenuSubContent: React.FC<DropdownMenuSubContentProps> = ({
  children,
  className,
  sideOffset = 4,
}) => {
  const { menuId } = useDropdownMenu();
  const {
    subOpen,
    subTriggerRef,
    subContentRef,
    openSubImmediate,
    closeSubWithDelay,
    isMobileInline,
  } = useDropdownMenuSub();
  const [coords, setCoords] = React.useState<{ top: number; left: number } | null>(null);

  const updatePosition = React.useCallback(() => {
    if (isMobileInline || !subTriggerRef.current) return;
    const triggerRect = subTriggerRef.current.getBoundingClientRect();
    const subEl = subContentRef.current;
    const subWidth = subEl ? subEl.offsetWidth : 220;
    const subHeight = subEl ? subEl.offsetHeight : 160;
    const padding = 8;

    const spaceRight = window.innerWidth - triggerRect.right - padding;
    const spaceLeft = triggerRect.left - padding;
    const placeLeft = spaceRight < subWidth + sideOffset && spaceLeft >= spaceRight;

    const left = placeLeft
      ? Math.max(padding, triggerRect.left - subWidth - sideOffset)
      : Math.min(window.innerWidth - subWidth - padding, triggerRect.right + sideOffset);

    const top = Math.max(
      padding,
      Math.min(triggerRect.top - 4, window.innerHeight - subHeight - padding)
    );

    setCoords({ top, left });
  }, [isMobileInline, subTriggerRef, subContentRef, sideOffset]);

  React.useLayoutEffect(() => {
    if (!subOpen || isMobileInline) return;
    updatePosition();

    const handleUpdate = () => updatePosition();
    window.addEventListener("scroll", handleUpdate, true);
    window.addEventListener("resize", handleUpdate);
    return () => {
      window.removeEventListener("scroll", handleUpdate, true);
      window.removeEventListener("resize", handleUpdate);
    };
  }, [subOpen, isMobileInline, updatePosition]);

  if (!subOpen) return null;

  if (isMobileInline) {
    return (
      <div
        ref={subContentRef}
        className={cn(
          "mt-1 mb-1 ml-3 pl-2 border-l-2 border-neutral-200 dark:border-neutral-700 space-y-0.5",
          className
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    );
  }

  const contentElement = (
    <div
      ref={subContentRef}
      data-dropdown-menu-content
      data-dropdown-menu-portal={menuId}
      onMouseEnter={openSubImmediate}
      onMouseLeave={closeSubWithDelay}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: "fixed",
        top: coords ? `${coords.top}px` : "-9999px",
        left: coords ? `${coords.left}px` : "-9999px",
        opacity: coords ? 1 : 0,
        zIndex: 100000,
      }}
      className={cn(
        "min-w-[13rem] max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-1rem)] overflow-y-auto rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-1.5 text-neutral-900 dark:text-neutral-100 shadow-xl",
        "animate-in fade-in-0 zoom-in-95",
        className
      )}
    >
      {children}
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(contentElement, document.body);
  }

  return contentElement;
};

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
};
