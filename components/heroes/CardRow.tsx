"use client";

import React, { PropsWithChildren } from "react";
import { cardRowStyle } from "@/lib/articles/card-row";

type Props = PropsWithChildren<{
  className?: string;
  /** small | medium | large: the width of the `<CardImage>`s inside. */
  size?: string;
}>;

export default function CardRow({ children, className = "", size }: Props) {
  const style = cardRowStyle(size);
  return (
    <div
      className={`flex flex-wrap justify-center gap-4 ${style ? "not-prose my-6" : ""} ${className}`}
      style={style}
    >
      {children}
    </div>
  );
}
