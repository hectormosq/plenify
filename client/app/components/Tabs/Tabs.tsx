import { Tab, Tabs } from "@mui/material";
import { TabPanelProps, TabsContainerProps } from "./Tabs.model";

const tabProps = (index: number) => {
  return {
    id: `action-tab-${index}`,
    "aria-controls": `action-tabpanel-${index}`,
  };
};

const TabsContainer = function (props: TabsContainerProps) {
  const { tabs, ...rest } = props;
  return (
    <Tabs {...rest}>
      {tabs.map((tabLabel, index) => (
        <Tab key={index} label={tabLabel} {...tabProps(index)} />
      ))}
    </Tabs>
  );
};

const TabPanel = function (props: TabPanelProps) {
  const { children, value, index } = props;

  return <>{value === index && <div>{children}</div>}</>;
}

export { TabsContainer, TabPanel };
