import { common } from "@mui/material/colors";
import { darken, decomposeColor, hslToRgb } from "@mui/material/styles";

const MINIMUM_TEXT_CONTRAST = 4.5;
const HALVINGS_FINER_THAN_ONE_8_BIT_STEP = 16;

const rgbChannelsOf = (color: string) => {
  const parsed = decomposeColor(color);
  return parsed.type.startsWith("hsl") ? decomposeColor(hslToRgb(color)).values : parsed.values;
};

const relativeLuminance = (color: string) => {
  const [red, green, blue] = rgbChannelsOf(color).map((channel) => {
    const share = channel / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const contrastRatio = (one: string, other: string) => {
  const [darker, lighter] = [relativeLuminance(one), relativeLuminance(other)].sort((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
};

const hslOf = (color: string) => {
  const [red, green, blue] = rgbChannelsOf(color).map((channel) => channel / 255);
  const max = Math.max(red, green, blue);
  const chroma = max - Math.min(red, green, blue);
  const lightness = max - chroma / 2;
  const saturation = chroma === 0 ? 0 : chroma / (1 - Math.abs(2 * lightness - 1));
  const sector =
    chroma === 0 ? 0
    : max === red ? ((green - blue) / chroma + 6) % 6
    : max === green ? (blue - red) / chroma + 2
    : (red - green) / chroma + 4;
  return [sector * 60, saturation * 100, lightness * 100];
};

const lighterKeepingSaturation = (color: string) => {
  const [hue, saturation, lightness] = hslOf(color);
  return (amount: number) => hslToRgb(`hsl(${hue}, ${saturation}%, ${lightness + (100 - lightness) * amount}%)`);
};

const adjustedUntilLegible = (color: string, background: string) => {
  const contrast = contrastRatio(color, background);
  if (!Number.isFinite(contrast) || contrast >= MINIMUM_TEXT_CONTRAST) return color;

  const lighterIsMoreLegible =
    contrastRatio(common.white, background) > contrastRatio(common.black, background);
  const shiftedBy = lighterIsMoreLegible ? lighterKeepingSaturation(color) : (amount: number) => darken(color, amount);

  let tooLittle = 0;
  let enough = 1;
  for (let halving = 0; halving < HALVINGS_FINER_THAN_ONE_8_BIT_STEP; halving++) {
    const amount = (tooLittle + enough) / 2;
    if (contrastRatio(shiftedBy(amount), background) >= MINIMUM_TEXT_CONTRAST) enough = amount;
    else tooLittle = amount;
  }
  return shiftedBy(enough);
};

export const legibleColor = (color: string, background: string) => {
  try {
    return adjustedUntilLegible(color, background);
  } catch {
    return color;
  }
};
