import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Input } from "./input";
import { Textarea } from "./textarea";

describe("writing help", () => {
  it("is off for inputs, unless a field opts in", () => {
    render(
      <>
        <Input aria-label="Title" />
        <Input aria-label="Opted in" autoCapitalize="words" />
      </>,
    );
    const title = screen.getByLabelText("Title");
    expect(title).toHaveAttribute("autocorrect", "off");
    expect(title).toHaveAttribute("autocapitalize", "off");
    expect(title).toHaveAttribute("spellcheck", "false");
    expect(screen.getByLabelText("Opted in")).toHaveAttribute(
      "autocapitalize",
      "words",
    );
  });

  it("is on for text areas (descriptions and notes)", () => {
    render(<Textarea aria-label="Description" />);
    const description = screen.getByLabelText("Description");
    expect(description).toHaveAttribute("autocorrect", "on");
    expect(description).toHaveAttribute("autocapitalize", "sentences");
    expect(description).toHaveAttribute("spellcheck", "true");
  });
});
