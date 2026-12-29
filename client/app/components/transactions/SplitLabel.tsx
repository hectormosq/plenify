import Amount from "@app/components/amount/Amount";
import { countedSumOf, SplitPart } from "@app/models/transaction";
import classes from "./MarkLabel.module.scss";

export default function SplitLabel({ split, currency }: { split?: SplitPart[]; currency?: string }) {
  return split ? (
    <span className={classes.label}>
      Split · <Amount value={countedSumOf(split)} currency={currency} /> counts
    </span>
  ) : null;
}
