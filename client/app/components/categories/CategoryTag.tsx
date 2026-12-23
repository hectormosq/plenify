import { DIFF_CATEGORY } from "@/app/models/categories";
import { plenifyService } from "@/app/services";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import { Chip } from "@mui/material";
import { legibleCategoryColor } from "./legibleCategoryColor";
import classes from "./CategoryTag.module.scss";

export default function CategoryTag(props: {
  id: string;
  handleDeleteCategory?: (id: string) => void;
}) {
  const { categories } = usePlenifyState();
  const { id, handleDeleteCategory } = props;
  const defaultCategory = categories[plenifyService.defaultCategoryId!];
  const ownCategory = id === DIFF_CATEGORY ? undefined : categories[id];
  const category = ownCategory ?? defaultCategory;
  if (!category) return null;
  const conditionalOnDelete = () => {
    if (handleDeleteCategory) {
      return {
        onDelete: () => handleDeleteCategory(id),
      };
    }
    return {};
  };
  return (
    <Chip
      label={category.name}
      variant="outlined"
      {...legibleCategoryColor(category.color)}
      classes={{ deleteIcon: classes.deleteIcon }}
      {...conditionalOnDelete()}
    />
  );
}
