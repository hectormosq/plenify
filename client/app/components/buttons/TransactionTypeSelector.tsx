import { TransactionType } from "@app/models/transaction";
import { ToggleButton, ToggleButtonGroup } from "@mui/material";

export default function TransactionTypeSelector(props: {
  value: TransactionType;
  onChange: (type: TransactionType) => void;
  disabled?: boolean;
}) {
  const handleValueChange = (newType: TransactionType | undefined) => {
    if (newType) {
      props.onChange(newType);
    }
  };
  return (
    <ToggleButtonGroup
      id="transactionType"
      value={props.value}
      exclusive
      fullWidth
      disabled={props.disabled}
      onChange={(_, newType) => handleValueChange(newType)}
    >
      <ToggleButton color="income" value={TransactionType.INCOME} aria-label="income">
        Income
      </ToggleButton>
      <ToggleButton color="expense" value={TransactionType.EXPENSE} aria-label="expense">
        Expense
      </ToggleButton>
    </ToggleButtonGroup>
  );
}
