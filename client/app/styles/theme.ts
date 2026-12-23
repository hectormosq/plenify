import { createTheme } from "@mui/material/styles";

type ColorOfAmounts = { main: string; contrastText: string };

declare module "@mui/material/styles" {
  interface Palette {
    income: ColorOfAmounts;
    expense: ColorOfAmounts;
    field: { border: string };
  }
  interface PaletteOptions {
    income?: ColorOfAmounts;
    expense?: ColorOfAmounts;
    field?: { border: string };
  }
}

export const COLOR_SCHEME_ATTRIBUTE = "data-color-scheme";

const WCAG_AA_TEXT = 4.5;
const HOVER_THAT_KEEPS_DARK_TEXT_READABLE = { light: 0.2, dark: 0.1 };

const light = {
  page: "#f3f4f6",
  card: "#ffffff",
  text: "#171717",
  secondaryText: "#5a6270",
  divider: "#d5d9e0",
  fieldBorder: "#868e9b",
  primary: "#1b7f1b",
  primaryHighlight: "#1b7f1b",
  onFilledColor: "#ffffff",
  income: "#1b7f1b",
  expense: "#c93418",
  error: "#b3261e",
  warning: "#8f5f00",
  info: "#1f66b5",
};

const dark: typeof light = {
  page: "#0a0a0a",
  card: "#1a1f25",
  text: "#ededed",
  secondaryText: "#b3aea5",
  divider: "#454952",
  fieldBorder: "#6b7280",
  primary: "#32cd32",
  primaryHighlight: "#9acd32",
  onFilledColor: "#0a0a0a",
  income: "#32cd32",
  expense: "#ff6347",
  error: "#f0564b",
  warning: "#e6a100",
  info: "#3b8eea",
};

const DARK_HOVER_THAT_KEEPS_EXPENSES_READABLE = "rgba(255, 255, 255, 0.06)";

const paletteOf = (roles: typeof light) => ({
  contrastThreshold: WCAG_AA_TEXT,
  background: { default: roles.page, paper: roles.card },
  text: { primary: roles.text, secondary: roles.secondaryText },
  divider: roles.divider,
  field: { border: roles.fieldBorder },
  primary: { main: roles.primary, light: roles.primaryHighlight, contrastText: roles.onFilledColor },
  secondary: { main: roles.secondaryText },
  income: { main: roles.income, contrastText: roles.onFilledColor },
  expense: { main: roles.expense, contrastText: roles.onFilledColor },
  success: { main: roles.income, contrastText: roles.onFilledColor },
  error: { main: roles.error },
  warning: { main: roles.warning },
  info: { main: roles.info },
});

const theme = createTheme({
  cssVariables: { cssVarPrefix: "pl", colorSchemeSelector: COLOR_SCHEME_ATTRIBUTE },
  colorSchemes: {
    light: { palette: paletteOf(light) },
    dark: {
      palette: {
        ...paletteOf(dark),
        tonalOffset: HOVER_THAT_KEEPS_DARK_TEXT_READABLE,
        action: { hover: DARK_HOVER_THAT_KEEPS_EXPENSES_READABLE },
      },
    },
  },
  components: {
    MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    MuiToggleButton: {
      styleOverrides: {
        root: ({ theme }) => ({
          color: theme.vars!.palette.text.primary,
          borderColor: theme.vars!.palette.field.border,
        }),
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        notchedOutline: ({ theme }) => ({ borderColor: theme.vars!.palette.field.border }),
      },
    },
  },
});

export default theme;
