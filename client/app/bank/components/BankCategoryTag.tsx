import { Chip } from "@mui/material";
import { Categories, DIFF_CATEGORY } from "@app/models/categories";
import { UNCATEGORIZED_ID } from "../lib/types";

const UNCATEGORIZED = { name: "Uncategorized", color: "#9e9e9e" };

/**
 * Copy of the existing CategoryTag that takes categories as a prop instead of
 * reading the main XState machine (the bank dataset is independent).
 */
export default function BankCategoryTag({
  id,
  categories,
}: {
  id: string;
  categories: Categories;
}) {
  const category =
    id === UNCATEGORIZED_ID || id === DIFF_CATEGORY || !id
      ? UNCATEGORIZED
      : categories[id] ?? { name: "Unknown", color: "#9e9e9e" };
  return (
    <Chip
      size="small"
      label={category.name}
      variant="outlined"
      style={{ color: category.color, borderColor: category.color }}
    />
  );
}
