/* Copyright 2026 Marimo. All rights reserved. */

import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { cellId } from "@/__tests__/branded";
import { MarimoErrorOutput } from "../MarimoErrorOutput";

it.each(["", ": "])(
  "separates the upstream cell link from the formatted stop reason (suffix %j)",
  (suffix) => {
    const reason = "Call `mo.stop`, then check `mo.stop` again.";
    render(
      <MarimoErrorOutput
        cellId={undefined}
        errors={[
          {
            type: "ancestor-stopped",
            raising_cell: cellId("source"),
            msg: reason + suffix,
          },
        ]}
      />,
    );
    const spans = screen.getAllByText("mo.stop", { selector: "code" });
    expect(spans).toHaveLength(2);
    expect(spans[0].closest("p")?.textContent).toBe(
      "Call mo.stop, then check mo.stop again.",
    );
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "#cell-source");
    expect(link.closest("p")).toHaveTextContent(/^Upstream cell /);
  },
);
