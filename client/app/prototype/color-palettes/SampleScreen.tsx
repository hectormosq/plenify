"use client";

import { useState } from "react";
import {
  Alert,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  FormControlLabel,
  MenuItem,
  Step,
  StepLabel,
  Stepper,
  Switch,
  Tab,
  Tabs,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import dayjs from "dayjs";
import { legibleColor } from "./legibleColor";
import { CATEGORIES, TRANSACTIONS } from "./sampleData";
import classes from "./prototype.module.scss";

export type CategoryStyle = "text" | "legible" | "dot";

function CategoryChip({
  category,
  categoryStyle,
  card,
}: {
  category: keyof typeof CATEGORIES;
  categoryStyle: CategoryStyle;
  card: string;
}) {
  const color = categoryStyle === "legible" ? legibleColor(CATEGORIES[category], card) : CATEGORIES[category];
  if (categoryStyle !== "dot")
    return <Chip size="small" variant="outlined" label={category} style={{ color, borderColor: color }} />;
  return (
    <Chip
      size="small"
      variant="outlined"
      label={category}
      icon={<span className={classes.dot} style={{ backgroundColor: color }} />}
    />
  );
}

export default function SampleScreen({ categoryStyle, card }: { categoryStyle: CategoryStyle; card: string }) {
  const [tab, setTab] = useState(0);
  const [type, setType] = useState("expense");
  const [account, setAccount] = useState("everyday");
  const listed = TRANSACTIONS.filter(({ amount }) => tab === 0 || (tab === 1 ? amount < 0 : amount > 0));

  return (
    <div className={classes.screen}>
      <div className={classes.totals}>
        <Card>
          <CardContent>
            <p className={classes.label}>Income</p>
            <p className={`${classes.total} ${classes.income}`}>+2,450.00 €</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className={classes.label}>Expenses</p>
            <p className={`${classes.total} ${classes.expense}`}>−1,312.45 €</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className={classes.label}>Balance</p>
            <p className={classes.total}>1,137.55 €</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent>
          <h2>Transactions</h2>
          <Tabs value={tab} onChange={(_, next) => setTab(next)}>
            <Tab label="All" />
            <Tab label="Expenses" />
            <Tab label="Income" />
          </Tabs>
          <table className={classes.transactions}>
            <tbody>
              {listed.map(({ date, description, category, amount }) => (
                <tr key={description}>
                  <td className={classes.muted}>{date}</td>
                  <td>{description}</td>
                  <td><CategoryChip category={category} categoryStyle={categoryStyle} card={card} /></td>
                  <td className={amount > 0 ? classes.income : classes.expense}>
                    {amount > 0 ? "+" : "−"}{Math.abs(amount).toFixed(2)} €
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <h2>Add a Transaction</h2>
          <div className={classes.form}>
            <ToggleButtonGroup exclusive fullWidth value={type} onChange={(_, next) => next && setType(next)}>
              <ToggleButton value="income" color="income">Income</ToggleButton>
              <ToggleButton value="expense" color="expense">Expense</ToggleButton>
            </ToggleButtonGroup>
            <TextField select label="Account" value={account} onChange={(event) => setAccount(event.target.value)}>
              <MenuItem value="everyday">Everyday</MenuItem>
              <MenuItem value="savings">Savings</MenuItem>
              <MenuItem value="cash">Cash</MenuItem>
            </TextField>
            <DatePicker label="Date" defaultValue={dayjs("2026-12-12")} />
            <TextField label="Amount" defaultValue="42.10" />
            <TextField label="Description" placeholder="What was it for?" slotProps={{ inputLabel: { shrink: true } }} />
            <TextField label="Amount" defaultValue="abc" error helperText="Enter a valid amount" />
          </div>
          <div className={classes.actions}>
            <FormControlLabel control={<Checkbox defaultChecked />} label="Excluded" />
            <FormControlLabel control={<Switch defaultChecked />} label="Keep adding" />
            <Button variant="contained">Save</Button>
            <Button variant="outlined">Cancel</Button>
            <Button variant="contained" disabled>Disabled</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <h2>Upload a file</h2>
          <Stepper activeStep={1} className={classes.stepper}>
            {["Choose a file", "Set-Up Parser", "Review"].map((label) => (
              <Step key={label}><StepLabel>{label}</StepLabel></Step>
            ))}
          </Stepper>
          <div className={classes.notices}>
            <Alert variant="outlined" severity="info">Select the starting row of the file.</Alert>
            <Alert variant="outlined" severity="warning">Two rows have no valid date.</Alert>
            <Alert variant="outlined" severity="error">The file could not be read.</Alert>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
