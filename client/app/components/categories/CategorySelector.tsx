import {
  Autocomplete,
  autocompleteClasses,
  AutocompleteCloseReason,
  Box,
  Button,
  ClickAwayListener,
  InputBase,
  Popper,
  styled,
} from "@mui/material";
import CategoryTag from "./CategoryTag";
import TagIcon from "@mui/icons-material/Tag";
import CloseIcon from "@mui/icons-material/Close";
import DoneIcon from "@mui/icons-material/Done";
import { useState } from "react";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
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
      <StyledPopper
        id="tag-selector"
        open={open}
        anchorEl={anchorEl}
        placement="bottom-start"
      >
        <ClickAwayListener
          onClickAway={(event) => {
            // At touchend event, value hasn't been set, so we need to wat for the next event to cloe the popper
            if (event.type !== "touchend") {
              handleClose();
            }
          }}
        >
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
              return (
                <li key={key} {...optionProps}>
                  <Box
                    component={DoneIcon}
                    sx={{ width: 17, height: 17, mr: "5px", ml: "-2px" }}
                    style={{
                      visibility: selected ? "visible" : "hidden",
                      color: "inherit",
                    }}
                  />
                  <Box
                    component="span"
                    sx={{
                      width: 14,
                      height: 14,
                      flexShrink: 0,
                      borderRadius: "3px",
                      mr: 1,
                      mt: "2px",
                    }}
                    style={{ backgroundColor: categories[option].color }}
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
                      color: "inherit",
                    }}
                  />
                </li>
              );
            }}
            options={[...Object.keys(categories)].sort((a, b) => {
              // Display the selected labels first.
              let ai = selectedCategories.indexOf(a);
              ai =
                ai === -1
                  ? selectedCategories.length +
                  Object.keys(categories).indexOf(a)
                  : ai;
              let bi = selectedCategories.indexOf(b);
              bi =
                bi === -1
                  ? selectedCategories.length +
                  Object.keys(categories).indexOf(b)
                  : bi;
              return ai - bi;
            })}
            getOptionLabel={(option) => categories[option].name}
            renderInput={(params) => (
              <StyledInput
                ref={params.InputProps.ref}
                inputProps={params.inputProps}
                autoFocus
                placeholder="Filter Categories"
              />
            )}
            slots={{
              popper: PopperComponent,
            }}
          />
        </ClickAwayListener>
      </StyledPopper>
    </>
  );
}

const StyledPopper = styled(Popper)(({ theme }) => ({
  border: "1px solid var(--border)",
  backgroundColor: "var(--componentBackground)",
  boxShadow: theme.shadows[8],
  color: "var(--foreground)",
  borderRadius: 6,
  width: 300,
  zIndex: theme.zIndex.modal,
  fontSize: 13,
}));

const StyledInput = styled(InputBase)(({ theme }) => ({
  padding: 10,
  width: "100%",
  borderBottom: "1px solid var(--border)",
  "& input": {
    borderRadius: 4,
    padding: 8,
    transition: theme.transitions.create(["border-color", "box-shadow"]),
    color: "var(--foreground)",
    backgroundColor: "var(--inputBackground)",
    border: "1px solid var(--pl-palette-field-border)",
    "&:focus": {
      boxShadow: "0px 0px 0px 3px color-mix(in srgb, var(--maincolor) 30%, transparent)",
      borderColor: "var(--maincolor)",
    },
  },
}));

const StyledAutocompletePopper = styled("div")(() => ({
  [`& .${autocompleteClasses.paper}`]: {
    boxShadow: "none",
    margin: 0,
    color: "inherit",
    fontSize: 13,
  },
  [`& .${autocompleteClasses.listbox}`]: {
    padding: 0,
    backgroundColor: "var(--componentBackground)",
    [`& .${autocompleteClasses.option}`]: {
      minHeight: "auto",
      alignItems: "flex-start",
      padding: "1rem",
      borderBottom: "1px solid var(--border)",
      '&[aria-selected="true"]': {
        backgroundColor: "var(--pl-palette-action-selected)",
      },
      [`&.${autocompleteClasses.focused}, &.${autocompleteClasses.focused}[aria-selected="true"]`]:
      {
        backgroundColor: "var(--pl-palette-action-focus)",
      },
    },
  },
  [`&.${autocompleteClasses.popperDisablePortal}`]: {
    position: "relative",
  },
}));

function PopperComponent(props: PopperComponentProps) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { disablePortal, anchorEl, open, ...other } = props;
  return <StyledAutocompletePopper {...other} />;
}
