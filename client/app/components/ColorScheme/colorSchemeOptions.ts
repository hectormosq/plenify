import SettingsBrightnessIcon from "@mui/icons-material/SettingsBrightness";
import LightModeIcon from "@mui/icons-material/LightMode";
import DarkModeIcon from "@mui/icons-material/DarkMode";

export const colorSchemeOptions = [
  { mode: "system", label: "System", Icon: SettingsBrightnessIcon },
  { mode: "light", label: "Light", Icon: LightModeIcon },
  { mode: "dark", label: "Dark", Icon: DarkModeIcon },
] as const;
