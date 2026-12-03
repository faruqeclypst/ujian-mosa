import React, { useState, useEffect } from "react";
import { Clock } from "lucide-react";
import {
  formatClockDuration,
  getAttemptRemainingMs,
  getAttemptUsedMs,
  isAttemptFinishedStatus,
} from "../../../../lib/attemptMetrics";

interface StudentTimerProps {
  attempt: any;
  room: any;
  mode?: "status" | "remaining";
}

// 🕒 Real-time Student Timer Component (Clean Neon Style)
export const StudentTimer = ({ attempt, room, mode = "status" }: StudentTimerProps) => {
  const [timeLabel, setTimeLabel] = useState<string>("--:--");

  useEffect(() => {
    if (!attempt) {
      setTimeLabel("--:--");
      return;
    }

    if (mode === "remaining") {
      if (attempt.status === "ongoing" || attempt.status === "LOCKED") {
        const updateRemaining = () => {
          const rem = getAttemptRemainingMs(attempt, room, Date.now());
          if (rem === null) {
            setTimeLabel("--:--");
          } else if (rem <= 0) {
            setTimeLabel("00:00 (Habis)");
          } else {
            setTimeLabel(formatClockDuration(rem));
          }
        };
        updateRemaining();
        if (attempt.status === "ongoing") {
          const timer = setInterval(updateRemaining, 1000);
          return () => clearInterval(timer);
        }
        return;
      }

      if (isAttemptFinishedStatus(attempt.status)) {
        const rem = getAttemptRemainingMs(attempt, room, Date.now());
        setTimeLabel(rem === null ? "--:--" : formatClockDuration(rem));
        return;
      }

      setTimeLabel("--:--");
      return;
    }

    if (attempt.status !== "ongoing") {
      if (isAttemptFinishedStatus(attempt.status)) {
        const usedMs = getAttemptUsedMs(attempt, room, Date.now());
        setTimeLabel(usedMs === null ? "--:--" : formatClockDuration(usedMs));
      } else if (attempt.status === "LOCKED") {
        setTimeLabel("Terkunci");
      } else {
        setTimeLabel("--:--");
      }
      return;
    }

    const calculateTime = () => {
      const rem = getAttemptRemainingMs(attempt, room, Date.now());
      if (rem === null) {
        setTimeLabel("--:--");
        return;
      }
      if (rem <= 0) {
        setTimeLabel("Habis");
        return;
      }
      setTimeLabel(formatClockDuration(rem));
    };

    calculateTime();
    const timer = setInterval(calculateTime, 1000);
    return () => clearInterval(timer);
  }, [attempt, room, mode]);

  if (!attempt || attempt.status === "OFFLINE") return null;

  return (
    <div className="flex items-center gap-1 text-[10px] font-mono text-neutral-400 dark:text-neutral-500 whitespace-nowrap">
      <Clock className="h-2.5 w-2.5 text-neutral-400 dark:text-neutral-500 shrink-0" />
      <span>{timeLabel}</span>
    </div>
  );
};
