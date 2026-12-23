import Link from "next/link";
import { descriptionText } from "@app/models/transaction";
import { transactionHref } from "./transactionRoutes";

export default function TransactionLink({ id, description }: { id: string; description: string }) {
  return <Link href={transactionHref(id)}>{descriptionText(description)}</Link>;
}
