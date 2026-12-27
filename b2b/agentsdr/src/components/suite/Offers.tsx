"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RiAddLine, RiFocus3Line, RiHandCoinLine } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import * as Modal from "@/components/alignui/modal";
import { Frame, FrameFooter, FrameHeader, FramePanel } from "@/components/analytics/kit/Frame";
import { BackLink, fieldClass } from "@/components/crm/CrmLayout";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import type { MatchRow, Offer, Radar } from "./deskTypes";
import { Empty, Field, Problem, RunNote, Site, day, desk, link, plural, useDesk, words } from "./deskUi";
import { openResults } from "./results";

export function Offers() {
  const { data, problem, load, setProblem } = useDesk<{ offers: Offer[] }>("offers.list", {}, () => false);
  const [editing, setEditing] = useState<Partial<Offer> | null>(null);
  const [query, setQuery] = useState("");
  const shown = (data?.offers ?? []).filter((offer) => `${offer.name} ${offer.category} ${offer.keywords}`.toLowerCase().includes(query.toLowerCase().trim()));
  const partner = async () => {
    try {
      await desk("offers.partner");
      await load();
    } catch (error) {
      setProblem(words(error));
    }
  };
  return (
    <PageContainer>
      <PageHeader title="Offers" description="What you sell or recommend, with your links. Each one can be matched against your companies to see who it suits." actions={<><Button.Root size="small" variant="neutral" mode="stroke" onClick={partner}><Button.Icon as={RiHandCoinLine} />Add the partner offers</Button.Root><Button.Root size="small" onClick={() => setEditing({ active: 1 })}><Button.Icon as={RiAddLine} />Add an offer</Button.Root></>} />
      <Problem text={problem} />
      {data && (data.offers.length === 0 ? (
        <Frame className="mt-6"><FramePanel><Empty title="No offers yet">Add your own by pasting a paragraph about it. Or add the partner offers: tools with affiliate links and the words that say who needs each.</Empty></FramePanel></Frame>
      ) : (
        <Frame className="mt-6">
          <FrameHeader title={plural(data.offers.length, "offer")} actions={<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" aria-label="Search offers" className={`${fieldClass} w-52`} />} />
          <FramePanel className="p-0 sm:p-0">
            <ul className="divide-y divide-stroke-soft-200">
              {shown.map((offer) => (
                <li key={offer.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5">
                  <div className="min-w-0 flex-1 basis-72">
                    <p className="text-label-sm text-text-strong-950"><Link href={`/offers/${offer.id}`} className="underline-offset-2 hover:underline">{offer.name}</Link></p>
                    <p className="mt-0.5 line-clamp-2 text-paragraph-sm text-text-sub-600">{offer.description}</p>
                    {offer.affiliate_url && <a href={offer.affiliate_url} target="_blank" rel="sponsored noopener" className={`${link} block truncate text-paragraph-xs`}>{offer.affiliate_url.replace(/^https?:\/\//, "")}</a>}
                  </div>
                  <Button.Root size="xsmall" variant="neutral" mode="ghost" onClick={() => setEditing(offer)}>Edit</Button.Root>
                  <Button.Root asChild size="xsmall" variant="neutral" mode="stroke"><Link href={`/offers/${offer.id}`}><RiFocus3Line className="size-4" aria-hidden="true" />Find matches</Link></Button.Root>
                </li>
              ))}
            </ul>
          </FramePanel>
          <FrameFooter>When you send an affiliate link to someone, say that it is one.</FrameFooter>
        </Frame>
      ))}
      {editing && <EditOffer offer={editing} onClose={() => { setEditing(null); void load(); }} />}
    </PageContainer>
  );
}

function EditOffer({ offer, onClose }: { offer: Partial<Offer>; onClose: () => void }) {
  const [now, setNow] = useState(offer);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const field = (key: "name" | "affiliate_url" | "keywords" | "description") => ({ value: now[key] ?? "", onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setNow({ ...now, [key]: event.target.value }), className: fieldClass });
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem("");
    try {
      await work();
      onClose();
    } catch (error) {
      setProblem(words(error));
      setBusy(false);
    }
  };
  return (
    <Modal.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Modal.Content size="max-w-lg">
        <Modal.Header><Modal.Title>{offer.id ? "Edit the offer" : "Add an offer"}</Modal.Title><Modal.Description>{offer.id ? "The words decide who it's matched with." : "Paste a paragraph: what it does, who needs it, and who it isn't for."}</Modal.Description></Modal.Header>
        <form className="flex min-h-0 flex-col" onSubmit={(event) => { event.preventDefault(); void act(() => desk("offers.save", { ...(now.id && { id: now.id }), name: now.name, description: now.description ?? "", affiliate_url: now.affiliate_url ?? "", ...(now.keywords !== undefined && { keywords: now.keywords }), active: true })); }}>
          <Modal.Body className="space-y-4">
            <Field label="Name"><input {...field("name")} required maxLength={120} /></Field>
            <Field label="About it" hint="In English works best: the matching reads English cues such as “they must sell online” or “out: already use Hyros”."><textarea {...field("description")} rows={5} maxLength={2000} /></Field>
            <Field label="Your link (optional)"><input {...field("affiliate_url")} inputMode="url" /></Field>
            <Field label="Words that say who needs it" hint={offer.id ? "Separated by commas" : "Leave empty to have them picked from the text"}><input {...field("keywords")} maxLength={600} /></Field>
            <Problem text={problem} />
          </Modal.Body>
          <Modal.Footer>
            {offer.id && <Button.Root type="button" size="small" variant="error" mode="ghost" className="mr-auto" disabled={busy} onClick={() => act(() => desk("offers.delete", { id: offer.id }))}>Delete</Button.Root>}
            <Button.Root type="button" size="small" variant="neutral" mode="stroke" disabled={busy} onClick={onClose}>Cancel</Button.Root>
            <Button.Root type="submit" size="small" disabled={busy}>Save</Button.Root>
          </Modal.Footer>
        </form>
      </Modal.Content>
    </Modal.Root>
  );
}

const LISTS = [["countries", "Countries", "Slovakia, Czechia"], ["industries", "Kinds of company", "ecommerce, manufacturing"], ["keywords", "Words to look for", "eshop, ads"], ["must_have", "They must have", "Shopify"], ["disqualify", "Leave out", "already use Hyros"]] as const;

export function OfferMatch({ id }: { id: number }) {
  const { data, problem, load, setProblem } = useDesk<Radar>("radar.state", { offer_id: id }, (d) => d.run.running);
  const [card, setCard] = useState<Record<string, string> | null>(null);
  const started = data?.run.running ?? false;
  const match = data?.match;
  const rows = useMemo(() => match?.rows ?? [], [match]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the form starts from what the desk has, once
    if (data) setCard((now) => now ?? Object.fromEntries(LISTS.map(([key]) => [key, (data.card[key] ?? []).join(", ")])));
  }, [data]);
  const start = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await desk("radar.card", { offer_id: id, card: Object.fromEntries(Object.entries(card ?? {}).map(([key, value]) => [key, value.split(",").map((word) => word.trim()).filter(Boolean)])) });
      await desk("radar.start", { offer_id: id });
      await new Promise((resolve) => setTimeout(resolve, 700));
      await load();
    } catch (error) {
      setProblem(words(error));
    }
  };
  const save = () => openResults(`matches ${data!.offer.name}.csv`, ["company", "domain", "email", "country", "industry", "match", "why", "tools"], rows.filter((row) => row.pass).map((row) => [row.name, row.domain, row.email, row.country, row.industry, String(Math.round(row.rank)), row.why, row.tools.join(", ")]));
  return (
    <PageContainer>
      <BackLink href="/offers">Offers</BackLink>
      <div className="mt-3"><PageHeader title={data?.offer.name ?? "Offer"} description={data?.offer.description} /></div>
      <Problem text={problem} />
      {data && card && (
        <Frame className="mt-6">
          <FrameHeader title="Who it's for" description={`Looks through ${plural(data.companies, "company", "companies")}: yours in Leads, and what the daily jobs found. It reads the best 200 websites.`} />
          <FramePanel>
            <form onSubmit={start}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{LISTS.map(([key, label, example]) => <Field key={key} label={label}><input value={card[key]} onChange={(event) => setCard({ ...card, [key]: event.target.value })} placeholder={example} className={fieldClass} /></Field>)}</div>
              <div className="mt-4 flex flex-wrap items-center gap-3"><Button.Root type="submit" size="medium" disabled={started}><Button.Icon as={RiFocus3Line} />Find matches</Button.Root><RunNote run={data.run} idle={match ? `Last looked ${day(match.ts)}. ${match.note}` : ""} /></div>
            </form>
          </FramePanel>
        </Frame>
      )}
      {match && !started && (
        <Frame className="mt-5">
          <FrameHeader title={plural(rows.filter((row) => row.pass).length, "match", "matches")} description={Object.entries(match.dropped).map(([why, n]) => `${n} left out: ${why}`).join(". ")} actions={rows.length > 0 && <Button.Root size="small" onClick={save}>Save results</Button.Root>} />
          <FramePanel className="overflow-x-auto p-0 sm:p-0">
            {rows.length === 0 ? <Empty title="Nobody matched">Loosen the lists above, add companies to Leads, or turn on a daily job.</Empty> : <Matches rows={rows} />}
          </FramePanel>
          <FrameFooter>The match is from 0 to 100, by fixed rules: how well they fit, signs they need it, how recent those are, and what they can pay.</FrameFooter>
        </Frame>
      )}
    </PageContainer>
  );
}

function Matches({ rows }: { rows: MatchRow[] }) {
  return (
    <table className="w-full min-w-[44rem] text-left text-paragraph-sm">
      <thead className="bg-bg-weak-50 text-label-xs text-text-sub-600"><tr>{["Company", "Match", "Why", "Email", "Uses"].map((title) => <th key={title} className="px-4 py-2 font-medium">{title}</th>)}</tr></thead>
      <tbody className="divide-y divide-stroke-soft-200">
        {rows.map((row) => (
          <tr key={row.domain} className={row.pass ? undefined : "text-text-soft-400"}>
            <td className="px-4 py-2.5 align-top"><span className="block text-text-strong-950">{row.name}</span><Site domain={row.domain} /></td>
            <td className="px-4 py-2.5 align-top tabular-nums">{row.pass ? Math.round(row.rank) : "No"}</td>
            <td className="max-w-80 px-4 py-2.5 align-top">{row.pass ? row.why : row.blockers.join(", ")}</td>
            <td className="px-4 py-2.5 align-top">{row.email}</td>
            <td className="max-w-48 px-4 py-2.5 align-top">{row.tools.slice(0, 4).join(", ")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
