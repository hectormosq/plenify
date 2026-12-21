"use client";

import Link from "next/link";
import { plenifyService } from "@app/services";
import { skippedRecordsOf } from "@app/services/skippedRecords";
import { skippedRecordsHref } from "./skippedRoutes";
import classes from "./SkippedLink.module.scss";

export default function SkippedLink({ sourceId }: { sourceId: string }) {
  const count = skippedRecordsOf(plenifyService, sourceId).length;
  if (!count) return null;
  return <Link href={skippedRecordsHref(sourceId)} className={classes.link}>Skipped ({count})</Link>;
}
