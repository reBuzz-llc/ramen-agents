"use client";

import { useEffect } from "react";

export default function OpenOnHash({ hash, target }: { hash: string; target: string }) {
  useEffect(() => {
    const open = () => {
      if (window.location.hash !== `#${hash}`) return;
      const details = document.getElementById(target) as HTMLDetailsElement | null;
      if (!details) return;
      details.open = true;
      document.getElementById(hash)?.scrollIntoView();
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [hash, target]);
  return null;
}
