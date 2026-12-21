import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { Formats } from "@/app/services/formats";
import NumberFormatPrompt from "./NumberFormatPrompt";

describe("The Number format choices for an ambiguous amount", () => {
  it("shows each reading with every decimal that tells them apart", () => {
    render(<NumberFormatPrompt detection={{ kind: "ambiguous", sample: "1.234" }} value="" onChange={jest.fn()} />);

    expect(screen.getByRole("button", { name: Formats.amount(1234) })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: Formats.amount(1.234, { allDecimals: true }) })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: Formats.amount(1.23) })).not.toBeInTheDocument();
  });
});
