import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { FilePicker } from "./file-picker";

function Harness(props: {
  accept?: string;
  multiple?: boolean;
  max?: number;
  disabled?: boolean;
}) {
  const [files, setFiles] = useState<File[]>([]);
  return (
    <FilePicker
      label="Files"
      accept=".stl,.3mf"
      files={files}
      onChange={setFiles}
      {...props}
    />
  );
}

const file = (name: string) => new File(["x"], name);
const drop = (...files: File[]) =>
  fireEvent.drop(screen.getByTestId("dropzone"), {
    dataTransfer: { files, types: ["Files"] },
  });
const names = () =>
  screen
    .queryAllByRole("button", { name: /^Remove / })
    .map((b) => b.getAttribute("aria-label")!.replace("Remove ", ""));

describe("FilePicker", () => {
  it("adds dropped files and removes them", async () => {
    render(<Harness multiple max={5} />);
    drop(file("base.STL"), file("plate.3mf"));
    expect(names()).toEqual(["base.STL", "plate.3mf"]);
    expect(screen.getByText(/STL model/)).toBeVisible();
    expect(screen.getByText(/3MF profile/)).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Remove base.STL" }),
    );
    expect(names()).toEqual(["plate.3mf"]);
  });

  it("turns away unsupported dropped files and says why", () => {
    render(<Harness multiple max={5} />);
    drop(file("photo.png"), file("base.stl"));
    expect(names()).toEqual(["base.stl"]);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Not a supported file type: photo.png.",
    );
  });

  it("stops at the limit and names what wasn't added", () => {
    render(<Harness multiple max={2} />);
    drop(file("a.stl"), file("b.stl"), file("c.stl"));
    expect(names()).toEqual(["a.stl", "b.stl"]);
    expect(screen.getByRole("alert")).toHaveTextContent("not added: c.stl");
    expect(screen.getByRole("button", { name: "Choose files" })).toBeDisabled();
    drop(file("d.stl"));
    expect(names()).toEqual(["a.stl", "b.stl"]);
  });

  it("replaces the file when only one is allowed", () => {
    render(<Harness />);
    drop(file("a.stl"));
    drop(file("b.stl"));
    expect(names()).toEqual(["b.stl"]);
  });

  it("ignores drops while disabled", () => {
    render(<Harness disabled />);
    drop(file("a.stl"));
    expect(names()).toEqual([]);
  });

  it("opens the chooser once per click", async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, "click");
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Choose file" }));
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it("keeps a file dropped beside the dropzone from replacing the page", () => {
    render(<Harness />);
    const event = createEvent.drop(document.body, {
      dataTransfer: { files: [file("a.stl")], types: ["Files"] },
    });
    fireEvent(document.body, event);
    expect(event.defaultPrevented).toBe(true);
    expect(names()).toEqual([]);
  });
});
