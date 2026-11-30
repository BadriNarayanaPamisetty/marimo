/* Copyright 2026 Marimo. All rights reserved. */

import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { cellId } from "@/__tests__/branded";
import { MarimoErrorOutput } from "../MarimoErrorOutput";

it.each(["", ": "])(
  "separates the upstream cell link from the formatted stop reason (suffix %j)",
  (suffix) => {
    const reason = "An upstream cell called `mo.stop`";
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
    const code = screen.getByText("mo.stop", { selector: "code" });
    expect(code.closest("p")?.textContent).toBe(
      "An upstream cell called mo.stop",
    );
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "#cell-source");
    expect(link.closest("p")).toHaveTextContent(/^Upstream cell /);
  },
);
