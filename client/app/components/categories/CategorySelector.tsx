import {
  Autocomplete,
  AutocompleteCloseReason,
  Box,
  Button,
  ClickAwayListener,
  InputBase,
  Popper,
} from "@mui/material";
import CategoryTag from "./CategoryTag";
import TagIcon from "@mui/icons-material/Tag";
import CloseIcon from "@mui/icons-material/Close";
import DoneIcon from "@mui/icons-material/Done";
import { useState } from "react";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import { legibleCategoryColor } from "./legibleCategoryColor";
import classes from "./CategorySelector.module.scss";

interface PopperComponentProps {
  anchorEl?: unknown;
  disablePortal?: boolean;
  open: boolean;
}

export default function CategorySelector({
  value: selectedCategories,
  onChange: onSelectCategory,
  className
}: {
  value: string[];
  onChange: (category: string[]) => void;
  className?: string;
}) {
  const { categories } = usePlenifyState();
  const [pendingValue, setPendingValue] = useState<string[]>([]);
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);

  const maxCategories = 3;
  const open = Boolean(anchorEl);

  const handleDeleteCategory = (category: string) => {
    onSelectCategory(selectedCategories.filter((value) => value !== category));
  };
  const handleClose = () => {
    onSelectCategory(pendingValue);
    if (anchorEl) {
      anchorEl.focus();
    }
    setAnchorEl(null);
  };

  const handleClickAway = (event: MouseEvent | TouchEvent) => {
    const valueIsNotSetYet = event.type === "touchend";
    if (!valueIsNotSetYet) handleClose();
  };

  const selectedFirst = () => {
    const ids = Object.keys(categories);
    const positionOf = (id: string) => {
      const position = selectedCategories.indexOf(id);
      return position === -1 ? selectedCategories.length + ids.indexOf(id) : position;
    };
    return [...ids].sort((a, b) => positionOf(a) - positionOf(b));
  };

  const handleSelectTag = (event: React.MouseEvent<HTMLElement>) => {
    setPendingValue(selectedCategories);
    setAnchorEl(event.currentTarget);
  };

  return (
    <>
      <div className={`${className} ${classes.categorySelector}`}>
        <div className={classes.categorySelector__list}>
          {selectedCategories.map((value) => (
            <CategoryTag
              key={value}
              id={value}
              handleDeleteCategory={() => handleDeleteCategory(value)}
            />
          ))}
        </div>
        <Button
          disableRipple
          onClick={handleSelectTag}
          disabled={selectedCategories.length >= maxCategories}
        >
          <TagIcon />
        </Button>
      </div>
      <Popper
        id="tag-selector"
        className={classes.popper}
        open={open}
        anchorEl={anchorEl}
        placement="bottom-start"
      >
        <ClickAwayListener onClickAway={handleClickAway}>
          <Autocomplete
            open
            multiple
            onClose={(
              event: React.ChangeEvent<unknown>,
              reason: AutocompleteCloseReason
            ) => {
              if (reason === "escape") {
                handleClose();
              }
            }}
            value={pendingValue}
            onChange={(event, newValue, reason) => {
              if (
                event.type === "keydown" &&
                ((event as React.KeyboardEvent).key === "Backspace" ||
                  (event as React.KeyboardEvent).key === "Delete") &&
                reason === "removeOption"
              ) {
                return;
              }
              setPendingValue(newValue);
            }}
            disableCloseOnSelect
            renderTags={() => null}
            noOptionsText="No labels"
            renderOption={(props, option, { selected }) => {
              const { key, ...optionProps } = props;
              const swatch = legibleCategoryColor(categories[option].color);
              return (
                <li key={key} {...optionProps}>
                  <Box
                    component={DoneIcon}
                    sx={{ width: 17, height: 17, mr: "5px", ml: "-2px" }}
                    style={{
                      visibility: selected ? "visible" : "hidden",
                    }}
                  />
                  <span
                    className={`${classes.swatch} ${swatch.className}`}
                    style={swatch.style}
                  />
                  <Box
                    sx={{ flexGrow: 1 }}
                  >
                    <span>{categories[option].name}</span>
                  </Box>
                  <Box
                    component={CloseIcon}
                    sx={{ opacity: 0.6, width: 18, height: 18 }}
                    style={{
                      visibility: selected ? "visible" : "hidden",
                    }}
                  />
                </li>
              );
            }}
            options={selectedFirst()}
            getOptionLabel={(option) => categories[option].name}
            renderInput={(params) => (
              <InputBase
                className={classes.search}
                ref={params.InputProps.ref}
                inputProps={params.inputProps}
                autoFocus
                placeholder="Filter Categories"
              />
            )}
            classes={{
              paper: classes.paper,
              listbox: classes.listbox,
              option: classes.option,
            }}
            slots={{
              popper: PopperComponent,
            }}
          />
        </ClickAwayListener>
      </Popper>
    </>
  );
}

function PopperComponent(props: PopperComponentProps) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { disablePortal, anchorEl, open, ...other } = props;
  return <div {...other} />;
}
