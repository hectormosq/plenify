"use client";

import { useParams } from "next/navigation";
import Loader from "@app/components/loader";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import dashboardClasses from "@app/dashboard/dashboard.module.css";
import TransactionDetail from "./TransactionDetail";

export default function TransactionPage() {
  const { storeReady } = usePlenifyState();
  const { id } = useParams<{ id: string }>();
  return (
    <div className={dashboardClasses.dashboardContainer}>
      {storeReady ? <TransactionDetail key={id} transactionId={decodeURIComponent(id)} /> : <Loader />}
    </div>
  );
}
