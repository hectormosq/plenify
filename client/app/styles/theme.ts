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

const WCAG_AA_TEXT = 4.5;

const light = {
  page: "#f3f4f6",
  card: "#ffffff",
  text: "#171717",
  secondaryText: "#5a6270",
  divider: "#d5d9e0",
  fieldBorder: "#868e9b",
  primary: "#1b7f1b",
  primaryHighlight: "#1b7f1b",
  onPrimary: "#ffffff",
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
  onPrimary: "#0a0a0a",
  income: "#32cd32",
  expense: "#ff6347",
  error: "#f0564b",
  warning: "#e6a100",
  info: "#3b8eea",
};

const paletteOf = (roles: typeof light) => ({
  contrastThreshold: WCAG_AA_TEXT,
  background: { default: roles.page, paper: roles.card },
  text: { primary: roles.text, secondary: roles.secondaryText },
  divider: roles.divider,
  field: { border: roles.fieldBorder },
  primary: { main: roles.primary, light: roles.primaryHighlight, contrastText: roles.onPrimary },
  secondary: { main: roles.secondaryText },
  income: { main: roles.income, contrastText: roles.onPrimary },
  expense: { main: roles.expense, contrastText: roles.onPrimary },
  success: { main: roles.income, contrastText: roles.onPrimary },
  error: { main: roles.error },
  warning: { main: roles.warning },
  info: { main: roles.info },
});

const theme = createTheme({
  cssVariables: { cssVarPrefix: "pl", colorSchemeSelector: "media" },
  colorSchemes: { light: { palette: paletteOf(light) }, dark: { palette: paletteOf(dark) } },
  components: {
    MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    MuiOutlinedInput: {
      styleOverrides: {
        notchedOutline: ({ theme }) => ({ borderColor: theme.vars!.palette.field.border }),
      },
    },
  },
});

export default theme;
