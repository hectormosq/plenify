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

const openOptions = () => {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "Account" }));
  return within(screen.getByRole("listbox"))
    .getAllByRole("option")
    .map((option) => option.textContent);
};

describe("AccountSelect", () => {
  it("offers the Accounts and a last New Account… when adding, and asks only for a name", () => {
    render(<Harness initial={{ action: "addTo", accountId: "main" }} newAccountCurrency="EUR" />);

    expect(openOptions()).toEqual(["Main account", "Savings", "New Account…"]);
    fireEvent.click(screen.getByRole("option", { name: "New Account…" }));
    fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Holidays" } });

    expect(screen.getByText("Current · EUR")).toBeInTheDocument();
    expect(chosen).toEqual({ action: "create", name: "Holidays", kind: "Current", currency: "EUR" });
  });

  it("offers no way to create an Account when editing", () => {
    render(<Harness initial={{ action: "addTo", accountId: "main" }} />);

    expect(screen.getByRole("combobox", { name: "Account" })).toHaveTextContent("Main account");
    expect(openOptions()).toEqual(["Main account", "Savings"]);
    fireEvent.click(screen.getByRole("option", { name: "Savings" }));
    expect(chosen).toEqual({ action: "addTo", accountId: "savings" });
  });

  it("opens on New Account… with the name field when there are no Accounts", () => {
    render(
      <Harness initial={{ action: "create", name: "", kind: "Current", currency: "EUR" }} newAccountCurrency="EUR" offered={[]} />
    );

    expect(screen.getByRole("combobox", { name: "Account" })).toHaveTextContent("New Account…");
    expect(screen.getByLabelText("Account name")).toBeInTheDocument();
  });
});
