import { detectNumberFormat, parseAmount } from "./numberFormat";

describe("parseAmount", () => {
  it.each([
    ["-12,50", -12.5],
    ["-7,25", -7.25],
    ["1.234,56", 1234.56],
    ["-1.234.567,8", -1234567.8],
    ["-30", -30],
    ["12,50-", -12.5],
    ["+5,5", 5.5],
    [" -12,50 € ", -12.5],
  ])("reads %p with a decimal comma as %p", (cell, expected) => {
    expect(parseAmount(cell, "decimalComma")).toBe(expected);
  });

  it.each([
    ["-12.50", -12.5],
    ["1,234.56", 1234.56],
    ["-1,234,567.8", -1234567.8],
    ["-30", -30],
  ])("reads %p with a decimal point as %p", (cell, expected) => {
    expect(parseAmount(cell, "decimalPoint")).toBe(expected);
  });

  it.each(["", "abc", "12,5,0", "1.23,4", "12,50.5", "-", "1.2.3"])(
    "can't read %p with a decimal comma",
    (cell) => {
      expect(parseAmount(cell, "decimalComma")).toBeNull();
    }
  );

  it("can't read a decimal-point amount with a decimal comma", () => {
    expect(parseAmount("-7.25", "decimalComma")).toBeNull();
  });

  it("can't read a missing cell", () => {
    expect(parseAmount(undefined, "decimalComma")).toBeNull();
  });

  it("uses a numeric cell as it is whatever the format", () => {
    expect(parseAmount(-11.5, "decimalComma")).toBe(-11.5);
    expect(parseAmount(-11.5, "decimalPoint")).toBe(-11.5);
  });

  it("reads 1.200 as twelve hundred or as one point two depending on the format", () => {
    expect(parseAmount("-1.200", "decimalComma")).toBe(-1200);
    expect(parseAmount("-1.200", "decimalPoint")).toBe(-1.2);
  });
});

describe("detectNumberFormat", () => {
  it("detects a decimal comma and names the value that proves it", () => {
    expect(detectNumberFormat(["Amount", "-12,50", "-7,25", "1.234,56"])).toEqual({
      kind: "detected",
      format: "decimalComma",
      evidence: "-12,50",
    });
  });

  it("detects a decimal point", () => {
    expect(detectNumberFormat(["-30", "-12.50", "1,234.56"])).toEqual({
      kind: "detected",
      format: "decimalPoint",
      evidence: "-12.50",
    });
  });

  it("lets a proving value settle values that are ambiguous on their own", () => {
    expect(detectNumberFormat(["-1.200", "-12,50"])).toMatchObject({ kind: "detected", format: "decimalComma" });
  });

  it("is ambiguous when every value reads two ways", () => {
    expect(detectNumberFormat(["-1.200", "-30", "2.500"])).toEqual({ kind: "ambiguous", sample: "-1.200" });
  });

  it("reports both formats when the file mixes them", () => {
    expect(detectNumberFormat(["-12,50", "-7.25"])).toEqual({
      kind: "mixed",
      decimalCommaExample: "-12,50",
      decimalPointExample: "-7.25",
    });
  });

  it("ignores values that can't be read in either format", () => {
    expect(detectNumberFormat(["-12,50", "12,5,0", "abc", ""])).toMatchObject({
      kind: "detected",
      format: "decimalComma",
    });
  });

  it("has nothing to detect when amounts are numbers or have no separators", () => {
    expect(detectNumberFormat([-11.5, 1234.56])).toEqual({ kind: "nothingToDetect" });
    expect(detectNumberFormat(["-30", "15", undefined])).toEqual({ kind: "nothingToDetect" });
  });
});
