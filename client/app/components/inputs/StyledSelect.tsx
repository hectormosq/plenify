import { Select, SelectChangeEvent } from "@mui/material";

export default function StyledSelect({
  name,
  value,
  onChange,
  options = [],
  displayNone = true,
  emptyLabel = "None",
  className = "",
}: {
  name: string;
  value?: unknown;
  onChange: (value: SelectChangeEvent<unknown>) => void;
  options: { key: string; label: string }[];
  displayNone?: boolean;
  emptyLabel?: string;
  className?: string;
}) {
  return (
    <Select
      className={className}
      value={value}
      native
      fullWidth
      onChange={onChange}
      name={name}
    >
      {displayNone && <option value="">{emptyLabel}</option>}
      {options.map((option) => (
        <option key={`${option.key}`} value={option.key}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}
