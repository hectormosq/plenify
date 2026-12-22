import { dateRange } from "@app/components/accounts/wording";
import type { CoveragePeriod } from "@app/services/coverage";
import { localMidnight } from "@app/services/sourceRecords";

export const periodText = ({ fromDate, toDate }: CoveragePeriod) =>
  dateRange({ from: localMidnight(fromDate), to: localMidnight(toDate) }).join("");
