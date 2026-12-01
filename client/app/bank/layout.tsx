import { ReactNode } from "react";
import { notFound } from "next/navigation";
import BankShell from "./BankShell";

/** Bank sync is off unless BANK_ENABLED=true (server-side env), so deployments without it hide /bank. */
export default function BankLayout({ children }: { children: ReactNode }) {
  if (process.env.BANK_ENABLED !== "true") notFound();
  return <BankShell>{children}</BankShell>;
}
