import "@testing-library/jest-dom";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { TransactionType } from "@app/models/transaction";
import TransactionTypeSelector from "./TransactionTypeSelector";

function SelectorWithState() {
  const [value, setValue] = useState(TransactionType.INCOME);
  return <TransactionTypeSelector value={value} onChange={setValue} />;
}

it("keeps the focus on the option picked with the keyboard", () => {
  render(<SelectorWithState />);
  const expense = screen.getByRole("button", { name: "expense" });

  expense.focus();
  fireEvent.click(expense);

  expect(screen.getByRole("button", { name: "expense" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "expense" })).toHaveFocus();
});
