import { createTheme } from "@mui/material/styles";

declare module "@mui/material/styles" {
  interface Palette {
    income: { main: string; contrastText: string };
    expense: { main: string; contrastText: string };
    field: { border: string };
  }
  interface PaletteOptions {
    income?: { main: string; contrastText: string };
    expense?: { main: string; contrastText: string };
    field?: { border: string };
  }
}

declare module "@mui/material/ToggleButton" {
  interface ToggleButtonPropsColorOverrides {
    income: true;
    expense: true;
  }
}

export interface Roles {
  page: string;
  card: string;
  text: string;
  secondaryText: string;
  divider: string;
  fieldBorder: string;
  primary: string;
  onPrimary: string;
  income: string;
  expense: string;
  error: string;
  warning: string;
  info: string;
}

export const currentDark: Roles = {
  page: "#0a0a0a",
  card: "#1a1f25",
  text: "#ededed",
  secondaryText: "#b3aea5",
  divider: "#454952",
  fieldBorder: "#454952",
  primary: "#32cd32",
  onPrimary: "#0a0a0a",
  income: "#32cd32",
  expense: "#ff6347",
  error: "#ed4337",
  warning: "#e6a100",
  info: "#3b8eea",
};

export const lightPalettes: Record<string, { name: string; idea: string; roles: Roles }> = {
  A: {
    name: "Neutral",
    idea: "Grey page, white cards. The green appears only where it means something.",
    roles: {
      page: "#f3f4f6",
      card: "#ffffff",
      text: "#171717",
      secondaryText: "#5a6270",
      divider: "#d5d9e0",
      fieldBorder: "#868e9b",
      primary: "#1b7f1b",
      onPrimary: "#ffffff",
      income: "#1b7f1b",
      expense: "#c93418",
      error: "#b3261e",
      warning: "#8f5f00",
      info: "#1f66b5",
    },
  },
  B: {
    name: "Warm paper",
    idea: "Cream page and cards, brown text, olive green. Echoes the warm greys the dark scheme already uses for labels.",
    roles: {
      page: "#f5efe3",
      card: "#fffcf5",
      text: "#2a2520",
      secondaryText: "#6b6155",
      divider: "#ddd3c2",
      fieldBorder: "#94897a",
      primary: "#4a7212",
      onPrimary: "#ffffff",
      income: "#4a7212",
      expense: "#b8401f",
      error: "#a32a1c",
      warning: "#875800",
      info: "#2b6490",
    },
  },
  C: {
    name: "Green tint",
    idea: "White page, green-tinted cards. The brand is present on every surface.",
    roles: {
      page: "#ffffff",
      card: "#eaf5e8",
      text: "#10240f",
      secondaryText: "#465a45",
      divider: "#b7cbb4",
      fieldBorder: "#6f876c",
      primary: "#0f6b2f",
      onPrimary: "#ffffff",
      income: "#0f6b2f",
      expense: "#b3261e",
      error: "#9c1c15",
      warning: "#7a5000",
      info: "#1c5a9c",
    },
  },
};

const muiPalette = (roles: Roles) => ({
  background: { default: roles.page, paper: roles.card },
  text: { primary: roles.text, secondary: roles.secondaryText },
  divider: roles.divider,
  field: { border: roles.fieldBorder },
  primary: { main: roles.primary, contrastText: roles.onPrimary },
  income: { main: roles.income, contrastText: roles.onPrimary },
  expense: { main: roles.expense, contrastText: roles.onPrimary },
  error: { main: roles.error },
  warning: { main: roles.warning },
  info: { main: roles.info },
  success: { main: roles.income },
});

export const SCHEME_ATTRIBUTE = "data-pl-scheme";

export const buildTheme = (light: Roles) =>
  createTheme({
    cssVariables: { cssVarPrefix: "pl", colorSchemeSelector: SCHEME_ATTRIBUTE },
    colorSchemes: { light: { palette: muiPalette(light) }, dark: { palette: muiPalette(currentDark) } },
    shape: { borderRadius: 8 },
    typography: { fontFamily: "Arial, Helvetica, sans-serif" },
    components: {
      MuiButton: { styleOverrides: { root: { textTransform: "none", fontWeight: 500 } } },
      MuiToggleButton: { styleOverrides: { root: { textTransform: "none" } } },
      MuiTab: { styleOverrides: { root: { textTransform: "none" } } },
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
      MuiOutlinedInput: {
        styleOverrides: {
          notchedOutline: ({ theme }) => ({ borderColor: theme.vars!.palette.field.border }),
        },
      },
    },
  });
