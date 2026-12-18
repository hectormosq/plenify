/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import AccountSelect from "./AccountSelect";
import { AccountTarget, AccountView } from "@app/services/accounts";

jest.mock("@app/services/plenify", () => ({ Tables: {} }));
const accounts: AccountView[] = [
  { id: "main", name: "Main account", kind: "Current", currency: "EUR", sample: false, createdTs: 1 },
  { id: "savings", name: "Savings", kind: "Savings", currency: "EUR", sample: false, createdTs: 1 },
];

let chosen: AccountTarget;

function Harness({ initial, newAccountCurrency, offered = accounts }: { initial: AccountTarget; newAccountCurrency?: string; offered?: AccountView[] }) {
  const [value, setValue] = useState(initial);
  chosen = value;
  return <AccountSelect value={value} onChange={setValue} accounts={offered} newAccountCurrency={newAccountCurrency} />;
}

const accountSelect = () => screen.getByRole("combobox", { name: "Account" });
const options = () =>
  within(accountSelect())
    .getAllByRole("option")
    .map((option) => option.textContent);
const choose = (name: string) =>
  fireEvent.change(accountSelect(), {
    target: { value: within(accountSelect()).getByRole<HTMLOptionElement>("option", { name }).value },
  });

describe("AccountSelect", () => {
  it("offers the Accounts and a last New Account… when adding, and asks only for a name", () => {
    render(<Harness initial={{ action: "addTo", accountId: "main" }} newAccountCurrency="EUR" />);

    expect(options()).toEqual(["Main account", "Savings", "New Account…"]);
    choose("New Account…");
    expect(screen.getByLabelText("Account name")).toHaveFocus();
    fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Holidays" } });

    expect(screen.getByText("Current · EUR")).toBeInTheDocument();
    expect(chosen).toEqual({ action: "create", name: "Holidays", kind: "Current", currency: "EUR" });
  });

  it("offers no way to create an Account when editing", () => {
    render(<Harness initial={{ action: "addTo", accountId: "main" }} />);

    expect(accountSelect()).toHaveDisplayValue("Main account");
    expect(options()).toEqual(["Main account", "Savings"]);
    choose("Savings");
    expect(chosen).toEqual({ action: "addTo", accountId: "savings" });
  });

  it("opens on New Account… with the name field when there are no Accounts", () => {
    render(
      <Harness initial={{ action: "create", name: "", kind: "Current", currency: "EUR" }} newAccountCurrency="EUR" offered={[]} />
    );

    expect(accountSelect()).toHaveDisplayValue("New Account…");
    expect(screen.getByLabelText("Account name")).toBeInTheDocument();
  });
});
