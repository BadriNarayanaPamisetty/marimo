/* Copyright 2026 Marimo. All rights reserved. */

import type {
  ExecutionId,
  ExecutionOutput,
  RunId,
  RunOutput,
} from "@marimo-team/client/protocol";
import { MockExecutions, type ExecutionEntries } from "@/__mocks__/executions";
import { cellId, runId } from "@/__tests__/branded";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { atom, createStore, Provider } from "jotai";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Item, RetainedRun } from "@/core/notebook/replica";
import { activeNotebookFrameAtom } from "@/core/session/active-notebook";
import { listedRuns, MAX_RUNS } from "./run-history";
import Tracing from "./tracing";

function mockReducedMotion(matches: boolean) {
  vi.stubGlobal("matchMedia", () => ({
    matches,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

beforeEach(() => {
  mockReducedMotion(false);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
});

/** A retained run, with the host's record of it when `state` is given. */
function withExecutions(
  records: readonly ExecutionOutput[],
  {
    id = runId("run-1"),
    state,
    sources = {},
  }: {
    id?: RunId;
    state?: RunOutput["state"];
    sources?: Record<ExecutionId, string>;
  } = {},
): RetainedRun {
  return {
    id,
    createdAt: records[0].created_at,
    run: state
      ? {
          id,
          notebook_id: "n1",
          runtime_id: "r1",
          created_at: MockExecutions.T0,
          origin: { kind: "runtime" },
          state,
        }
      : null,
    executions: new Map(
      records.map((record) => [
        record.id,
        { record, source: sources[record.id] },
      ]),
    ),
  };
}

function historyOf(runs: readonly RetainedRun[]) {
  return new Map(runs.map((run) => [run.id, run]));
}

const run = withExecutions([MockExecutions.completed("cell")]);

function renderTracing(
  runs: readonly RetainedRun[] = [run],
  liveRecords: ExecutionEntries = [],
) {
  const store = createStore();
  const replica = MockExecutions.seed(store, []);
  const { executions, results } = MockExecutions.inputs(liveRecords);
  const executionsAtom = atom(executions);
  const runHistoryAtom = atom(historyOf(runs));
  // Keep the published display snapshot distinct from the command target.
  store.set(activeNotebookFrameAtom, {
    ...replica,
    executionsAtom,
    resultsAtom: atom(results),
    runHistoryAtom,
  });
  render(
    <Provider store={store}>
      <TooltipProvider>
        <Tracing />
      </TooltipProvider>
    </Provider>,
  );
  return { store, runHistoryAtom, executionsAtom };
}

describe("trace disclosure keyboard focus", () => {
  it("keeps the header focused across toggles", () => {
    renderTracing();
    const header = screen.getByRole("button", { name: /^Run 1\b/ });
    act(() => header.focus());
    for (const expanded of [false, true, false]) {
      fireEvent.click(header, { detail: 0 });
      expect(header).toHaveFocus();
      expect(header).toHaveAttribute("aria-expanded", String(expanded));
    }
  });

  it("does not steal focus when a newer run expands automatically", () => {
    const { store, runHistoryAtom } = renderTracing();
    const header = screen.getByRole("button", { name: /^Run 1\b/ });
    act(() => header.focus());
    const newer = { ...run, id: runId("run-2") };
    act(() => store.set(runHistoryAtom, historyOf([newer, run])));
    expect(header).toHaveFocus();
    expect(header).toHaveAttribute("aria-expanded", "false");
  });
});

it("resolves a trace's cause to its cell or scratch execution and keeps an unresolved id", () => {
  const scratch = MockExecutions.completed(null);
  const first = {
    ...MockExecutions.completed("cell"),
    caused_by_id: scratch.id,
  };
  const second = {
    ...MockExecutions.completed("cell"),
    caused_by_id: first.id,
  };
  const other = {
    ...MockExecutions.completed("other"),
    caused_by_id: "expired",
  };
  renderTracing([withExecutions([scratch, first, second, other])]);
  expect(screen.getByText("Caused by scratch code")).toBeInTheDocument();
  expect(
    screen.getByTitle(`Caused by execution ${first.id}`).querySelector("a"),
  ).toHaveAttribute("href", "#cell-cell");
  expect(screen.getByText("Caused by execution expired")).toBeInTheDocument();
});

it("keeps a dismissed run hidden while the host updates it and clears the rest", () => {
  const other = withExecutions([MockExecutions.completed("other")], {
    id: runId("run-2"),
  });
  const { store, runHistoryAtom } = renderTracing([run, other]);
  const headers = () => screen.getAllByRole("button", { name: /^Run \d\b/ });
  fireEvent.click(screen.getAllByRole("button", { name: "Dismiss run" })[0]);
  expect(headers()).toHaveLength(1);
  const updated = withExecutions([MockExecutions.completed("cell")]);
  act(() => store.set(runHistoryAtom, historyOf([updated, other])));
  expect(headers()).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(screen.getByText("No traces")).toBeInTheDocument();
});

it("lists the latest runs in which a cell other than pure markdown executed", () => {
  const markdown = 'mo.md("""hello""")';
  const cell = () => MockExecutions.completed("cell");
  const runs = Array.from({ length: MAX_RUNS + 1 }, (_, i) =>
    withExecutions([cell()], { id: runId(`run-${i}`) }),
  );
  const prose = cell();
  const code = cell();
  const hidden = cell();
  const history = historyOf([
    withExecutions([MockExecutions.completed(null)], { id: runId("scratch") }),
    withExecutions([hidden], {
      id: runId("markdown"),
      sources: { [hidden.id]: markdown },
    }),
    withExecutions([prose, code], {
      id: runId("mixed"),
      sources: { [prose.id]: markdown, [code.id]: "x = 1" },
    }),
    ...runs,
  ]);
  expect(listedRuns(history, new Set()).map((run) => run.id)).toEqual([
    "mixed",
    ...runs.slice(0, MAX_RUNS - 1).map((run) => run.id),
  ]);
  expect(listedRuns(history, new Set([runId("mixed")]))[0].id).toBe("run-0");
});

it("grows the duration of a live execution, then fixes it to the host timestamps", () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const start = Date.parse(MockExecutions.T0);
  vi.setSystemTime(start + 200);
  const running = MockExecutions.running("markup");
  const stale = MockExecutions.running("offline");
  const skipped = MockExecutions.execution("publish", {
    status: "completed",
    started_at: null,
    completed_at: MockExecutions.T0,
    depends_on: {},
    outcome: {
      kind: "skipped",
      reason: "upstream-failed",
      message: "An upstream cell failed",
      related: [
        {
          cell_id: cellId("health_check"),
          range: null,
          message: "Raised an exception",
        },
      ],
    },
  });
  const build = (record: ExecutionOutput) =>
    withExecutions([record, skipped, stale]);
  const { store, runHistoryAtom } = renderTracing([build(running)], [running]);
  const row = (id: string) =>
    screen.getByTitle(`Execution ${id}`).closest("li");
  expect(row(running.id)).toHaveTextContent("200ms");
  act(() => vi.advanceTimersByTime(400));
  act(() => vi.advanceTimersToNextFrame());
  expect(row(running.id)).toHaveTextContent(`${Date.now() - start}ms`);
  expect(row(stale.id)?.querySelector(".trace-fill")).toBeNull();
  expect(row(skipped.id)).toHaveTextContent("Skipped");
  expect(
    row(skipped.id)?.querySelector(".trace-skip-reason"),
  ).toHaveTextContent("Raised an exception in");
  expect(row(skipped.id)?.querySelector(".trace-fill")).toBeNull();
  const failed = { ...MockExecutions.failed("markup"), id: running.id };
  act(() => store.set(runHistoryAtom, historyOf([build(failed)])));
  act(() => vi.advanceTimersByTime(1000));
  expect(row(running.id)).toHaveTextContent("1.50s");
  expect(row(running.id)?.querySelector(".trace-status")).toHaveTextContent(
    "Failed",
  );
  expect(row(skipped.id)?.querySelector(".trace-node")).toHaveAttribute(
    "title",
    "Skipped · An upstream cell failed",
  );
  expect(
    row(skipped.id)?.querySelector(".trace-skip-reason a"),
  ).toHaveAttribute("href", "#cell-health_check");
});

it.each([false, true])(
  "stops scheduling on collapse and resumes at the current elapsed time (reduced motion: %s)",
  (reduced) => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    mockReducedMotion(reduced);
    const start = Date.parse(MockExecutions.T0);
    vi.setSystemTime(start);
    const running = MockExecutions.running("cell");
    renderTracing([withExecutions([running])], [running]);
    const header = screen.getByRole("button", { name: /^Run 1\b/ });
    const row = () => screen.getByTitle(`Execution ${running.id}`);
    act(() => vi.advanceTimersByTime(reduced ? 249 : 0));
    expect(row()).toHaveTextContent("0ms");
    act(() => {
      if (reduced) {
        vi.advanceTimersByTime(1);
      } else {
        vi.advanceTimersToNextFrame();
      }
    });
    expect(row()).toHaveTextContent(`${Date.now() - start}ms`);
    fireEvent.click(header);
    expect(vi.getTimerCount()).toBe(0);
    vi.setSystemTime(start + 1250);
    fireEvent.click(header);
    expect(row()).toHaveTextContent("1.25s");
    expect(vi.getTimerCount()).toBe(1);
  },
);

it("keeps the run clock moving between executions and stops when the host completes the run", () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const start = Date.parse(MockExecutions.T0);
  vi.setSystemTime(start + 1600);
  const first = MockExecutions.took("first", 500);
  const last = MockExecutions.queued("last");
  const pendingRun = withExecutions([first, last]);
  const { store, executionsAtom, runHistoryAtom } = renderTracing(
    [pendingRun],
    [first, last],
  );
  const hostRun: RunOutput = {
    id: run.id,
    notebook_id: "n1",
    runtime_id: "r1",
    created_at: MockExecutions.T0,
    origin: { kind: "runtime" },
    state: { status: "running", started_at: MockExecutions.T0 },
  };
  const publish = (state: RunOutput["state"]) =>
    store.set(executionsAtom, (before) => ({
      ...before,
      runs: new Map([[run.id, { ...hostRun, state }]]),
    }));
  act(() => publish(hostRun.state));
  const header = screen.getByRole("button", { name: /^Run 1\b/ });
  expect(header).toHaveTextContent("1.60s elapsed");
  const chart = screen.getByLabelText("Time since run started").parentElement;
  const playhead = () =>
    chart?.querySelector<HTMLElement>(".trace-playhead")?.style.left;
  const before = playhead();
  expect(chart?.querySelectorAll(".trace-playhead")).toHaveLength(1);
  expect(within(header).getByText("Running")).toBeVisible();
  expect(within(header).getByText("1 of 2 finished")).toBeVisible();
  expect(screen.getByText("Queued")).toBeVisible();
  expect(
    screen.getByTitle(`Execution ${last.id}`).querySelector(".trace-fill"),
  ).toBeNull();
  act(() => vi.advanceTimersByTime(400));
  expect(playhead()).not.toBe(before);
  fireEvent.click(header);
  act(() => vi.advanceTimersByTime(100));
  expect(header).toHaveTextContent("2.10s elapsed");
  fireEvent.click(header);

  const finished = {
    ...last,
    state: {
      status: "completed",
      started_at: new Date(start + 1900).toISOString(),
      completed_at: new Date(start + 2000).toISOString(),
      outcome: { kind: "succeeded" },
      depends_on: {},
    },
  } satisfies ExecutionOutput;
  act(() => {
    publish({
      status: "completed",
      started_at: MockExecutions.T0,
      completed_at: new Date(start + 2150).toISOString(),
      outcome: { kind: "succeeded" },
    });
    store.set(runHistoryAtom, historyOf([withExecutions([first, finished])]));
  });
  expect(within(header).getByText("Succeeded")).toBeVisible();
  expect(within(header).getByText("2 executions")).toBeVisible();
  expect(header).not.toHaveTextContent("finished");
  expect(
    screen
      .getByLabelText("Time since run started")
      .parentElement?.querySelector(".trace-playhead"),
  ).toBeNull();
  expect(screen.getByTitle(`Execution ${last.id}`)).toHaveTextContent("100ms");
  act(() => vi.advanceTimersByTime(2000));
  expect(header).toHaveTextContent("2.15s elapsed");
});

it("keeps the full run id and omits elapsed time when no execution started", () => {
  const id = runId("cda901fc-2005-4b62-951a-030a4d601f0a");
  renderTracing([
    withExecutions([MockExecutions.interrupted("cancelled")], {
      id,
      state: {
        status: "completed",
        started_at: null,
        completed_at: MockExecutions.T1,
        outcome: { kind: "cancelled" },
      },
    }),
  ]);
  const header = screen.getByRole("button", { name: /^Run cda901fc\b/ });
  expect(header.title).toContain(id);
  expect(header).toHaveTextContent("Cancelled");
  expect(header).toHaveTextContent("1 execution");
  expect(header).not.toHaveTextContent("elapsed");
});

it.each([
  {
    id: "run-2akm5p01b7d4r8wx",
    short: "2akm5p01",
    outcome: { kind: "succeeded" },
    label: "Succeeded",
  },
  {
    id: "f9cfce52-3a22-41d2-a014-28805237bb68",
    short: "f9cfce52",
    outcome: { kind: "failed", message: "Runtime disconnected" },
    label: "Failed",
  },
] as const)(
  "uses the host's run outcome and keeps the original $id available",
  ({ id, short, outcome, label }) => {
    renderTracing([
      withExecutions(
        [MockExecutions.completed("check"), MockExecutions.skipped("publish")],
        {
          id: runId(id),
          state: {
            status: "completed",
            started_at: MockExecutions.T0,
            completed_at: MockExecutions.T1,
            outcome,
          },
        },
      ),
    ]);
    const header = screen.getByRole("button", {
      name: new RegExp(`^Run ${short}\\b`),
    });
    expect(header.querySelector("code")).toHaveTextContent(short);
    expect(header.title).toContain(id);
    expect(within(header).getByText(label)).toBeVisible();
    expect(header).toHaveTextContent("2 executions");
    expect(header).not.toHaveTextContent(/finished|skipped/i);
  },
);

it("orders started executions by time, with pending cells last", () => {
  const later = MockExecutions.execution("later", {
    status: "running",
    started_at: "2026-10-01T10:00:00Z",
  });
  const early = MockExecutions.completed("earlier");
  const queued = MockExecutions.queued("pending");
  renderTracing([withExecutions([queued, later, early])]);
  expect(
    screen.getAllByRole("listitem").map((el) => el.querySelector("a")?.hash),
  ).toEqual(["#cell-earlier", "#cell-later", "#cell-pending"]);
});

it("keeps timing a cell that needs input and switches back to running when its prompt is answered", () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  vi.setSystemTime(Date.parse(MockExecutions.T1) + 100);
  const previous = MockExecutions.completed("prompt");
  const current = MockExecutions.execution("prompt", {
    status: "running",
    started_at: MockExecutions.T1,
  });
  const prompt: Item = {
    kind: "input",
    id: "prompt-1",
    execution_id: current.id,
    seq: 0,
    prompt: "Name?",
    password: false,
    status: "pending",
  };
  const { store, executionsAtom } = renderTracing(
    [withExecutions([previous, current])],
    [{ ...current, items: [prompt] }],
  );
  const row = screen.getByTitle(`Execution ${current.id}`);
  expect(within(row).getByText("Waiting for input")).toBeVisible();
  expect(row).toHaveTextContent("100ms");
  expect(screen.getByTitle(`Execution ${previous.id}`)).toHaveAttribute(
    "data-status",
    "succeeded",
  );
  act(() => vi.advanceTimersByTime(320));
  act(() => vi.advanceTimersToNextFrame());
  const elapsed = `${Date.now() - Date.parse(MockExecutions.T1)}ms`;
  expect(row).toHaveTextContent(elapsed);
  act(() =>
    store.set(
      executionsAtom,
      MockExecutions.inputs([
        { ...current, items: [{ ...prompt, status: "answered" }] },
      ]).executions,
    ),
  );
  expect(within(row).getByText("Running")).toBeVisible();
  expect(row).toHaveTextContent(elapsed);
});

