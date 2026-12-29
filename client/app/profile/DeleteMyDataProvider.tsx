"use client";

import { createContext, ReactNode, useCallback, useContext, useState } from "react";
import DeleteMyDataDialog from "./DeleteMyDataDialog";

const ConfirmDeleteMyData = createContext<(driveAccessToken?: string) => void>(() => undefined);

export const useConfirmDeleteMyData = () => useContext(ConfirmDeleteMyData);

export default function DeleteMyDataProvider({ children }: { children: ReactNode }) {
  const [confirmation, setConfirmation] = useState<{ attempt: number; open: boolean; driveAccessToken?: string }>({
    attempt: 0,
    open: false,
  });

  const confirm = useCallback(
    (driveAccessToken?: string) =>
      setConfirmation(({ attempt }) => ({ attempt: attempt + 1, open: true, driveAccessToken })),
    []
  );

  return (
    <ConfirmDeleteMyData.Provider value={confirm}>
      {children}
      <DeleteMyDataDialog
        key={confirmation.attempt}
        open={confirmation.open}
        driveAccessToken={confirmation.driveAccessToken}
        onCancel={() => setConfirmation((current) => ({ ...current, open: false }))}
      />
    </ConfirmDeleteMyData.Provider>
  );
}
