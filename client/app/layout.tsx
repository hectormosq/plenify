"use client";

import { Geist, Geist_Mono } from "next/font/google";
import Header from "./components/header";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { actor, PlenifyContext } from "./context";
import SessionProvider from "./components/SessionProvider";
import CheckoutBadge from "./components/CheckoutBadge/CheckoutBadge";
import DataOperationFailure from "./components/DataOperationFailure/DataOperationFailure";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v15-appRouter";
import { ThemeProvider } from "@mui/material/styles";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import theme from "./styles/theme";
import "./styles/styles.scss";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <AppRouterCacheProvider options={{ enableCssLayer: true }}>
          <ThemeProvider theme={theme} storageManager={null}>
            <SessionProvider>
              <PlenifyContext.Provider value={actor}>
                <Header />
                <main>
                  <LocalizationProvider dateAdapter={AdapterDayjs}>
                    <DataOperationFailure>{children}</DataOperationFailure>
                  </LocalizationProvider>
                </main>
              </PlenifyContext.Provider>
            </SessionProvider>
            {process.env.NODE_ENV === "development" && <CheckoutBadge />}
          </ThemeProvider>
        </AppRouterCacheProvider>
        <SpeedInsights />
      </body>
    </html>
  );
}
