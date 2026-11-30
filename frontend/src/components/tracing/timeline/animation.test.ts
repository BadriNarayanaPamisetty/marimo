/* Copyright 2026 Marimo. All rights reserved. */

import { expect, it } from "vitest";
import { advanceTimeline, type TimelineInput } from "./animation";

const input: TimelineInput = {
  runId: "run",
  start: 0,
  end: 1500,
  following: true,
  spans: {
    done: { start: 500, end: 1000, open: false },
    running: { start: 1500, end: 1500, open: true },
    pending: null,
  },
};

it("moves ticks, settled spans and the growing bar through the same zoom", () => {
  let state = advanceTimeline(null, input, 1510);
  let sawFadingTick = false;
  for (let now = 1526; now < 15_000; now += 16) {
    const { frame: before } = state;
    state = advanceTimeline(state, input, now);
    const { frame } = state;
    expect(frame.playhead).toBeGreaterThanOrEqual(before.playhead ?? 0);
    expect(frame.extent - before.extent).toBeLessThan(20);
    expect(frame.rows.done?.offsetMs).toBe(500);
    expect(frame.rows.done?.widthMs).toBe(500);
    expect(frame.rows.done).toBe(before.rows.done);
    const bar = frame.rows.running;
    expect(
      bar && ((bar.offsetMs + bar.widthMs) * 100) / frame.extent,
    ).toBeCloseTo(frame.playhead ?? Number.NaN);
    expect(frame.rows.pending).toBeNull();
    sawFadingTick ||= frame.ticks.some(
      (tick) => tick.opacity > 0 && tick.opacity < 1,
    );
  }
  expect(sawFadingTick).toBe(true);
});

it("joins a newly running span to the playhead and settles its host-reported duration", () => {
  const pending = advanceTimeline(
    null,
    { ...input, spans: { cell: null } },
    2000,
  );
  const arrival = {
    ...input,
    spans: { cell: { start: 1900, end: 1900, open: true } },
  };
  const open = advanceTimeline(pending, arrival, 2016);
  const bar = open.frame.rows.cell;
  expect(
    bar && ((bar.offsetMs + bar.widthMs) * 100) / open.frame.extent,
  ).toBeCloseTo(open.frame.playhead ?? Number.NaN);
  let grown = open;
  for (let now = 2032; now <= 2416; now += 16) {
    grown = advanceTimeline(grown, arrival, now);
  }
  const completed = {
    ...input,
    following: false,
    end: 2300,
    spans: { cell: { start: 1900, end: 2300, open: false } },
  };
  const received = advanceTimeline(grown, completed, 2432);
  expect(received.frame.rows.cell?.widthMs).toBeCloseTo(
    grown.frame.rows.cell?.widthMs ?? Number.NaN,
  );
  expect(received.frame.rows.cell?.duration).toBe(400);
  const settled = advanceTimeline(received, completed, 2832);
  expect(settled.moving).toBe(false);
  expect(received.frame.extent).toBeCloseTo(grown.frame.extent);
  const settling = advanceTimeline(received, completed, 2512);
  expect(settling.frame.extent).toBeLessThan(received.frame.extent);
  expect(settling.frame.extent).toBeGreaterThan(settled.frame.extent);
  expect(settled.frame.extent).toBe(2300);
  expect(settled.frame.rows.cell?.widthMs).toBeCloseTo(400);
  const reduced = advanceTimeline(grown, completed, 2432, { reduced: true });
  expect(reduced.frame).toEqual(settled.frame);
});

it.each([5, 500, 12_000])(
  "fits a finished %ims run the same way live and from history",
  (duration) => {
    const start = 10_000;
    const end = start + duration;
    const completed = {
      runId: "r",
      start,
      end,
      following: false,
      spans: { cell: { start, end, open: false } },
    };
    const live = advanceTimeline(null, { ...completed, following: true }, end);
    expect(live.frame.extent - duration).toBeLessThan(50);
    const closing = advanceTimeline(live, completed, end);
    const settled = advanceTimeline(closing, completed, end + 200);
    expect(settled.frame.extent).toBe(duration);
    expect(settled.frame).toEqual(advanceTimeline(null, completed, end).frame);
  },
);
