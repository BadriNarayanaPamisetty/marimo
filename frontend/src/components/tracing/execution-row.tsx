/* Copyright 2026 Marimo. All rights reserved. */

import type {
  CellId,
  ExecutionSkippedOutcomeOutput,
} from "@marimo-team/client/protocol";
import { Ban, Circle, CircleStop, CircleX, LoaderCircle } from "lucide-react";
import { memo, useMemo } from "react";
import { formatLogTimestamp } from "@/core/cells/logs";
import { formatElapsedTime } from "@/utils/time";
import { CellLink } from "../editor/links/cell-link";
import type { BarFrame } from "./timeline/animation";
import type { TraceRow } from "./use-run-trace";

const states = {
  queued: { label: "Queued", Icon: Circle },
  running: { label: "Running", Icon: LoaderCircle },
  waiting: { label: "Waiting for input", Icon: LoaderCircle },
  succeeded: { label: "Succeeded", Icon: Circle },
  failed: { label: "Failed", Icon: CircleX },
  skipped: { label: "Skipped", Icon: Ban },
  cancelled: { label: "Cancelled", Icon: CircleStop },
};

export const ExecutionRow = memo(function ExecutionRow({
  row,
  bar,
}: {
  row: TraceRow;
  bar: BarFrame | null;
}) {
  const { status, cause } = row;
  const { label, Icon } = states[status.kind];
  const message =
    status.kind === "failed"
      ? status.error.message
      : status.kind === "skipped"
        ? status.message
        : undefined;
  const description = message ? `${label} · ${message}` : label;
  const codeLine = row.codePreview.trimStart().split("\n", 1)[0]?.trimEnd();
  const time = useMemo(
    () =>
      row.timestamp === null
        ? undefined
        : formatLogTimestamp(row.timestamp / 1000),
    [row.timestamp],
  );
  return (
    <li
      className="trace-row"
      data-status={status.kind}
      title={`Execution ${row.id}`}
    >
      <span className="trace-node" title={description}>
        <Icon
          size={12}
          aria-hidden="true"
          className={bar?.open ? "motion-safe:animate-spin" : undefined}
        />
      </span>
      <span className="trace-cell truncate" title={row.codePreview}>
        <CellLink
          cellId={row.cellId}
          showCellNumber={true}
          className="max-w-full truncate align-middle"
        />
        {codeLine && (
          <code className="trace-code truncate font-mono">{codeLine}</code>
        )}
      </span>
      <span className="trace-track" title={message || time}>
        {status.kind === "skipped" ? (
          <SkipReason cellId={row.cellId} outcome={status} />
        ) : (
          <ExecutionBar bar={bar} />
        )}
      </span>
      <span className="trace-detail" title={description}>
        <span
          className={
            status.kind === "succeeded" && bar ? "sr-only" : "trace-status"
          }
        >
          {label}
        </span>
        {bar && (
          <span className="trace-elapsed">
            {formatElapsedTime(bar.duration)}
          </span>
        )}
      </span>
      {cause !== null && (
        <span
          className="trace-cause truncate"
          title={`Caused by execution ${cause.id}`}
        >
          Caused by{" "}
          {cause.cellId === null ? (
            "scratch code"
          ) : cause.cellId === undefined ? (
            `execution ${cause.id}`
          ) : (
            <CellLink cellId={cause.cellId} showCellNumber={true} />
          )}
        </span>
      )}
    </li>
  );
});

function ExecutionBar({ bar }: { bar: BarFrame | null }) {
  if (!bar) {
    return null;
  }
  return (
    <span
      className="trace-fill"
      aria-hidden="true"
      data-open={bar.open}
      style={{
        left: `calc(100% * ${bar.offsetMs} / var(--trace-extent))`,
        width: `calc(100% * ${bar.widthMs} / var(--trace-extent))`,
      }}
    />
  );
}

function SkipReason({
  cellId,
  outcome,
}: {
  cellId: CellId;
  outcome: ExecutionSkippedOutcomeOutput;
}) {
  const upstream = outcome.related.find((cell) => cell.cell_id !== cellId);
  const reason =
    outcome.reason === "upstream-failed"
      ? "Upstream failure"
      : outcome.reason === "upstream-stopped"
        ? "Intentional stop"
        : null;
  return (
    <span className="trace-skip-reason truncate">
      {reason && upstream ? (
        <>
          {upstream.message || reason} in{" "}
          <CellLink cellId={upstream.cell_id} showCellNumber={true} />
        </>
      ) : (
        outcome.message || reason
      )}
    </span>
  );
}
