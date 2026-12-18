import { useCallback } from "react";
import { AmountOptions, DisplayFormat, Formats } from "@app/services/formats";

const browserDisplayFormat: DisplayFormat = {};

export function useDisplayFormat(): DisplayFormat {
  return browserDisplayFormat;
}

export function useAmountFormat() {
  const displayFormat = useDisplayFormat();
  return useCallback(
    (amount: number, options: AmountOptions = {}) => Formats.amount(amount, { ...displayFormat, ...options }),
    [displayFormat]
  );
}
