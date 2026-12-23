import { useId } from "react";
import { ToggleButton, ToggleButtonGroup } from "@mui/material";
import { useColorScheme } from "@mui/material/styles";
import CheckIcon from "@mui/icons-material/Check";
import { colorSchemeOptions } from "./colorSchemeOptions";
import classes from "./ColorScheme.module.scss";

export default function ColorSchemeToggle() {
  const { mode: picked, setMode } = useColorScheme();
  const titleId = useId();

  return (
    <div className={classes.toggle}>
      <span id={titleId} className={classes.toggleTitle}>
        Color scheme
      </span>
      <ToggleButtonGroup exclusive fullWidth size="small" value={picked ?? null} aria-labelledby={titleId}>
        {colorSchemeOptions.map(({ mode, label }) => (
          <ToggleButton key={mode} value={mode} onClick={() => setMode(mode)}>
            {mode === picked && <CheckIcon fontSize="inherit" className={classes.toggleCheck} />}
            {label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </div>
  );
}
