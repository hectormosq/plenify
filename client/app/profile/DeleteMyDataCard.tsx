"use client";

import { Button } from "@mui/material";
import DeleteForeverIcon from "@mui/icons-material/DeleteForever";
import Card from "../components/Card/Card";
import { useConfirmDeleteMyData } from "./DeleteMyDataProvider";

export default function DeleteMyDataCard({
  driveAccessToken,
  className,
}: {
  driveAccessToken?: string;
  className?: string;
}) {
  const confirmDeleteMyData = useConfirmDeleteMyData();

  return (
    <Card
      className={className}
      icon={<DeleteForeverIcon color="error" />}
      title="Delete my data"
      description="Erase everything Plenify keeps in this browser and remove your Bank connections."
    >
      <Button variant="outlined" color="error" onClick={() => confirmDeleteMyData(driveAccessToken)}>
        Delete my data
      </Button>
    </Card>
  );
}
