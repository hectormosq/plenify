import Amount from "@app/components/amount/Amount";
import { countedSumOf, SplitPart } from "@app/models/transaction";
import classes from "./MarkLabel.module.scss";

interface SplitLabelProps {
  split?: SplitPart[];
  currency?: string;
  withCounted?: boolean;
}

export default function SplitLabel({ split, currency, withCounted = true }: SplitLabelProps) {
  if (!split?.length) return null;
  return (
    <span className={classes.label}>
      Split
      {withCounted && (
        <>
          {" "}
          · <Amount value={countedSumOf(split)} currency={currency} /> counts
        </>
      )}
    </span>
  );
}
