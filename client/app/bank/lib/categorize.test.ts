import { createCategorizer, normalizeText } from "./categorize";

const categories = {
  c_super: { name: "Supermercado", color: "#0f0" },
  c_rest: { name: "Restaurantes", color: "#0f0" },
  c_fuel: { name: "Combustible", color: "#00f" },
  c_work: { name: "Trabajo", color: "#fff" },
  c_tech: { name: "Tecnologia", color: "#fff" },
};

describe("categorize", () => {
  const categorize = createCategorizer(categories);

  it("strips accents and case", () => {
    expect(normalizeText("Nómina  ÉMPRESA")).toBe("nomina empresa");
  });

  it("matches keywords as whole words", () => {
    expect(categorize("COMPRA MERCADONA 1234")).toBe("c_super");
    expect(categorize("Bar La Plaza")).toBe("c_rest");
    expect(categorize("BARCELONA TICKET")).toBe("");
    expect(categorize("REPSOL E.S. 22")).toBe("c_fuel");
    expect(categorize("Nómina noviembre")).toBe("c_work");
    expect(categorize("APPLE.COM/BILL")).toBe("c_tech");
  });

  it("ignores rules whose category does not exist", () => {
    expect(categorize("FARMACIA CENTRAL")).toBe("");
  });
});
