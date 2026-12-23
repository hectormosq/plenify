"use client";

import dynamic from "next/dynamic";

const Prototype = dynamic(() => import("./Prototype"), { ssr: false });

export default function ColorPalettesPrototypePage() {
  return <Prototype />;
}
