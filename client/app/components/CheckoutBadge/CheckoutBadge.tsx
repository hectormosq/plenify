import { useEffect, useState } from "react";
import { DevCheckout, describeCheckout } from "@app/lib/devCheckout";
import classes from "./CheckoutBadge.module.scss";

export default function CheckoutBadge() {
  const [checkout, setCheckout] = useState<DevCheckout>();

  useEffect(() => {
    const refresh = () =>
      fetch("/api/dev/checkout")
        .then((response) => (response.ok ? response.json() : undefined))
        .then(setCheckout)
        .catch(() => setCheckout(undefined));
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  if (!checkout) return null;
  return (
    <div className={classes.badge} data-behind={checkout.commitsBehindMain > 0}>
      {describeCheckout(checkout)}
    </div>
  );
}
