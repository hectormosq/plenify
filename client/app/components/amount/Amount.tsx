import { useAmountFormat } from "@app/hooks/useDisplayFormat";

export default function Amount({ value, currency }: { value: number; currency?: string }) {
  const formatAmount = useAmountFormat();
  return <>{formatAmount(value, { currency })}</>;
}
