import { useState } from "react";
import { Button, FormControlLabel, IconButton, Switch } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import { v4 } from "uuid";
import Amount from "@app/components/amount/Amount";
import CategorySelector from "@app/components/categories/CategorySelector";
import InputNumber from "@app/components/inputs/InputNumber";
import { isCompleteSplit, leftToAssign, SplitPart } from "@app/models/transaction";
import classes from "./SplitEditor.module.scss";

const emptyPart = (): SplitPart => ({ id: v4(), amount: 0, categories: [], excluded: false });

export const newSplit = () => [emptyPart(), emptyPart()];

interface PartProps {
  part: SplitPart;
  number: number;
  currency: string;
  onChange: (part: SplitPart) => void;
  onRemove?: () => void;
}

function Part({ part, number, currency, onChange, onRemove }: PartProps) {
  const [blank, setBlank] = useState(part.amount === 0);
  return (
    <div className={classes.part} role="group" aria-label={`Part ${number}`}>
      <div className={classes.amount}>
        <InputNumber
          label={`Part ${number}`}
          prefix={currency}
          value={blank ? null : part.amount}
          onChange={({ value, floatValue }) => {
            setBlank(value === "");
            onChange({ ...part, amount: floatValue ?? 0 });
          }}
        />
      </div>
      <div className={classes.categories}>
        <CategorySelector value={part.categories} onChange={(categories) => onChange({ ...part, categories })} />
      </div>
      <FormControlLabel
        className={classes.excluded}
        control={<Switch checked={part.excluded} onChange={(_, excluded) => onChange({ ...part, excluded })} />}
        label="Excluded"
      />
      <IconButton
        className={classes.remove}
        aria-label={`Remove part ${number}`}
        disabled={!onRemove}
        onClick={onRemove}
      >
        <CloseIcon fontSize="small" />
      </IconButton>
    </div>
  );
}

interface SplitEditorProps {
  total: number;
  currency: string;
  parts: SplitPart[];
  onChange: (parts: SplitPart[]) => void;
  onUndo?: () => void;
}

export default function SplitEditor({ total, currency, parts, onChange, onUndo }: SplitEditorProps) {
  const left = leftToAssign(parts, total);
  return (
    <div className={classes.editor}>
      {parts.map((part, index) => (
        <Part
          key={part.id}
          part={part}
          number={index + 1}
          currency={currency}
          onChange={(changed) => onChange(parts.map((each) => (each.id === changed.id ? changed : each)))}
          onRemove={parts.length > 2 ? () => onChange(parts.filter((each) => each.id !== part.id)) : undefined}
        />
      ))}
      <div role="status" className={isCompleteSplit(parts, total) ? classes.complete : classes.incomplete}>
        Left to assign: <Amount value={left} currency={currency} />
        {left === 0 && !isCompleteSplit(parts, total) && ". Each part needs an amount above zero."}
      </div>
      <div className={classes.actions}>
        <Button size="small" onClick={() => onChange([...parts, emptyPart()])}>
          Add part
        </Button>
        {onUndo && (
          <Button size="small" color="secondary" onClick={onUndo}>
            Undo split
          </Button>
        )}
      </div>
    </div>
  );
}
