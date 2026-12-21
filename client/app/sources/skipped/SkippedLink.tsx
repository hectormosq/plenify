"use client";

import Link from "next/link";
import { plenifyService } from "@app/services";
import { skippedRecordsOf } from "@app/services/skippedRecords";
import { skippedRecordsHref } from "./skippedRoutes";

export default function SkippedLink({ sourceId }: { sourceId: string }) {
  const count = skippedRecordsOf(plenifyService, sourceId).length;
  if (!count) return null;
  return <Link href={skippedRecordsHref(sourceId)}>Skipped ({count})</Link>;
}
