import { fireEvent, render, screen } from "@testing-library/react";
import UploadFileConfigForm from "./UploadFileConfigForm";

const rows = [
  ["Date", "Description", "Amount"],
  ["29/09/2026", "Shop A", "-10,00"],
  ["27/09/2026", "Shop B", "-20,00"],
  ["Total", "", "-30,00"],
];

function renderForm(fileRows = rows) {
  const view = render(<UploadFileConfigForm rows={fileRows} maxLength={3} onFormChange={jest.fn()} />);
  const select = (name: string) => view.container.querySelector(`select[name="${name}"]`) as HTMLSelectElement;
  return { select };
}

function mapDateColumnFromFirstDataRow(select: (name: string) => HTMLSelectElement, firstDate = "29/09/2026") {
  fireEvent.click(screen.getByText(firstDate));
  fireEvent.change(select("column-0"), { target: { value: "date" } });
}

describe("UploadFileConfigForm date preview", () => {
  it("preselects the only Date format that reads the file's dates and shows each row's date", () => {
    const { select } = renderForm();
    mapDateColumnFromFirstDataRow(select);

    expect(select("dateFormat").value).toBe("DDMMYYYY");
    screen.getByText(/2 of 3 rows read as DDMMYYYY/);
    expect(screen.getAllByText(/^✓ .*2026$/)).toHaveLength(2);
    expect(screen.getAllByText("✕ not DDMMYYYY")).toHaveLength(1);
  });

  it("preselects MMDDYYYY for a file written month first", () => {
    const { select } = renderForm([["Date", "Description", "Amount"], ["09/29/2026", "Shop A", "-10.00"]]);
    mapDateColumnFromFirstDataRow(select, "09/29/2026");

    expect(select("dateFormat").value).toBe("MMDDYYYY");
  });

  it("offers only the three Date formats, never an empty one", () => {
    const { select } = renderForm();
    mapDateColumnFromFirstDataRow(select);

    expect([...select("dateFormat").options].map((option) => option.value)).toEqual([
      "DDMMYYYY",
      "MMDDYYYY",
      "YYYYMMDD",
    ]);
  });

  it("shows which rows a chosen Date format can't read", () => {
    const { select } = renderForm();
    mapDateColumnFromFirstDataRow(select);

    fireEvent.change(select("dateFormat"), { target: { value: "YYYYMMDD" } });

    screen.getByText(/0 of 3 rows read as YYYYMMDD/);
    expect(screen.getAllByText("✕ not YYYYMMDD")).toHaveLength(3);
  });
});
