"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import * as Button from "@/components/alignui/button";
import { Frame, FramePanel } from "@/components/analytics/kit/Frame";
import { fieldClass } from "@/components/crm/CrmLayout";
import { cn } from "@/utils/cn";
import type { DeskAction, DeskSettings, Run } from "./deskTypes";

export const number = (value: number) => value.toLocaleString("en-US");
export const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
export const day = (ts: number) => (ts ? new Date(ts * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
export const SITES_FOR_CONTACT = "suite:contact";
export const SITES_FOR_SIGNALS = "suite:signals";
export const EMAILS_TO_CHECK = "suite:emails";

export async function desk<T = Record<string, unknown>>(action: DeskAction, given: object = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/suite/desk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...given }) });
  } catch {
    throw new Error("The connection failed. Check the internet and try again.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? "The server didn't answer. Try again.");
  return data as T;
}
export const words = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.");

/** What the desk says, asked again every two seconds while `busy` holds. */
export function useDesk<T>(action: DeskAction, given: object, busy: (data: T) => boolean) {
  const [data, setData] = useState<T | null>(null);
  const [problem, setProblem] = useState("");
  const question = JSON.stringify(given);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const answer = await desk<T>(action, JSON.parse(question));
      if (mine === latest.current) {
        setData(answer);
        setProblem("");
      }
    } catch (error) {
      if (mine === latest.current) setProblem(words(error));
    }
  }, [action, question]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it answers later, not now
    void load();
  }, [load]);
  const going = data !== null && busy(data);
  useEffect(() => {
    if (!going) return;
    const timer = setTimeout(load, 2000);
    return () => clearTimeout(timer);
  }, [going, data, load]);
  return { data, problem, load, setProblem };
}

/** What another page passed on (websites or emails), once. */
export function carried(key: string): string {
  try {
    const value = sessionStorage.getItem(key) ?? "";
    sessionStorage.removeItem(key);
    return value;
  } catch {
    return "";
  }
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return <label className={cn("block min-w-0 text-label-sm text-text-strong-950", className)}>{label}<span className="mt-1.5 block">{children}</span>{hint && <span className="mt-1 block text-paragraph-xs text-text-sub-600">{hint}</span>}</label>;
}
export const Problem = ({ text }: { text?: string }) => (text ? <p role="alert" className="mt-3 text-paragraph-sm text-error-base">{text}</p> : null);

export function RunNote({ run, idle }: { run: Run; idle?: ReactNode }) {
  const share = run.running && run.total ? ` (${number(run.done ?? 0)} of ${number(run.total)})` : "";
  return (
    <>
      <p role="status" className="text-paragraph-sm text-text-sub-600 empty:hidden">{run.running ? `${run.note || "Working"}${share}…` : idle}</p>
      {!run.running && <Problem text={run.error} />}
    </>
  );
}

/** Link tabs that live in the address. */
export function Tabs<T extends string>({ label, tabs, current, href }: { label: string; tabs: ReadonlyArray<readonly [T, string, number?]>; current: T; href: (tab: T) => string }) {
  return (
    <nav aria-label={label} className="mt-5 flex gap-5 overflow-x-auto border-b border-stroke-soft-200">
      {tabs.map(([key, title, count]) => (
        <Link key={key} href={href(key)} aria-current={current === key ? "page" : undefined} className={cn("shrink-0 border-b-2 px-0.5 pb-2.5 text-label-sm outline-none transition focus-visible:ring-2 focus-visible:ring-primary-base", current === key ? "border-primary-base text-text-strong-950" : "border-transparent text-text-sub-600 hover:text-text-strong-950")}>
          {title}{count ? <span className="ml-1.5 text-text-sub-600">{number(count)}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/** A key for an outside service, kept by the desk and never shown again. */
export function KeyField({ name, label, hint, has, onSaved }: { name: keyof DeskSettings["keys"]; label: string; hint: ReactNode; has: boolean; onSaved: () => void }) {
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState("");
  const save = async (key: string) => {
    try {
      await desk("settings.set", { keys: { [name]: key } });
      setValue("");
      setProblem("");
      onSaved();
    } catch (error) {
      setProblem(words(error));
    }
  };
  return (
    <form onSubmit={(event) => { event.preventDefault(); if (value.trim()) void save(value.trim()); }}>
      <Field label={label} hint={hint}>
        <span className="flex gap-2">
          <input type="password" autoComplete="off" value={value} onChange={(event) => setValue(event.target.value)} placeholder={has ? "Saved. Paste a new one to change it" : "Paste it here"} className={fieldClass} />
          <Button.Root type="submit" size="small" variant="neutral" mode="stroke" className="h-auto shrink-0" disabled={!value.trim()}>Save</Button.Root>
          {has && <Button.Root type="button" size="small" variant="neutral" mode="ghost" className="h-auto shrink-0" onClick={() => void save("")}>Remove</Button.Root>}
        </span>
      </Field>
      <Problem text={problem} />
    </form>
  );
}

export function NotForYou({ available }: { available: boolean }) {
  return <Frame className="mt-6"><FramePanel><p className="text-paragraph-sm text-text-sub-600">{available ? "Only owners and admins can use this." : "The lead desk isn't set up on this server."}</p></FramePanel></Frame>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="px-4 py-10 text-center"><p className="text-label-sm text-text-strong-950">{title}</p>{children && <div className="mx-auto mt-1 max-w-[52ch] text-paragraph-sm text-text-sub-600">{children}</div>}</div>;
}
export const link = "text-primary-base underline-offset-2 hover:underline";
export const Site = ({ domain }: { domain: string }) => <a href={`https://${domain}`} target="_blank" rel="noreferrer" className={link}>{domain}</a>;
