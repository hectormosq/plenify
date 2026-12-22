import { plenifyService } from "@app/services";
import { ImportCounts, ImportWithCounts, listFileSources } from "@app/services/fileImports";
import { formatDate } from "@app/components/accounts/wording";
import bankClasses from "@app/bank/bank.module.scss";
import CoveragePeriods from "./CoveragePeriods";
import SkippedLink from "./skipped/SkippedLink";
import { periodText } from "./periodText";
import classes from "./FileSources.module.scss";

const countsText = ({ new: created, joined, alreadySeen, skipped, notReviewed }: ImportCounts) =>
  [
    `${created} new`,
    `${joined} joined`,
    ...(alreadySeen === undefined ? [] : [`${alreadySeen} already seen`]),
    ...(skipped ? [`${skipped} skipped`] : []),
    ...(notReviewed ? [`${notReviewed} not reviewed yet`] : []),
  ].join(" · ");

function ImportRow({ view }: { view: ImportWithCounts }) {
  const { fileName, createdTs, fromDate, toDate, counts } = view;
  return (
    <li aria-label={fileName} className={classes.import}>
      <span className={classes.fileName}>{fileName}</span>
      <span>Uploaded {formatDate(new Date(createdTs))}</span>
      {fromDate && toDate && <span>{periodText({ fromDate, toDate })}</span>}
      <span>{countsText(counts)}</span>
    </li>
  );
}

export default function FileSources() {
  const sources = listFileSources(plenifyService);
  if (!sources.length) return null;
  return (
    <section className={bankClasses.card} aria-label="Uploaded files">
      <h2>Uploaded files</h2>
      {sources.map((source) => (
        <div key={source.id} className={bankClasses.connection}>
          <div>
            <div className={bankClasses.description}>Files uploaded into {source.accountName}</div>
            <div className={bankClasses.subtext}>
              <CoveragePeriods sourceId={source.id} />
              <SkippedLink sourceId={source.id} />
            </div>
            <ul className={classes.imports}>
              {source.imports.map((view) => (
                <ImportRow key={view.id} view={view} />
              ))}
            </ul>
          </div>
        </div>
      ))}
    </section>
  );
}
