import { plenifyService } from "@app/services";
import { coveragePeriodsOf } from "@app/services/coverage";
import { periodText } from "./periodText";

export default function CoveragePeriods({ sourceId }: { sourceId: string }) {
  const periods = coveragePeriodsOf(plenifyService, sourceId);
  if (!periods.length) return null;
  return <div>Covers {periods.map(periodText).join(", ")}</div>;
}
