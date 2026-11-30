/* Copyright 2026 Marimo. All rights reserved. */

// Adapted from the marimo-team/moku Graph Explainer (Apache-2.0).
import { shallowCompare } from "@/utils/shallow-compare";
import { timelineTicks } from "./scale";

const CORRECTION_MS = 160;
// Leave a few frames ahead of the live playhead, then fit the observed run.
const LIVE_LEAD_MS = 48;

interface OffsetAnimation {
  offset: number;
  started: number;
}
interface RowAnimation {
  key: string | null;
  start: number;
  end: number;
  startOffset: OffsetAnimation;
  endOffset: OffsetAnimation;
}

interface TimeSpan {
  start: number;
  end: number;
  open: boolean;
}
export interface BarFrame {
  offsetMs: number;
  widthMs: number;
  duration: number;
  open: boolean;
}
export interface TimelineFrame {
  extent: number;
  ticks: { value: number; opacity: number }[];
  playhead: number | null;
  rows: Record<string, BarFrame | null>;
}

export interface TimelineInput {
  runId: string;
  start: number;
  end: number;
  following: boolean;
  spans: Record<string, TimeSpan | null>;
}

export interface TimelineState {
  now: number;
  rightEdge: number;
  targetEdge: number;
  edgeOffset: OffsetAnimation;
  runId: string;
  animations: Record<string, RowAnimation>;
  moving: boolean;
  frame: TimelineFrame;
}

function offsetAt(animation: OffsetAnimation, now: number) {
  const remaining =
    1 - Math.min(1, Math.max(0, now - animation.started) / CORRECTION_MS);
  return animation.offset * remaining ** 3;
}

export function timelineTickCount(width: number) {
  return Math.max(2, Math.floor(width / 56));
}

export function advanceTimeline(
  previous: TimelineState | null,
  input: TimelineInput,
  now: number,
  {
    maxTicks = 6,
    reduced = false,
  }: { maxTicks?: number; reduced?: boolean } = {},
): TimelineState {
  const sameRun = previous?.runId === input.runId;
  const targetEdge = input.following
    ? Math.max(now, input.end) + LIVE_LEAD_MS
    : input.end;
  let edgeOffset = { offset: 0, started: now };
  if (sameRun && previous && !reduced) {
    const delta = targetEdge - previous.targetEdge;
    const frameElapsed = Math.min(100, Math.max(0, now - previous.now));
    edgeOffset =
      delta < 0 || delta > frameElapsed
        ? { offset: previous.rightEdge - targetEdge, started: now }
        : previous.edgeOffset;
  }
  const rightEdge = targetEdge + offsetAt(edgeOffset, now);
  const extent = Math.max(1, rightEdge - input.start);
  const end = input.following
    ? Math.max(input.start, rightEdge - LIVE_LEAD_MS)
    : input.end;
  const percent = (time: number) => ((time - input.start) / extent) * 100;
  const animations: Record<string, RowAnimation> = {};
  const rows: TimelineFrame["rows"] = {};
  let moving = input.following || offsetAt(edgeOffset, now) !== 0;
  for (const [id, span] of Object.entries(input.spans)) {
    const old = sameRun ? previous?.animations[id] : undefined;
    const row = animateRow(old, span, { end, now, reduced });
    animations[id] = row;
    const finish = span?.open ? end : (span?.end ?? 0);

    const bar = span
      ? {
          offsetMs: row.start - input.start,
          widthMs: Math.max(0, row.end - row.start),
          duration: Math.max(0, finish - span.start),
          open: span.open,
        }
      : null;
    // A stationary bar keeps its identity while the axis and other bars move.
    const previousBar = previous?.frame.rows[id] ?? null;
    rows[id] = shallowCompare(previousBar, bar) ? previousBar : bar;
    moving ||=
      offsetAt(row.startOffset, now) !== 0 ||
      offsetAt(row.endOffset, now) !== 0;
  }
  return {
    now,
    rightEdge,
    targetEdge,
    edgeOffset,
    runId: input.runId,
    animations,
    moving,
    frame: {
      extent,
      ticks: timelineTicks(extent, maxTicks),
      rows,
      playhead: input.following ? percent(end) : null,
    },
  };
}

function animateRow(
  old: RowAnimation | undefined,
  span: TimeSpan | null,
  { end, now, reduced }: { end: number; now: number; reduced: boolean },
): RowAnimation {
  const key = span ? `${span.start}:${span.open ? "open" : span.end}` : null;
  const start = span?.start ?? 0;
  const finish = span ? (span.open ? end : span.end) : 0;
  const zero = { offset: 0, started: now };
  let startOffset = zero,
    endOffsetForRow = zero;
  if (old && !reduced && key !== null) {
    if (key === old.key) {
      startOffset = old.startOffset;
      endOffsetForRow = old.endOffset;
    } else if (old.key !== null) {
      startOffset = { offset: old.start - start, started: now };
      endOffsetForRow = { offset: old.end - finish, started: now };
    }
  }
  const displayedStart = start + offsetAt(startOffset, now);
  const displayedEnd = finish + offsetAt(endOffsetForRow, now);
  return {
    key,
    start: displayedStart,
    end: displayedEnd,
    startOffset,
    endOffset: endOffsetForRow,
  };
}
