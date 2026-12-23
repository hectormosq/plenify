import { CSSProperties } from "react";
import theme from "@app/styles/theme";
import { legibleColor } from "./legibleColor";
import classes from "./legibleCategoryColor.module.scss";

const shadesByColor = new Map<string, CSSProperties>();

const shadesOf = (color: string) => {
  const known = shadesByColor.get(color);
  if (known) return known;
  const shades = {
    "--category-light": legibleColor(color, theme.colorSchemes.light!.palette.background.paper),
    "--category-dark": legibleColor(color, theme.colorSchemes.dark!.palette.background.paper),
  } as CSSProperties;
  shadesByColor.set(color, shades);
  return shades;
};

export const legibleCategoryColor = (color: string) => ({
  className: classes.shades,
  style: shadesOf(color),
});
