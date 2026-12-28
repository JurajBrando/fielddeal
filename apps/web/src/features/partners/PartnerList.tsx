/**
 * What this version's maker suggests to the businesses using it, with partner links (core brand.ts): a part of
 * Apps, so only owners and whoever may change apps see it, never clients or crew.
 */
import type { Partner } from "@crewtavo/core/brand";
import { t } from "@/lib/i18n";
import { PartnerAnchor } from "./PartnerAnchor";
import s from "./partners.module.css";

/** The partners by category, each category in the order it first comes. */
export function byCategory(partners: readonly Partner[]): Array<[string, Partner[]]> {
  const groups = new Map<string, Partner[]>();
  for (const p of partners) groups.set(p.category, [...(groups.get(p.category) ?? []), p]);
  return [...groups];
}

export function partnerMatches(p: Partner, term: string): boolean {
  const q = term.trim().toLowerCase();
  return !q || [p.name, p.category, p.description, p.offer ?? ""].some((s) => s.toLowerCase().includes(q));
}

function Cards({ partners }: { partners: readonly Partner[] }) {
  return (
    <ul className={s.grid}>
      {partners.map((p) => (
        <li key={p.id} className={s.card}>
          <h3>{p.name}</h3>
          <p>{p.description}</p>
          {p.offer && <p className={s.offer}>{p.offer}</p>}
          {p.terms && <p className={s.terms}>{p.terms}</p>}
          <PartnerAnchor className="btn btn-sm" href={p.url}>{t("Open")}<span className="sr-only"> {p.name}</span></PartnerAnchor>
        </li>
      ))}
    </ul>
  );
}

export function PartnerList({ partners, operator, grouped = true, title }: { partners: readonly Partner[]; operator: string; grouped?: boolean; title?: string }) {
  return (
    <div>
      {title && <h2 className={s.title}>{title}</h2>}
      <p className={s.disclosure}>{t("{operator} may earn a commission when you sign up through these links.", { operator })}</p>
      {grouped ? byCategory(partners).map(([category, list]) => (
        <section key={category} className={s.group}>
          <h3 className={s.category}>{category}</h3>
          <Cards partners={list} />
        </section>
      )) : <Cards partners={partners} />}
    </div>
  );
}
