import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { TagsInput } from "./tags-input";

function Harness({ initial = [] as string[] }) {
  const [tags, setTags] = useState(initial);
  return (
    <>
      <TagsInput value={tags} onChange={setTags} />
      <output data-testid="tags">{tags.join("|")}</output>
    </>
  );
}

describe("TagsInput", () => {
  it("adds lowercase tags on Enter and comma, without duplicates", async () => {
    render(<Harness />);
    const user = userEvent.setup();
    const input = screen.getByLabelText("Tags");
    await user.type(input, "Kitchen{Enter}christmas TREE,kitchen{Enter}");
    expect(screen.getByTestId("tags")).toHaveTextContent(
      "kitchen|christmas tree",
    );
  });

  it("adds tags on semicolon and splits pasted lists", async () => {
    render(<Harness />);
    const user = userEvent.setup();
    const input = screen.getByLabelText("Tags");
    await user.type(input, "garden;");
    await user.click(input);
    await user.paste("Desk, cable clips; desk");
    expect(screen.getByTestId("tags")).toHaveTextContent(
      "garden|desk|cable clips",
    );
    // The chips are inside the field.
    expect(
      screen.getByRole("list", { name: "Selected tags" }).parentElement,
    ).toContainElement(input);
  });

  it("keeps an invalid pasted tag in the field to fix", async () => {
    render(<Harness />);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Tags"));
    await user.paste("desk, v-2, lamp");
    expect(screen.getByTestId("tags")).toHaveTextContent("desk");
    expect(screen.getByLabelText("Tags")).toHaveValue("v-2, lamp");
    expect(
      screen.getByText("Tags may only contain letters, numbers and spaces"),
    ).toBeVisible();
  });

  it("removes the last tag with Backspace in an empty field", async () => {
    render(<Harness initial={["desk", "lamp"]} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tags"), "{Backspace}");
    expect(screen.getByTestId("tags")).toHaveTextContent("desk");
  });

  it("shows an error for invalid tags", async () => {
    render(<Harness />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tags"), "v-2{Enter}");
    expect(
      screen.getByText("Tags may only contain letters, numbers and spaces"),
    ).toBeVisible();
    expect(screen.getByTestId("tags")).toHaveTextContent("");
  });

  it("removes tags and stops at five", async () => {
    render(<Harness initial={["a", "b", "c", "d", "e"]} />);
    const user = userEvent.setup();
    expect(screen.getByLabelText("Tags")).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Remove tag c" }));
    expect(screen.getByTestId("tags")).toHaveTextContent("a|b|d|e");
    expect(screen.getByLabelText("Tags")).toBeEnabled();
  });
});

describe("writing help", () => {
  it("is off for the tag field", () => {
    render(<Harness />);
    const input = screen.getByLabelText("Tags");
    expect(input).toHaveAttribute("autocorrect", "off");
    expect(input).toHaveAttribute("autocapitalize", "off");
    expect(input).toHaveAttribute("spellcheck", "false");
  });
});
