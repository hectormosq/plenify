import { TabsProps } from "@mui/material";
export interface TabsContainerProps extends TabsProps {
    tabs: string[];
    tabClassName?: string;
}

export interface TabPanelProps {
  children?: React.ReactNode;
  index: number;
  value: number;
}