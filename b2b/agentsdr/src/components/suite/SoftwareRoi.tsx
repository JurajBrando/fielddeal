"use client";

import { useState } from "react";
import { RiExternalLinkLine } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import { Frame, FrameFooter, FrameHeader, FramePanel } from "@/components/analytics/kit/Frame";
import { fieldClass } from "@/components/crm/CrmLayout";
import { CALCS, defaultValues, periodLabel } from "@/tools/lib/calculators";
import { cn } from "@/utils/cn";
import { model, scenarios } from "@/tools/lib/scenarios";
import { Field } from "./deskUi";
import { openResults } from "./results";

const CURRENCIES = { EUR: "€", USD: "$", GBP: "£" } as const;

/** One of the 37 calculators, on its own formula. */
export function SoftwareRoi({ id, partner }: { id: string; partner: string }) {
  const calc = CALCS.find((one) => one.id === id)!;
  const [inputs, setInputs] = useState<Record<string, number>>(() => defaultValues(calc));
  const [scenario, setScenario] = useState(1);
  const [currency, setCurrency] = useState<keyof typeof CURRENCIES>("USD");
  const money = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: Math.abs(value) < 100 ? 2 : 0 }).format(value).replace(/\.00$/, "");
  const { values, driver } = model(calc, inputs, scenario);
  const result = calc.compute(values, money);
  const period = result.period ?? "month";
  const example = calc.fields.every((field) => inputs[field.id] === field.value);
  const save = () => openResults(`${calc.name} estimate.csv`, ["item", "value"], [...calc.fields.map((field) => [field.label, `${values[field.id]}${field.kind === "pct" ? " %" : field.kind === "money" ? ` ${currency}` : ""}`]), ["Scenario", scenarios[scenario]], [result.label, `${money(result.month)} ${periodLabel(period)}`], ...result.rows, ["How it's worked out", result.note]]);
  return (
    <div className="mt-6 grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
      <Frame>
        <FrameHeader title="The numbers" description="These are an example. Replace them with real ones." actions={<select aria-label="Currency" value={currency} onChange={(event) => setCurrency(event.target.value as keyof typeof CURRENCIES)} className={`${fieldClass} w-auto`}>{Object.keys(CURRENCIES).map((code) => <option key={code}>{code}</option>)}</select>} />
        <FramePanel className="space-y-4">
          {calc.fields.map((field) => <Field key={field.id} label={`${field.label}${field.kind === "money" ? ` (${CURRENCIES[currency]})` : field.kind === "pct" ? " (%)" : ""}`} hint={field.hint}><input type="number" min={field.min} max={field.max} step="any" value={inputs[field.id]} onChange={(event) => setInputs({ ...inputs, [field.id]: Math.max(field.min, Math.min(field.max, Number(event.target.value) || 0)) })} className={fieldClass} /></Field>)}
        </FramePanel>
        {currency !== "USD" && <FrameFooter>The tool&apos;s own prices in the example are in US dollars. Change them to what it costs you.</FrameFooter>}
      </Frame>
      <Frame>
        <FrameHeader title={example ? "Example estimate" : "Estimate"} description={result.label} />
        <FramePanel>
          <p aria-live="polite" className="text-title-h4 text-text-strong-950 tabular-nums">{money(result.month)} <span className="text-paragraph-sm text-text-sub-600">{periodLabel(period)}</span></p>
          {period === "month" && <p className="mt-1 text-paragraph-sm text-text-sub-600">{money(result.month * 12)} a year at the same rate</p>}
          <fieldset className="mt-4">
            <legend className="text-label-sm text-text-strong-950">If “{driver.label.toLowerCase()}” turns out</legend>
            <div className="mt-2 grid grid-cols-3 gap-2">{scenarios.map((name, at) => <button key={name} type="button" aria-pressed={scenario === at} onClick={() => setScenario(at)} className={cn("rounded-lg px-3 py-2 text-left ring-1 ring-inset outline-none transition focus-visible:ring-2 focus-visible:ring-primary-base", scenario === at ? "bg-bg-weak-50 ring-primary-base" : "ring-stroke-soft-200 hover:bg-bg-weak-50")}><span className="block text-paragraph-xs text-text-sub-600">{["25% lower", "As entered", "25% higher"][at]}</span><span className="block text-label-sm tabular-nums text-text-strong-950">{money(calc.compute(model(calc, inputs, at).values, money).month)}</span></button>)}</div>
          </fieldset>
          <dl className="mt-4 divide-y divide-stroke-soft-200 text-paragraph-sm">{result.rows.map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-2"><dt className="text-text-sub-600">{label}</dt><dd className="text-right tabular-nums text-text-strong-950">{value}</dd></div>)}</dl>
          <p className="mt-3 text-paragraph-xs text-text-sub-600">{result.note}</p>
          <div className="mt-4 flex flex-wrap gap-2"><Button.Root asChild size="small"><a href={calc.cta.url} target="_blank" rel="sponsored noopener">{calc.cta.btn}<RiExternalLinkLine className="size-4" aria-label="opens in a new tab" /></a></Button.Root><Button.Root size="small" variant="neutral" mode="stroke" onClick={save}>Save the estimate</Button.Root></div>
        </FramePanel>
        <FrameFooter>An estimate from the numbers above, not a promise. This is a partner link: {partner} may earn a commission if someone signs up. It costs them nothing extra.</FrameFooter>
      </Frame>
    </div>
  );
}
