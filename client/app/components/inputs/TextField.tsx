import { TextField as MuiTextField, TextFieldProps as MuiTextFieldProps, styled } from "@mui/material";

const StyledTextField = styled(MuiTextField)<MuiTextFieldProps>(() => ({
  "& .MuiInputLabel-root": {
    color: "var(--inputLabel)",
  },
  "& .MuiInputLabel-root.Mui-focused": {
    color: "var(--maincolor)",
  },
  "& .MuiInputBase-input": {
    color: "var(--foreground)",
  },
  "& .MuiOutlinedInput-notchedOutline": {
    borderColor: "var(--pl-palette-field-border)",
  },
  "& .MuiOutlinedInput-root:hover .MuiOutlinedInput-notchedOutline": {
    borderColor: "var(--foreground)",
  },
}));

export default function TextField(props: MuiTextFieldProps) {
  return <StyledTextField {...props} />;
}
