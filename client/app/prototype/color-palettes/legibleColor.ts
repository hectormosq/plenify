import { darken, getContrastRatio, lighten } from "@mui/material/styles";

const MINIMUM = 4.5;
const STEP = 0.02;

export const legibleColor = (color: string, background: string) => {
  const shift = getContrastRatio("#ffffff", background) > getContrastRatio("#000000", background) ? lighten : darken;
  for (let amount = 0; amount < 1; amount += STEP) {
    const candidate = amount === 0 ? color : shift(color, amount);
    if (getContrastRatio(candidate, background) >= MINIMUM) return candidate;
  }
  return shift(color, 1);
};
