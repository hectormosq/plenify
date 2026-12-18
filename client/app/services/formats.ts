export type DisplayFormat = {
    language?: string;
};

export type AmountDisplay = DisplayFormat & {
    currency?: string;
};

const twoDecimals = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

const isCurrencyCode = (currency: string) => /^[A-Za-z]{3}$/.test(currency);

const withoutNegativeZero = (amount: number) => (Math.abs(amount) < 0.005 ? 0 : amount);

export class Formats {
    static amount(amount: number, { language, currency }: AmountDisplay = {}): string {
        const shown = withoutNegativeZero(amount);
        if (currency && isCurrencyCode(currency)) {
            return shown.toLocaleString(language, { ...twoDecimals, style: "currency", currency });
        }
        const number = shown.toLocaleString(language, twoDecimals);
        return currency ? `${number} ${currency}` : number;
    }

    static date(date: Date): string {
        return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    }
}