it("previews the source retained by each attempt of a cell", () => {
  const earlier = MockExecutions.completed("sample");
  const later = MockExecutions.completed("sample");
  const restored = MockExecutions.completed("sample");
  renderTracing([
    withExecutions([earlier, later, restored], {
      sources: {
        [earlier.id]: "\n  sample = 1\r\nprint(sample)",
        [later.id]: "sample = 2",
      },
    }),
  ]);
  expect(
    screen.getByTitle(`Execution ${earlier.id}`).querySelector("code")
      ?.textContent,
  ).toBe("sample = 1");
  expect(
    screen.getByTitle(`Execution ${later.id}`).querySelector("code")
      ?.textContent,
  ).toBe("sample = 2");
  expect(
    screen.getByTitle(`Execution ${restored.id}`).querySelector("code"),
  ).toBeNull();
});

it("shows cancellation with or without a duration and distinguishes it from a skipped execution", () => {
  const interrupted = MockExecutions.interrupted("interrupted");
  const unstarted = MockExecutions.execution("unstarted", {
    status: "completed",
    started_at: null,
    completed_at: MockExecutions.T1,
    depends_on: {},
    outcome: { kind: "cancelled" },
  });
  const replaced = MockExecutions.execution("edited", {
    status: "completed",
    started_at: null,
    completed_at: MockExecutions.T1,
    depends_on: {},
    outcome: {
      kind: "skipped",
      reason: "superseded",
      message: "Replaced by a newer execution",
      related: [],
    },
  });
  const failed = MockExecutions.failed("bad");
  renderTracing([
    withExecutions([
      interrupted,
      unstarted,
      replaced,
      failed,
      MockExecutions.completed("independent"),
    ]),
  ]);
  for (const record of [interrupted, unstarted]) {
    const row = screen.getByTitle(`Execution ${record.id}`);
    expect(within(row).getByText("Cancelled")).toBeVisible();
    expect(row.querySelector(".trace-fill") !== null).toBe(
      record === interrupted,
    );
  }
  expect(screen.getByTitle(`Execution ${interrupted.id}`)).toHaveTextContent(
    "1.50s",
  );
  expect(screen.getByTitle(`Execution ${replaced.id}`)).toHaveTextContent(
    "Replaced by a newer execution",
  );
  expect(
    within(screen.getByTitle(`Execution ${failed.id}`)).getByText("Failed"),
  ).toBeVisible();
  const header = screen.getByRole("button", { name: /^Run 1\b/ });
  expect(header).toHaveTextContent("5 executions");
  expect(header).not.toHaveTextContent(/failed|cancelled|skipped/i);
  fireEvent.click(header);
  expect(header).toHaveAttribute("aria-expanded", "false");
  expect(header).toBeVisible();
});
