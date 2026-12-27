/**
 * A link that may pay the maker of this version (core brand.ts). It always says so beside the link,
 * and tells search engines (rel="sponsored").
 */
import type { ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import { t } from "@/lib/i18n";
import s from "./partners.module.css";

export function PartnerAnchor({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <span className={s.link}>
      <a className={className} href={href} target="_blank" rel="sponsored noopener noreferrer">{children} <Icon name="external" size={12} /></a>
      <span className={s.mark}>{t("Partner link")}</span>
    </span>
  );
}
