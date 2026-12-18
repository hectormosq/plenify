import "@testing-library/jest-dom";
import { render, renderHook, screen } from "@testing-library/react";
import { Formats } from "@app/services/formats";
import { useAmountFormat } from "@app/hooks/useDisplayFormat";
import Amount from "./Amount";

describe("An amount on screen", () => {
  it("shows the amount in the user's Display format", () => {
    render(<Amount value={-11.5} />);

    expect(screen.getByText(Formats.amount(-11.5))).toBeInTheDocument();
  });

  it("shows the amount with its Account's currency", () => {
    const { container } = render(<Amount value={1234.5} currency="EUR" />);

    expect(container.textContent).toBe(Formats.amount(1234.5, { currency: "EUR" }));
  });

  it("gives screens that need text the same Display format", () => {
    const { result } = renderHook(() => useAmountFormat());

    expect(result.current(-33.6)).toBe(Formats.amount(-33.6));
    expect(result.current(-33.6, { currency: "USD" })).toBe(Formats.amount(-33.6, { currency: "USD" }));
  });
});
