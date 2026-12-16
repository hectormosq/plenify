import { DIFF_CATEGORY } from "@/app/models/categories";
import { plenifyService } from "@/app/services";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import { Chip, styled } from "@mui/material";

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
    <>
      <StyledChip
        label={category.name}
        variant="outlined"
        style={{
          color: category.color,
          borderColor: category.color,
        }}
        {...conditionalOnDelete()}
      />
    </>
  );
}

const StyledChip = styled(Chip)`
  & .MuiChip-deleteIcon {
    color: inherit;
  }
`;
