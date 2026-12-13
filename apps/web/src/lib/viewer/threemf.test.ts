import { describe, expect, it } from "vitest";
import { MODEL_COLOR, modelColor } from "./scene";
import { filamentColor } from "./threemf";

const meta = (extruder: number) =>
  `<metadata key="extruder" value="${extruder}"/>`;
const part = (extruder: number, subtype = "normal_part") =>
  `<part id="1" subtype="${subtype}">${meta(extruder)}</part>`;
const object = (id: string, extruder: number, parts = "") =>
  `<object id="${id}">${meta(extruder)}${parts}</object>`;
const settings = (...objects: string[]) =>
  `<config>${objects.join("")}</config>`;
const project = JSON.stringify({
  filament_colour: ["#FF0000", "#00FF00", "#0000FFFF"],
});

const pick = (model: string | null, ids = ["1", "2"], colors = project) =>
  filamentColor(model, colors, new Set(ids));

describe("filamentColor", () => {
  it("uses the filament on the most printed parts", () => {
    const model = settings(
      object("1", 1, part(2) + part(2) + part(1)),
      // Modifiers don't count.
      object("2", 1, part(3, "modifier_part") + part(3, "modifier_part")),
    );
    expect(pick(model)).toBe("#00FF00");
  });

  it("only looks at the objects asked for, and drops any alpha", () => {
    const model = settings(object("1", 1), object("2", 3));
    expect(pick(model, ["2"])).toBe("#0000FF");
    // A tie goes to the lowest-numbered filament.
    expect(pick(model)).toBe("#FF0000");
  });

  it("falls back to the first filament, or none without settings", () => {
    expect(pick(null)).toBe("#FF0000");
    expect(pick(settings(object("1", 9)))).toBeNull();
    expect(filamentColor(null, null, new Set())).toBeNull();
    expect(filamentColor(null, "not json", new Set())).toBeNull();
  });
});

describe("modelColor", () => {
  it("keeps white and black visible", () => {
    expect(modelColor("#FFFFFF").getHexString()).toBe("bfbfbf");
    expect(modelColor("#000000").getHexString()).toBe("333333");
    expect(modelColor("#9D432C").getHexString()).toBe("9d432c");
    expect(modelColor(null)).toBe(MODEL_COLOR);
  });
});
