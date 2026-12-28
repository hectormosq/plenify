"use client";

import { useState } from "react";
import { Button } from "@mui/material";
import DeleteForeverIcon from "@mui/icons-material/DeleteForever";
import Card from "../components/Card/Card";
import DeleteMyDataDialog from "./DeleteMyDataDialog";

export default function DeleteMyDataCard({
  driveAccessToken,
  className,
}: {
  driveAccessToken?: string;
  className?: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const open = () => {
    setAttempt((previous) => previous + 1);
    setConfirming(true);
  };

  return (
    <Card
      className={className}
      icon={<DeleteForeverIcon color="error" />}
      title="Delete my data"
      description="Erase everything Plenify keeps in this browser and remove your Bank connections."
    >
      <Button variant="outlined" color="error" onClick={open}>
        Delete my data
      </Button>
      <DeleteMyDataDialog
        key={attempt}
        open={confirming}
        driveAccessToken={driveAccessToken}
        onCancel={() => setConfirming(false)}
      />
    </Card>
  );
}
