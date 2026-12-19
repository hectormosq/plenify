export type DisplayFormat = {
    language?: string;
};

export type AmountOptions = {
    currency?: string;
    allDecimals?: boolean;
};

export type AmountDisplay = DisplayFormat & AmountOptions;

export const NO_VALID_AMOUNT = "No valid amount";

const twoDecimals = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

const everySignificantDecimal = { minimumFractionDigits: 2, maximumFractionDigits: 20 };

const isCurrencyCode = (currency: string) => /^[A-Za-z]{3}$/.test(currency);

const withoutNegativeZero = (amount: number, smallestShown: number) =>
    Math.abs(amount) < smallestShown ? 0 : amount;

export class Formats {
    static amount(amount: number, { language, currency, allDecimals }: AmountDisplay = {}): string {
        if (!Number.isFinite(amount)) return NO_VALID_AMOUNT;
        const decimals = allDecimals ? everySignificantDecimal : twoDecimals;
        const shown = withoutNegativeZero(amount, allDecimals ? Number.MIN_VALUE : 0.005);
        if (currency && isCurrencyCode(currency)) {
            return shown.toLocaleString(language, { ...decimals, style: "currency", currency });
        }
        const number = shown.toLocaleString(language, decimals);
        return currency ? `${number} ${currency}` : number;
    }

    static date(date: Date): string {
        return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    }
}
