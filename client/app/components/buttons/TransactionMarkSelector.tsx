import { ToggleButton, ToggleButtonGroup } from "@mui/material";
import { MarkChoice, NO_MARK, TransactionMark } from "@app/models/transaction";
import { MARK_FIELD_NAME, MARK_TEXT } from "@app/components/transactions/markText";

const CHOICES: MarkChoice[] = [NO_MARK, TransactionMark.EXCLUDED, TransactionMark.TRANSFER];

export default function TransactionMarkSelector(props: {
  value: MarkChoice;
  onChange: (mark: MarkChoice) => void;
  size?: "small";
  disabled?: boolean;
}) {
  const handleValueChange = (mark: MarkChoice | null) => {
    if (mark !== null) props.onChange(mark);
  };
  return (
    <ToggleButtonGroup
      aria-label={MARK_FIELD_NAME}
      value={props.value}
      exclusive
      fullWidth
      size={props.size}
      disabled={props.disabled}
      onChange={(_, mark) => handleValueChange(mark)}
    >
      {CHOICES.map((choice) => (
        <ToggleButton key={choice} value={choice}>
          {MARK_TEXT[choice]}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
