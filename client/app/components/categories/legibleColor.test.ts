import { decomposeColor } from "@mui/material/styles";
import theme from "@app/styles/theme";
import { defaultCategory, restCategories } from "../../../../server/src/constants/categories";
import { legibleColor } from "./legibleColor";

const seedColors = Object.values({ ...defaultCategory, ...restCategories }).map(({ color }) => color);

const luminanceOf = (color: string) => {
  const [red, green, blue] = decomposeColor(color).values.map((channel) => {
    const share = channel / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const exactContrast = (color: string, background: string) => {
  const [darker, lighter] = [luminanceOf(color), luminanceOf(background)].sort((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
};

describe.each(["light", "dark"] as const)("legible color on a %s card", (scheme) => {
  const card = theme.colorSchemes[scheme]!.palette.background.paper;
  const shown = seedColors.map((color) => legibleColor(color, card));

  it("reaches 4.5:1 for every Seed category", () => {
    expect(shown.filter((color) => exactContrast(color, card) < 4.5)).toEqual([]);
  });

  it("leaves a color that already passes unchanged", () => {
    const passing = seedColors.filter((color) => exactContrast(color, card) >= 4.5);

    expect(passing.length).toBeGreaterThan(0);
    expect(passing.map((color) => legibleColor(color, card))).toEqual(passing);
  });

  it("keeps the Seed categories apart", () => {
    expect(new Set(shown).size).toBe(new Set(seedColors).size);
  });

  it("changes a color by no more than it needs", () => {
    const barelyPassing = shown.filter((color, index) => color !== seedColors[index]);

    expect(barelyPassing.filter((color) => exactContrast(color, card) > 4.6)).toEqual([]);
  });
});

describe("legible color of a color that can't be read", () => {
  it.each(["", "tomato", "#zzzzzz", "not a color"])("gives %p back as it is", (color) => {
    expect(legibleColor(color, theme.colorSchemes.light!.palette.background.paper)).toBe(color);
  });

  it("gives back a missing color as it is", () => {
    expect(legibleColor(undefined as unknown as string, theme.colorSchemes.dark!.palette.background.paper)).toBeUndefined();
  });
});
