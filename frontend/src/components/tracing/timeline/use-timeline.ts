/* Copyright 2026 Marimo. All rights reserved. */

// Adapted from the marimo-team/moku Graph Explainer (Apache-2.0).
import { useMediaQuery } from "@uidotdev/usehooks";
import { useLayoutEffect, useRef, useState } from "react";
import { useResizeObserver } from "@/hooks/useResizeObserver";
import {
  advanceTimeline,
  timelineTickCount,
  type TimelineFrame,
  type TimelineInput,
  type TimelineState,
} from "./animation";

export function useTimeline(input: TimelineInput) {
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [maxTicks, setMaxTicks] = useState(2);
  const [frame, setFrame] = useState<TimelineFrame | null>(null);
  const previous = useRef<TimelineState | null>(null);
  const axisRef = useRef<HTMLDivElement>(null);

  useResizeObserver({
    ref: axisRef,
    skip: frame === null,
    onResize: ({ width }) => setMaxTicks(timelineTickCount(width ?? 0)),
  });

  useLayoutEffect(() => {
    let cancel: (() => void) | undefined;
    function tick() {
      const next = advanceTimeline(previous.current, input, Date.now(), {
        maxTicks,
        reduced,
      });
      previous.current = next;
      setFrame(next.frame);
      if (!next.moving) {
        return;
      }
      if (reduced) {
        const timer = window.setTimeout(tick, 250);
        cancel = () => window.clearTimeout(timer);
      } else {
        const id = requestAnimationFrame(tick);
        cancel = () => cancelAnimationFrame(id);
      }
    }
    tick();
    return () => cancel?.();
  }, [input, maxTicks, reduced]);

  return { frame, axisRef };
}
