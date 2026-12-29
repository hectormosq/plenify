"use client";

import Header from "./components/header";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { actor, PlenifyContext } from "./context";
import SessionProvider from "./components/SessionProvider";
import CheckoutBadge from "./components/CheckoutBadge/CheckoutBadge";
import DataOperationFailure from "./components/DataOperationFailure/DataOperationFailure";
import DeleteMyDataProvider from "./profile/DeleteMyDataProvider";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v15-appRouter";
import { ThemeProvider } from "@mui/material/styles";
import InitColorSchemeScript from "@mui/material/InitColorSchemeScript";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import theme, { COLOR_SCHEME_ATTRIBUTE } from "./styles/theme";
import { LOCAL_STORAGE_KEYS } from "./services/browserStorage";
import "./styles/styles.scss";

const COLOR_SCHEME_STORAGE_KEY = LOCAL_STORAGE_KEYS.colorScheme;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <InitColorSchemeScript attribute={COLOR_SCHEME_ATTRIBUTE} modeStorageKey={COLOR_SCHEME_STORAGE_KEY} />
        <AppRouterCacheProvider options={{ enableCssLayer: true }}>
          <ThemeProvider theme={theme} modeStorageKey={COLOR_SCHEME_STORAGE_KEY} disableTransitionOnChange>
            <SessionProvider>
              <PlenifyContext.Provider value={actor}>
                <Header />
                <main>
                  <LocalizationProvider dateAdapter={AdapterDayjs}>
                    <DeleteMyDataProvider>
                      <DataOperationFailure>{children}</DataOperationFailure>
                    </DeleteMyDataProvider>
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
