/* Copyright 2026 Marimo. All rights reserved. */

// Each coarser interval is a multiple of the previous one, so its ticks keep their identity.
const INTERVALS = [
  1, 5, 25, 50, 100, 200, 1000, 2000, 10_000, 30_000, 60_000, 120_000, 600_000,
  1_800_000, 3_600_000, 21_600_000, 86_400_000,
];

export function timelineTicks(extent: number, maxTicks: number) {
  const spacing = extent / maxTicks;
  const index = INTERVALS.findIndex((step) => step >= spacing * 0.75);
  const day = 86_400_000;
  const step =
    INTERVALS[index] ?? day * 2 ** Math.ceil(Math.log2(spacing / day));
  const major = index < 0 ? step * 2 : (INTERVALS[index + 1] ?? step * 2);
  // Minor ticks fade as their labels get closer together; major ticks stay in place.
  const minorOpacity = Math.min(1, Math.max(0, (step / spacing - 0.75) * 4));
  return Array.from({ length: Math.floor(extent / step) + 1 }, (_, i) => {
    const value = i * step;
    const edgeOpacity = Math.min(1, (extent - value) / (spacing / 2));
    return {
      value,
      opacity: Math.min(value % major === 0 ? 1 : minorOpacity, edgeOpacity),
    };
  });
}

export function timelineLabel(milliseconds: number) {
  if (milliseconds < 1000) {
    return `${Math.round(milliseconds)}${milliseconds === 0 ? "s" : "ms"}`;
  }
  const seconds = Math.round(milliseconds / 1000);
  if (seconds < 60) {
    return `${milliseconds / 1000}s`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m${seconds % 60 ? ` ${seconds % 60}s` : ""}`;
  }
  return `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`;
}
