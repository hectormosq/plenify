import { createTheme } from "@mui/material/styles";
import type { PieChartProps } from "@mui/x-charts/PieChart";

type ColorOfAmounts = { main: string; contrastText: string };

declare module "@mui/material/styles" {
  interface CssThemeVariables {
    enabled: true;
  }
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
  interface Components {
    MuiPieChart?: { defaultProps?: Partial<PieChartProps> };
  }
}

declare module "@mui/material/ToggleButton" {
  interface ToggleButtonPropsColorOverrides {
    income: true;
    expense: true;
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
  disabled: "rgba(23, 23, 23, 0.45)",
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
  disabled: "rgba(237, 237, 237, 0.45)",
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

const CARD_SHADOW = "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)";
const opacity = { inputPlaceholder: 1 };

const paletteOf = (roles: typeof light) => ({
  contrastThreshold: WCAG_AA_TEXT,
  background: { default: roles.page, paper: roles.card },
  text: { primary: roles.text, secondary: roles.secondaryText },
  divider: roles.divider,
  field: { border: roles.fieldBorder },
  action: { disabled: roles.disabled },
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
    light: { palette: paletteOf(light), opacity },
    dark: {
      opacity,
      palette: {
        ...paletteOf(dark),
        tonalOffset: HOVER_THAT_KEEPS_DARK_TEXT_READABLE,
        action: { ...paletteOf(dark).action, hover: DARK_HOVER_THAT_KEEPS_EXPENSES_READABLE },
      },
    },
  },
  components: {
    MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          variants: [{ props: ({ variant }) => variant !== "outlined", style: { boxShadow: CARD_SHADOW } }],
        },
      },
    },
    MuiAutocomplete: {
      styleOverrides: {
        listbox: ({ theme }) => ({
          "& .MuiAutocomplete-option": {
            '&[aria-selected="true"]': { backgroundColor: theme.vars!.palette.action.selected },
            '&.Mui-focused, &.Mui-focused[aria-selected="true"]': { backgroundColor: theme.vars!.palette.action.focus },
          },
        }),
      },
    },
    MuiPieChart: {
      defaultProps: { slotProps: { noDataOverlay: { style: { fill: "var(--pl-palette-text-primary)" } } } },
    },
    MuiButton: { styleOverrides: { root: { textTransform: "none" } } },
    MuiToggleButton: {
      styleOverrides: {
        root: ({ theme }) => ({
          color: theme.vars!.palette.text.primary,
          borderColor: theme.vars!.palette.field.border,
          variants: (["income", "expense"] as const).map((color) => ({
            props: { color },
            style: {
              "&, &.MuiToggleButtonGroup-grouped.MuiToggleButtonGroup-lastButton": {
                borderColor: theme.vars!.palette[color].main,
              },
              "&.Mui-selected, &.Mui-selected:hover": {
                backgroundColor: theme.vars!.palette[color].main,
                color: theme.vars!.palette[color].contrastText,
              },
            },
          })),
        }),
      },
    },
    MuiTabs: {
      styleOverrides: {
        indicator: ({ theme }) => ({ backgroundColor: theme.vars!.palette.primary.light }),
      },
    },
    MuiTab: {
      styleOverrides: {
        root: ({ theme }) => ({
          color: theme.vars!.palette.text.primary,
          "&.Mui-selected": { color: theme.vars!.palette.primary.light },
        }),
      },
    },
    MuiStepLabel: {
      styleOverrides: {
        label: ({ theme }) => ({ "&.Mui-completed": { color: theme.vars!.palette.primary.main } }),
      },
    },
    MuiInputBase: {
      styleOverrides: {
        input: ({ theme }) => ({ "&::placeholder": { color: theme.vars!.palette.text.secondary } }),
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
