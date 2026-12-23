/**
 * @jest-environment jsdom
 */
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import CategoriesPage from "@app/admin/categories/page";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import CategoryTag from "./CategoryTag";

jest.mock("@app/hooks/usePlenifyState", () => ({ usePlenifyState: jest.fn() }));
jest.mock("@/app/hooks/usePlenifyState", () => ({ usePlenifyState: jest.fn() }));
jest.mock("@/app/services", () => ({ plenifyService: { defaultCategoryId: "default" } }));

const categories = {
  home: { name: "Piso", color: "#795548" },
  shopping: { name: "Compras", color: "#FBC02D" },
};

beforeEach(() => {
  jest.mocked(usePlenifyState).mockReturnValue({
    loading: false,
    categories: JSON.parse(JSON.stringify(categories)),
    resetCategories: jest.fn(),
  } as unknown as ReturnType<typeof usePlenifyState>);
});

const chipOf = (name: string) => screen.getByText(name).parentElement!;
const shadeOf = (name: string, scheme: "light" | "dark") => chipOf(name).style.getPropertyValue(`--category-${scheme}`);

describe.each([
  ["the Category tag", () => <><CategoryTag id="home" /><CategoryTag id="shopping" /></>],
  ["the Categories page", () => <CategoriesPage />],
])("%s", (_surface, view) => {
  it("offers an outlined shade for each color scheme", () => {
    render(view());

    expect(shadeOf("Piso", "light")).toBe("#795548");
    expect(shadeOf("Piso", "dark")).toMatch(/^rgb/);
    expect(shadeOf("Compras", "light")).toMatch(/^rgb/);
    expect(shadeOf("Compras", "dark")).toBe("#FBC02D");
    expect(chipOf("Piso")).toHaveClass("MuiChip-outlined");
  });

  it("leaves the stored color as it is", () => {
    render(view());

    expect(jest.mocked(usePlenifyState).mock.results[0].value.categories).toEqual(categories);
  });
});
