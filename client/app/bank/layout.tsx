"use client";

import { ReactNode } from "react";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import { BankDataProvider } from "./lib/BankDataContext";
import BankNav from "./components/BankNav";

const darkTheme = createTheme({
  palette: {
    mode: "dark",
    background: { default: "#0a0a0a", paper: "#1a1f25" },
    text: { primary: "#ededed" },
  },
});

export default function BankLayout({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider theme={darkTheme}>
      <BankDataProvider>
        <BankNav />
        {children}
      </BankDataProvider>
    </ThemeProvider>
  );
}
