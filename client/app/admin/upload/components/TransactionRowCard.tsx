import dayjs from "dayjs";
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Grid,
  TextField,
  Typography,
} from "@mui/material";
import CategorySelector from "@/app/components/categories/CategorySelector";
import CategoryTag from "@/app/components/categories/CategoryTag";
import { plenifyService } from "@/app/services";
import { accountName } from "@/app/services/accounts";
import { canBeSplit, MarkChoice, NO_MARK, signedAmount, SplitPart, Transaction, TransactionType } from "@/app/models/transaction";
import SplitEditor, { newSplit } from "@/app/components/transactions/SplitEditor";
import {
  HELD_BY_A_REIMBURSEMENT,
  MARK_FIELD_NAME,
  MARKED_HAS_NO_SPLIT,
  SPLIT_HAS_NO_MARK,
} from "@/app/components/transactions/markText";
import TransactionMarkSelector from "@/app/components/buttons/TransactionMarkSelector";
import { DEFAULT_CURRENCY } from "@/app/models/currencies";
import Amount from "@/app/components/amount/Amount";
import { RowState } from "../model/uploadDraft";
import classes from "./TransactionFormMapper.module.scss";

type TransactionRowCardProps = {
  transaction: Transaction;
  actions?: boolean;
  rowForm?: RowState;
  onTagsChange?: (tags: string[]) => void;
  onNotesChange?: (notes: string) => void;
  mark?: MarkChoice;
  onMarkChange?: (mark: MarkChoice) => void;
  split?: SplitPart[];
  onSplitChange?: (split: SplitPart[]) => void;
  lockedParts?: ReadonlySet<string>;
  // The row's recorded decision is "skipped"; saving it again reverses that.
  skipped?: boolean;
};

export default function TransactionRowCard({
  transaction,
  actions = false,
  rowForm,
  onTagsChange,
  onNotesChange,
  mark = NO_MARK,
  onMarkChange,
  split = [],
  onSplitChange,
  skipped,
  lockedParts,
}: TransactionRowCardProps) {
  const isSplit = split.length > 0;
  const heldWhole = !!lockedParts?.has("");
  return (
    <Card
      variant="outlined"
      className={classes.transactionCard}
    >
      <CardContent>
        <div className={classes.cardHeader}>
          <Box className={classes.cardAccount}>
            <Typography variant="body2" className={classes.mutedText}>
              {transaction?.accountId ? accountName(plenifyService, transaction.accountId) : ""}
            </Typography>
          </Box>

          {skipped && (
            <Chip size="small" label="Skipped" variant="outlined" />
          )}
        </div>

        {/* Body: Description/Notes | Categories | Date | Amount */}
        <Grid container spacing={1} className={classes.rowColumns}>
          {/* Col 1: Description & Notes */}
          <Grid size={{ xs: 8, md: 4 }}>
            <Box className={classes.rowDescription}>
              <Typography className={classes.sectionTitle} variant="body1">
                {transaction.description}
              </Typography>
            </Box>
            {actions && (
              <TextField
                fullWidth
                placeholder="Add notes..."
                variant="outlined"
                size="small"
                value={rowForm?.notes ?? ""}
                onChange={(e) => onNotesChange?.(e.target.value)}
              />
            )}
          </Grid>

          {/* Col 2: Categories */}
          <Grid size={{ xs: 8, md: 4 }}>
            <Typography variant="caption" className={classes.columnTitle}>
              Categories
            </Typography>
            {actions ? (
              isSplit ? (
                <Typography variant="body2" className={classes.mutedText}>
                  Chosen on each part
                </Typography>
              ) : (
                <CategorySelector
                  value={rowForm?.tags ?? []}
                  onChange={(tags) => onTagsChange?.(tags)}
                />
              )
            ) : (
              <Box className={classes.rowCategories}>
                {transaction.tags && transaction.tags.length > 0 ? (
                  transaction.tags.map((tag) => <CategoryTag key={tag} id={tag} />)
                ) : (
                  <Typography variant="body2" className={classes.mutedText}>-</Typography>
                )}
              </Box>
            )}
          </Grid>

          {/* Col 3: Date */}
          <Grid size={{ xs: 6, md: 2 }}>
            <Typography variant="caption" className={classes.columnTitle}>
              Date
            </Typography>
            {transaction.date && dayjs(transaction.date).isValid() ? (
              <Chip
                size="small"
                variant="outlined"
                label={dayjs(transaction.date).format("DD/MM/YYYY")}
              />
            ) : (
              <Chip
                size="small"
                variant="outlined"
                color="error"
                label="Invalid date"
                title="No Date column was selected in Step 1, or this row's date doesn't match the chosen Date format"
              />
            )}
          </Grid>

          {/* Col 4: Amount */}
          <Grid size={{ xs: 6, md: 2 }} className={classes.amountColumn}>
            <Chip
              label={transaction?.transactionType}
              color={
                transaction?.transactionType === TransactionType.INCOME
                  ? "success"
                  : "error"
              }
              size="small"
              variant="outlined"
              className={classes.transactionType}
            />
            {transaction?.amount != null && !Number.isNaN(transaction.amount) ? (
              <Typography
                variant="h5"
                component="div"
                className={transaction.transactionType === TransactionType.EXPENSE ? classes['amount--expense'] : classes['amount--income']}
              >
                <Amount
                  value={signedAmount(transaction.amount, transaction.transactionType)}
                  currency={transaction.currency ?? DEFAULT_CURRENCY}
                />
              </Typography>
            ) : (
              <Typography
                variant="h5"
                component="div"
                className={classes.parseError}
                title="No Amount column was selected in Step 1, or this row's amount value couldn't be read"
              >
                Invalid amount
              </Typography>
            )}
          </Grid>
        </Grid>

        {actions && (
          <>
            <div className={classes.rowSplit}>
              {isSplit ? (
                <>
                  <Typography variant="caption" className={classes.columnTitle}>
                    Split
                  </Typography>
                  <SplitEditor
                    total={transaction.amount}
                    currency={transaction.currency ?? DEFAULT_CURRENCY}
                    parts={split}
                    onChange={(parts) => onSplitChange?.(parts)}
                    onUndo={() => onSplitChange?.([])}
                    lockedParts={lockedParts}
                  />
                </>
              ) : (
                <Button
                  size="small"
                  variant="outlined"
                  disabled={heldWhole || !canBeSplit({ amount: transaction.amount, mark })}
                  onClick={() => onSplitChange?.(newSplit())}
                >
                  Split
                </Button>
              )}
              {!!mark && !isSplit && !heldWhole && (
                <Typography variant="body2" className={classes.mutedText}>
                  {MARKED_HAS_NO_SPLIT}
                </Typography>
              )}
            </div>
            <div className={classes.rowMark}>
              <Typography variant="caption" className={classes.columnTitle}>
                {MARK_FIELD_NAME}
              </Typography>
              <TransactionMarkSelector
                size="small"
                value={mark}
                disabled={isSplit || heldWhole}
                onChange={(choice) => onMarkChange?.(choice)}
              />
              {!!lockedParts?.size && (
                <Typography variant="body2" className={classes.mutedText}>
                  {HELD_BY_A_REIMBURSEMENT}
                </Typography>
              )}
              {isSplit && (
                <Typography variant="body2" className={classes.mutedText}>
                  {SPLIT_HAS_NO_MARK}
                </Typography>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
