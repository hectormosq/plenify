import { CSSProperties } from "react";
import theme from "@app/styles/theme";
import { legibleColor } from "./legibleColor";
import classes from "./legibleCategoryColor.module.scss";

export const legibleCategoryColor = (color: string) => ({
  className: classes.shades,
  style: {
    "--category-light": legibleColor(color, theme.colorSchemes.light!.palette.background.paper),
    "--category-dark": legibleColor(color, theme.colorSchemes.dark!.palette.background.paper),
    color: "var(--category-shade)",
    borderColor: "var(--category-shade)",
  } as CSSProperties,
});
