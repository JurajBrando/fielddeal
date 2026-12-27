/** Management → Customers: everyone in one list, and one customer from the first email to the paid invoice. */
import { useDeferredValue, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { BackLink, PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { Stat, StatStrip } from "@/components/ui/StatStrip";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { formatDate, formatMoneyCents, timeAgo } from "@/lib/format";
import { msg, t } from "@/lib/i18n";
import { APP_NAMES, useManagement, type AppName, type Customer, type Customers } from "./data";
import { AppTag, Frame } from "./Frame";
import { useMakeCustomer } from "./TodayPage";
import styles from "./management.module.css";

export function CustomersPage() {
  const [search, setSearch] = useState("");
  const q = useManagement<Customers>("management_customers", { p_search: useDeferredValue(search) });
  const make = useMakeCustomer();
  return (
    <Frame>
      <PageHeader title={t("Customers")} lede={t("The same customers in field service, the ERP and B2B.")} />
      <input className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Name, email, phone or company number")} aria-label={t("Search customers")} style={{ maxWidth: 420, marginBottom: 16 }} />
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.isPending && <Skeleton height={320} />}
      {q.data && !q.data.customers.length && !q.data.people.length && <EmptyState icon="clients" title={t("No one by that name")} />}
      {q.data && q.data.customers.length > 0 && (
        <div className={styles.scroll}>
          <table className="table">
            <thead><tr><th>{t("Customer")}</th><th>{t("In")}</th><th className={styles.num}>{t("Open jobs")}</th><th className={styles.num}>{t("Invoiced")}</th><th className={styles.num}>{t("Owes")}</th><th>{t("Last change")}</th></tr></thead>
            <tbody>
              {q.data.customers.map((c) => (
                <tr key={c.id}>
                  <td className={styles.main}><Link to={`/management/customers/${c.id}`}>{c.name}</Link><small>{[c.email, c.phone].filter(Boolean).join(" · ")}</small></td>
                  <td><AppTag app="fsm" /> {c.in_erp && <AppTag app="erp" />} {c.in_b2b && <AppTag app="b2b" />}</td>
                  <td className={styles.num}>{c.jobs || ""}</td>
                  <td className={styles.num}>{Number(c.invoiced) ? formatMoneyCents(c.invoiced) : ""}</td>
                  <td className={styles.num}>{Number(c.owed) ? formatMoneyCents(c.owed) : ""}</td>
                  <td>{timeAgo(c.last_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {q.data && q.data.people.length > 0 && (
        <Section title={t("In talks in B2B, not customers yet")} count={q.data.people.length}>
          <ul className={styles.rows}>
            {q.data.people.map((p) => (
              <li key={p.id} className={styles.row}>
                <span className={styles.main}><b>{p.name}</b>{p.company && ` · ${p.company}`}<small>{[p.email, p.last_at && timeAgo(p.last_at)].filter(Boolean).join(" · ")}</small></span>
                <Button size="sm" disabled={make.isPending} onClick={() => make.mutate(p.id)}>{t("Make a customer")}</Button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </Frame>
  );
}

const KINDS: Record<string, string> = {
  added: msg("Added as a customer"), request: msg("Asked for work"), quote: msg("Quote made"), quote_sent: msg("Quote sent"), quote_yes: msg("Said yes to the quote"), job: msg("Job made"), visit: msg("Visit"), visit_done: msg("Visit done"),
  invoice: msg("Invoice"), payment: msg("Payment"), message: msg("We wrote"), reply: msg("They wrote"), call: msg("Call"), meeting: msg("Meeting"), delivery: msg("Delivered"), credit_note: msg("Credit note"),
};
const METHODS: Record<string, string> = { card: msg("Card"), ach: msg("Bank"), cash: msg("Cash"), check: msg("Check"), other: msg("Other") };

export function CustomerPage() {
  const { id = "" } = useParams();
  const q = useManagement<Customer>("management_customer", { p_client: id });
  const [only, setOnly] = useState<AppName | null>(null);
  const d = q.data;
  if (q.isError) return <Frame><ErrorState error={q.error} onRetry={() => q.refetch()} /></Frame>;
  if (!d) return <Frame><Skeleton height={320} /></Frame>;
  const events = d.events.filter((e) => !only || e.app === only).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const apps = (["b2b", "fsm", "erp"] as const).filter((a) => d.events.some((e) => e.app === a));
  return (
    <Frame>
      <BackLink to="/management/customers">{t("Customers")}</BackLink>
      <PageHeader title={d.client.name} lede={[d.client.email, d.client.phone, d.client.ico && t("Company number {ico}", { ico: d.client.ico })].filter(Boolean).join(" · ")} actions={<Link className="btn" to={`/clients/${d.client.id}`}>{t("Open in field service")}</Link>} />
      <StatStrip label={t("Money")}>
        <Stat label={t("Quotes waiting")} value={formatMoneyCents(d.totals.quoted)} />
        <Stat label={t("Invoiced")} value={formatMoneyCents(d.totals.invoiced)} />
        <Stat label={t("Paid")} value={formatMoneyCents(d.totals.paid)} />
        <Stat label={t("Owes")} value={formatMoneyCents(d.totals.owed)} tone={Number(d.totals.owed) > 0 ? "warning" : undefined} />
        <Stat label={t("Costs on their jobs")} value={formatMoneyCents(d.totals.costs)} />
      </StatStrip>
      {d.tasks.length > 0 && (
        <Section title={t("To do")} count={d.tasks.length} action={<Link to="/management/tasks">{t("All tasks")}</Link>}>
          <ul className={styles.rows}>{d.tasks.map((x) => <li key={x.id} className={styles.row}><AppTag app={x.app} /><span className={styles.main}>{x.title}</span>{x.due_on && <span className={styles.side}>{formatDate(x.due_on)}</span>}</li>)}</ul>
        </Section>
      )}
      <Section title={t("From the first contact")} count={events.length}>
        {apps.length > 1 && (
          <div className={styles.filters}>
            <button type="button" className="btn btn-sm" aria-pressed={!only} onClick={() => setOnly(null)}>{t("All")}</button>
            {apps.map((a) => <button key={a} type="button" className="btn btn-sm" aria-pressed={only === a} onClick={() => setOnly(a)}>{t(APP_NAMES[a])}</button>)}
          </div>
        )}
        <ul className={styles.rows}>
          {events.map((e, i) => (
            <li key={i} className={styles.row}>
              <span className={styles.when}>{formatDate(e.at)}</span>
              <AppTag app={e.app} />
              <span className={styles.main}>
                {e.link ? <Link to={e.link}>{t(KINDS[e.kind] ?? e.kind)}</Link> : <b>{t(KINDS[e.kind] ?? e.kind)}</b>}{e.what && ` ${e.kind === "payment" ? t(METHODS[e.what] ?? e.what) : e.what}`}
                {e.words && <small>{e.words}</small>}
              </span>
              {e.amount != null && <span className={styles.side}>{formatMoneyCents(e.amount)}</span>}
            </li>
          ))}
        </ul>
      </Section>
    </Frame>
  );
}
