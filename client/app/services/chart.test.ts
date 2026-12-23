import ChartService from "./chart";
import { Transaction } from "../models/transaction";
import { Categories } from "../models/categories";

const categories = {
  home: { name: "Home", color: "#000000" },
  rent: { name: "Rent", color: "#ff0000" },
} as unknown as Categories;

const spent = (amount: number, tags: string[]) => ({ amount, tags, transactionType: "EXPENSE" }) as unknown as Transaction;

describe("The dashboard chart's colors", () => {
  it("gives a Category its own color and the rest of it a shade of that color", () => {
    const chart = new ChartService([spent(75, ["home", "rent"]), spent(25, ["home"])], categories);

    chart.createSeries();

    expect(chart.getSeries(0).map(({ label, color }) => [label, color])).toEqual([["Home", "#000000"]]);
    expect(chart.getSeries(1).map(({ label, color }) => [label, color])).toEqual([
      ["Rent", "rgb(191, 191, 191)"],
      ["Others", "rgb(2, 2, 2)"],
    ]);
  });
});
