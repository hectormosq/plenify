import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { DataOperation } from "@app/machines";
import DataOperationFailure from "./DataOperationFailure";

const mockState = { failedOperation: undefined as DataOperation | undefined, dismissFailure: jest.fn() };
jest.mock("@app/hooks/usePlenifyState", () => ({ usePlenifyState: () => mockState }));

const renderPage = () => render(<DataOperationFailure>Page content</DataOperationFailure>);

describe("the failure of a data operation", () => {
  beforeEach(() => {
    mockState.failedOperation = undefined;
    mockState.dismissFailure.mockClear();
  });

  it("shows nothing but the page when nothing failed", () => {
    renderPage();

    expect(screen.getByText("Page content")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("replaces the page when the data couldn't be loaded", () => {
    mockState.failedOperation = "setup";
    renderPage();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't load your data. Check your connection and reload the page."
    );
    expect(screen.queryByText("Page content")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dismiss" })).not.toBeInTheDocument();
  });

  it.each([
    ["setActiveDates", "Couldn't show that month. Reload the page and try again."],
    ["getTransactions", "Couldn't load your Transactions. Reload the page."],
    ["getCategories", "Couldn't load your Categories. Reload the page."],
    ["deleteTransaction", "The Transaction wasn't deleted. Open it and try again."],
    ["reset", "Your data wasn't fully deleted. Reload the page to see what's left, then try again."],
    ["resetCategories", "Your Categories weren't reset. Check your connection and try again."],
  ] as [DataOperation, string][])("names a failed %s above the page until dismissed", (operation, message) => {
    mockState.failedOperation = operation;
    renderPage();

    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(screen.getByText("Page content")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(mockState.dismissFailure).toHaveBeenCalled();
  });

  it.each(["getTransaction", "addTransaction", "updateTransaction"] as DataOperation[])(
    "leaves a failed %s to the Transaction page",
    (operation) => {
      mockState.failedOperation = operation;
      renderPage();

      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    }
  );
});
