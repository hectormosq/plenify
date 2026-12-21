"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Loader from "@app/components/loader";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import dashboardClasses from "@app/dashboard/dashboard.module.css";
import SkippedRecords from "./SkippedRecords";

function SkippedRecordsOfSource() {
  const { storeReady } = usePlenifyState();
  const sourceId = useSearchParams().get("source") ?? "";
  return (
    <div className={dashboardClasses.dashboardContainer}>
      {storeReady ? <SkippedRecords key={sourceId} sourceId={sourceId} /> : <Loader />}
    </div>
  );
}

export default function SkippedRecordsPage() {
  return (
    <Suspense fallback={<Loader />}>
      <SkippedRecordsOfSource />
    </Suspense>
  );
}
