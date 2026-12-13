import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { PlateSwitcher } from "./plate-switcher";

const plates = [
  { index: 1, name: "US Dollar" },
  { index: 2, name: null },
  { index: 3, name: "US Quarter" },
];

function Harness() {
  const [selected, setSelected] = useState(1);
  return (
    <PlateSwitcher plates={plates} selected={selected} onSelect={setSelected} />
  );
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("PlateSwitcher", () => {
  it("steps through the plates and stops at each end", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(button("Previous plate")).toBeDisabled();
    await user.click(button("Next plate"));
    expect(button(/Plate 2.*2 of 3/)).toBeVisible();
    await user.click(button("Next plate"));
    expect(button(/3\. US Quarter.*3 of 3/)).toBeVisible();
    expect(button("Next plate")).toBeDisabled();
  });

  it("jumps to any plate from the list", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(button(/1\. US Dollar/));
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(3);
    await user.click(
      screen.getByRole("menuitemradio", { name: "3. US Quarter" }),
    );
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(button(/3\. US Quarter.*3 of 3/)).toBeVisible();
  });
});
