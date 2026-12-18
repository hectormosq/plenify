import { useCallback } from "react";
import { DisplayFormat, Formats } from "@app/services/formats";

const browserDisplayFormat: DisplayFormat = {};

export function useDisplayFormat(): DisplayFormat {
  return browserDisplayFormat;
}

export function useAmountFormat() {
  const displayFormat = useDisplayFormat();
  return useCallback(
    (amount: number, currency?: string) => Formats.amount(amount, { ...displayFormat, currency }),
    [displayFormat]
  );
}
