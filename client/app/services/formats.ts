export class Formats {
    static amount(amount: number): string {
        return amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    static date(date: Date): string {
        return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    }
}