import { ReactNode } from "react";
import classes from "./Notice.module.scss";

export type NoticeTone = "error" | "warning" | "info";

type NoticeProps = {
  tone: NoticeTone;
  children: ReactNode;
  className?: string;
};

export default function Notice({ tone, children, className }: NoticeProps) {
  return (
    <div
      role={tone === "info" ? "status" : "alert"}
      className={[classes.notice, classes[tone], className].filter(Boolean).join(" ")}
    >
      {children}
    </div>
  );
}
