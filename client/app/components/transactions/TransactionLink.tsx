import Link from "next/link";
import { transactionHref } from "./transactionRoutes";

export default function TransactionLink({ id, description }: { id: string; description: string }) {
  return <Link href={transactionHref(id)}>{description.trim() || "No description"}</Link>;
}
