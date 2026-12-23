import { useId } from "react";
import { Divider, ListItemIcon, ListItemText, ListSubheader, MenuItem } from "@mui/material";
import { useColorScheme } from "@mui/material/styles";
import CheckIcon from "@mui/icons-material/Check";
import { colorSchemeOptions } from "./colorSchemeOptions";
import classes from "./ColorScheme.module.scss";

export default function ColorSchemeMenuItems() {
  const { mode: picked, setMode } = useColorScheme();
  const titleId = useId();

  return (
    <>
      <Divider component="li" />
      <ListSubheader id={titleId} role="presentation" disableSticky className={classes.menuTitle}>
        Color scheme
      </ListSubheader>
      {colorSchemeOptions.map(({ mode, label, Icon }) => (
        <MenuItem
          key={mode}
          role="menuitemradio"
          aria-checked={mode === picked}
          aria-describedby={titleId}
          onClick={() => setMode(mode)}
        >
          <ListItemIcon>
            <Icon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{label}</ListItemText>
          {mode === picked && <CheckIcon fontSize="small" color="primary" className={classes.check} />}
        </MenuItem>
      ))}
    </>
  );
}
