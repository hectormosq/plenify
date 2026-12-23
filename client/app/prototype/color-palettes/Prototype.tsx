"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { GlobalStyles, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { StyledEngineProvider, ThemeProvider, useColorScheme } from "@mui/material/styles";
import { buildTheme, currentDark, lightPalettes, SCHEME_ATTRIBUTE } from "./palettes";
import SampleScreen, { CategoryStyle } from "./SampleScreen";
import ContrastTable from "./ContrastTable";
import classes from "./prototype.module.scss";

const VARIANTS = Object.keys(lightPalettes);

const appVariablesFromTheTheme = {
  [`html[${SCHEME_ATTRIBUTE}]`]: {
    "--background": "var(--pl-palette-background-default)",
    "--foreground": "var(--pl-palette-text-primary)",
    "--componentBackground": "var(--pl-palette-background-paper)",
    "--border": "var(--pl-palette-divider)",
    "--maincolor": "var(--pl-palette-primary-main)",
    "--gradientmaincolor": "var(--pl-palette-primary-main)",
  },
  "header .MuiSvgIcon-root": { color: "var(--pl-palette-text-primary) !important" },
};

type Scheme = "system" | "light" | "dark";

function SwitcherBar({
  variant,
  onVariant,
  compare,
  onCompare,
}: {
  variant: string;
  onVariant: (variant: string) => void;
  compare: boolean;
  onCompare: (compare: boolean) => void;
}) {
  const { mode, setMode } = useColorScheme();
  const cycle = (step: number) =>
    onVariant(VARIANTS[(VARIANTS.indexOf(variant) + step + VARIANTS.length) % VARIANTS.length]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, [contenteditable], [role=tab], [role=combobox], [role=listbox]")) return;
      if (event.key === "ArrowLeft") cycle(-1);
      if (event.key === "ArrowRight") cycle(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className={classes.bar}>
      <button aria-label="Previous palette" onClick={() => cycle(-1)}>←</button>
      <strong>{variant} ({lightPalettes[variant].name})</strong>
      <button aria-label="Next palette" onClick={() => cycle(1)}>→</button>
      <span className={classes.barGroup}>
        {(["system", "light", "dark"] as Scheme[]).map((scheme) => (
          <button key={scheme} aria-pressed={!compare && mode === scheme} onClick={() => { onCompare(false); setMode(scheme); }}>
            {scheme[0].toUpperCase() + scheme.slice(1)}
          </button>
        ))}
        <button aria-pressed={compare} onClick={() => onCompare(!compare)}>Side by side</button>
      </span>
    </div>
  );
}

function Body({ variant, compare }: { variant: string; compare: boolean }) {
  const { mode, systemMode } = useColorScheme();
  const [categoryStyle, setCategoryStyle] = useState<CategoryStyle>("legible");
  const { name, idea, roles } = lightPalettes[variant];
  const shown = (mode === "system" ? systemMode : mode) === "dark" ? "dark" : "light";
  const schemes = compare ? (["light", "dark"] as const) : ([shown] as const);

  return (
    <>
      <p className={classes.intro}>
        <strong>Prototype for #174, invented data.</strong> Light palette {variant}, {name}: {idea} The dark scheme is
        today&apos;s in every variant, with a lighter error red and field border.
      </p>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={categoryStyle}
        onChange={(_, value) => value && setCategoryStyle(value)}
        aria-label="Category style"
        className={classes.categoryStyle}
      >
        <ToggleButton value="text">Category as colored text (today)</ToggleButton>
        <ToggleButton value="legible">Same, shade adjusted to stay legible</ToggleButton>
        <ToggleButton value="dot">Category as colored dot</ToggleButton>
      </ToggleButtonGroup>
      <div className={compare ? classes.sideBySide : undefined}>
        {schemes.map((scheme) => (
          <section key={scheme} className={classes.schemePane} {...{ [SCHEME_ATTRIBUTE]: scheme }}>
            {compare && <h2 className={classes.paneTitle}>{scheme === "light" ? `Light ${variant}` : "Dark"}</h2>}
            <SampleScreen categoryStyle={categoryStyle} card={(scheme === "light" ? roles : currentDark).card} />
            <ContrastTable roles={scheme === "light" ? roles : currentDark} />
          </section>
        ))}
      </div>
    </>
  );
}

export default function Prototype() {
  const router = useRouter();
  const pathname = usePathname();
  const requested = useSearchParams().get("variant") ?? "A";
  const variant = VARIANTS.includes(requested) ? requested : "A";
  const [compare, setCompare] = useState(false);
  const theme = useMemo(() => buildTheme(lightPalettes[variant].roles), [variant]);

  return (
    <StyledEngineProvider injectFirst>
      <ThemeProvider theme={theme} defaultMode="system" storageManager={null}>
        <GlobalStyles styles={appVariablesFromTheTheme} />
        <Body variant={variant} compare={compare} />
        <SwitcherBar
          variant={variant}
          onVariant={(next) => router.replace(`${pathname}?variant=${next}`, { scroll: false })}
          compare={compare}
          onCompare={setCompare}
        />
      </ThemeProvider>
    </StyledEngineProvider>
  );
}
