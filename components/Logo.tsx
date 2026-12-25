"use client";

import { createContext, use } from "react";

/** Goes back to the start screen, from any screen. */
export const Home = createContext(() => {});

export function Logo() {
  const goHome = use(Home);
  return (
    <button type="button" onClick={goHome} aria-label="Prove It, back to the start" className="-my-2 -ml-2 min-h-11 px-2 font-display text-lg font-bold text-pen hover:underline">
      Prove It
    </button>
  );
}
