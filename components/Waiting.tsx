"use client";

import { useEffect, useState } from "react";

const SLOW_AFTER_S = 5;

/** What is being waited for, with a running count once it takes longer than usual. */
export function Waiting({ children }: { children: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p>
      {children}
      {seconds >= SLOW_AFTER_S && (
        <>
          {" "}This is taking longer than usual, but it&apos;s still working.{" "}
          {/* Hidden from screen readers, which would otherwise announce every second. */}
          <span aria-hidden="true">({seconds} s)</span>
        </>
      )}
    </p>
  );
}
