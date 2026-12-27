"use client";

import { useEffect, useState } from "react";
import { RESOURCES } from "@/tools/lib/resources";
import { resourceLabel } from "@/tools/lib/labels";
import { cn } from "@/utils/cn";
import { DatasetPanel } from "./ToolPanel";

export function Datasets() {
  const [id, setId] = useState(RESOURCES[0].id);
  useEffect(() => {
    const read = () => setId((now) => RESOURCES.find((one) => `#${one.id}` === location.hash)?.id ?? now);
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const open = RESOURCES.find((one) => one.id === id)!;
  return (
    <div className="mt-6 grid grid-cols-1 items-start gap-5 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <label className="block text-label-sm text-text-strong-950 lg:hidden">Dataset
        <select value={id} onChange={(event) => { location.hash = event.target.value; }} className="mt-1.5 w-full rounded-lg bg-bg-white-0 px-3 py-2 text-paragraph-sm ring-1 ring-inset ring-stroke-soft-200">{RESOURCES.map((one) => <option key={one.id} value={one.id}>{resourceLabel(one)}</option>)}</select>
      </label>
      <nav aria-label="Datasets" className="hidden lg:block">
        <ul className="space-y-0.5">{RESOURCES.map((one) => <li key={one.id}><a href={`#${one.id}`} aria-current={one.id === id ? "true" : undefined} className={cn("block rounded-lg px-3 py-2 text-paragraph-sm outline-none transition focus-visible:ring-2 focus-visible:ring-primary-base", one.id === id ? "bg-bg-weak-50 text-text-strong-950" : "text-text-sub-600 hover:bg-bg-weak-50 hover:text-text-strong-950")}>{resourceLabel(one)}</a></li>)}</ul>
      </nav>
      <div className="min-w-0"><DatasetPanel key={id} resource={open} /></div>
    </div>
  );
}
