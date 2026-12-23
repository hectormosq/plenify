import { ReactNode } from "react";
import BankNav from "./components/BankNav";

export default function BankShell({ children }: { children: ReactNode }) {
  return (
    <>
      <BankNav />
      {children}
    </>
  );
}
