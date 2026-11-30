/* Copyright 2026 Marimo. All rights reserved. */

import type {
  CellId,
  ExecutionId,
  ExecutionOutcomeOutput,
  RunId,
  RunStateOutput,
} from "@marimo-team/client/protocol";
import { dequal } from "dequal";
import { atom } from "jotai";
import { selectAtom } from "jotai/utils";
import { useMemo } from "react";
import {
  completedAt,
  isWaitingForInput,
  type RetainedRun,
  startedAt,
} from "@/core/notebook/replica";
import { activeNotebookFrameAtom } from "@/core/session/active-notebook";
import { createKeyedAtomHook } from "@/core/state/create-keyed-atom-hook";
import { MAX_PREVIEW_LENGTH } from "./run-history";
import type { TimelineInput } from "./timeline/animation";
import { useTimeline } from "./timeline/use-timeline";

const hostExecutionsAtom = atom((get) => {
  const frame = get(activeNotebookFrameAtom);
  return frame && get(frame.notebookAtom) ? get(frame.executionsAtom) : null;
});

const useLiveRunState = createKeyedAtomHook((id: RunId | null) =>
  atom((get) =>
    id === null ? undefined : get(hostExecutionsAtom)?.runs.get(id)?.state,
  ),
);

export function useRunState(run: RetainedRun) {
  const state = run.run?.state;
  const completed = state?.status === "completed" ? state : null;
  const liveState = useLiveRunState(completed ? null : run.id);
  return completed ?? liveState;
}

type LiveStatus = "running" | "waiting";

const useLiveExecutions = createKeyedAtomHook(
  (members: RetainedRun["executions"]) => {
    const running = [...members.values()].filter(
      ({ record }) =>
        record.cell_id !== null && record.state.status === "running",
    );
    if (running.length === 0) {
      return atom(new Map<ExecutionId, LiveStatus>());
    }
    return selectAtom(
      hostExecutionsAtom,
      (host) => {
        const statuses = new Map<ExecutionId, LiveStatus>();
        for (const { record } of running) {
          const execution = host?.executions.get(record.id);
          if (execution?.record.state.status === "running") {
            statuses.set(
              record.id,
              isWaitingForInput(execution) ? "waiting" : "running",
            );
          }
        }
        return statuses;
      },
      dequal,
    );
  },
);

export interface TraceRow {
  id: ExecutionId;
  cellId: CellId;
  codePreview: string;
  timestamp: number | null;
  status: ExecutionOutcomeOutput | { kind: "queued" | LiveStatus };
  cause: { id: ExecutionId; cellId: CellId | null | undefined } | null;
}

function milliseconds(timestamp: string | null | undefined) {
  return timestamp == null ? null : Date.parse(timestamp);
}

function executionOrder(row: TraceRow) {
  return row.status.kind === "queued" ? Infinity : (row.timestamp ?? Infinity);
}

function getTimelineData(
  run: RetainedRun,
  state: RunStateOutput | undefined,
  live: ReadonlyMap<ExecutionId, LiveStatus>,
) {
  const rows: TraceRow[] = [];
  const spans: TimelineInput["spans"] = {};
  let start =
    milliseconds(state?.status === "queued" ? null : state?.started_at) ??
    Infinity;
  let end =
    state?.status === "completed" ? Date.parse(state.completed_at) : -Infinity;
  for (const { record, source } of run.executions.values()) {
    if (record.cell_id === null) {
      continue;
    }
    const from = milliseconds(startedAt(record));
    const to = milliseconds(completedAt(record));
    const liveStatus = live.get(record.id);
    const open = state?.status !== "completed" && liveStatus !== undefined;
    spans[record.id] =
      from !== null && (to !== null || open)
        ? { start: from, end: to ?? from, open }
        : null;
    start = Math.min(start, from ?? Infinity);
    end = Math.max(end, to ?? from ?? -Infinity);

    const cause = record.caused_by_id;
    rows.push({
      id: record.id,
      cellId: record.cell_id,
      codePreview: source?.slice(0, MAX_PREVIEW_LENGTH) ?? "",
      timestamp: from ?? to ?? milliseconds(record.created_at),
      status:
        record.state.status === "completed"
          ? record.state.outcome
          : { kind: liveStatus ?? record.state.status },
      cause:
        cause === null
          ? null
          : { id: cause, cellId: run.executions.get(cause)?.record.cell_id },
    });
  }
  // Planning order can differ from execution order. Ties keep their stream order.
  rows.sort((a, b) => executionOrder(a) - executionOrder(b));
  const following =
    Number.isFinite(start) &&
    (state ? state.status !== "completed" : live.size > 0);
  if (!Number.isFinite(start)) {
    start = milliseconds(run.createdAt) ?? (Number.isFinite(end) ? end : 0);
  }
  const input: TimelineInput = {
    runId: run.id,
    start,
    end: Math.max(start, end),
    following,
    spans,
  };
  return { rows, input };
}

export function useRunTimeline(
  run: RetainedRun,
  state: RunStateOutput | undefined,
) {
  const live = useLiveExecutions(run.executions);
  const { rows, input } = useMemo(
    () => getTimelineData(run, state, live),
    [run, state, live],
  );
  const { frame, axisRef } = useTimeline(input);
  return { rows, frame, axisRef };
}
