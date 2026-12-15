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
  acceptSliced?: boolean;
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

  it("turns away sliced gcode.3mf files and says why", () => {
    render(<Harness multiple max={5} />);
    drop(file("tube.gcode.3mf"), file("plate.3mf"));
    expect(names()).toEqual(["plate.3mf"]);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Sliced gcode.3mf files can't be added here: tube.gcode.3mf.",
    );
    drop(file("TUBE.GCODE.3MF"));
    expect(names()).toEqual(["plate.3mf"]);
    expect(screen.getByRole("alert")).toHaveTextContent("TUBE.GCODE.3MF");
  });

  it("doesn't count refused sliced files against the limit", () => {
    render(<Harness multiple max={1} />);
    drop(file("a.gcode.3mf"), file("b.3mf"));
    expect(names()).toEqual(["b.3mf"]);
    expect(screen.getByRole("alert")).not.toHaveTextContent("not added");
  });

  it("keeps the current file when only a sliced one is dropped", () => {
    render(<Harness />);
    drop(file("a.3mf"));
    drop(file("a.gcode.3mf"));
    expect(names()).toEqual(["a.3mf"]);
  });

  it("accepts sliced files when asked", () => {
    render(<Harness acceptSliced />);
    drop(file("tube.gcode.3mf"));
    expect(names()).toEqual(["tube.gcode.3mf"]);
    expect(screen.getByText(/Sliced 3MF/)).toBeVisible();
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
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
