import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { ThemeProvider } from "@mui/material/styles";
import FinanceOverviewTabs from "./finance-overview-tabs";
import theme from "../styles/theme";

const noTransactions = { ALL: [], INCOME: [], EXPENSE: [] };
const noCategories = {};

jest.mock("../hooks/usePlenifyState", () => ({
  usePlenifyState: () => ({ transactions: noTransactions, categories: noCategories }),
}));

describe("The dashboard chart", () => {
  it.each(["light", "dark"] as const)("writes its empty message in the theme's text color, in %s", (colorScheme) => {
    render(
      <ThemeProvider theme={theme} defaultMode={colorScheme}>
        <FinanceOverviewTabs />
      </ThemeProvider>
    );

    expect(getComputedStyle(screen.getByText("No data to display")).fill).toBe("var(--pl-palette-text-primary)");
  });
});
