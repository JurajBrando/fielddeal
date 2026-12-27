import { BRAND } from "@crewtavo/core/brand";

/** The FieldDeal mark (same shapes as public/crewtavo-mark.svg). */
export function BrandMark({ size = 28, className }: { size?: number; className?: string }) {
  if (BRAND.mark) {
    const [, , w = 1, h = 1] = BRAND.mark.viewBox.split(/\s+/).map(Number);
    // Drawn by whitelabel/make.mjs, which refuses a logo with a script or an event handler in it.
    return <svg className={className} width={(size * w) / h} height={size} viewBox={BRAND.mark.viewBox} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: BRAND.mark.body }} />;
  }
  return (
    <svg className={className} width={(size * 211) / 251} height={size} viewBox="0 0 211 251" aria-hidden="true" focusable="false">
      <path fill="var(--brand-ink, #182430)" d="M115 0 156.2 23.8 41.5 90 41.5 157.1 115 199.5 115 247.4 0 181 0 66.4Z" />
      <path fill="#F4B143" d="M156.2 56 211 87.64 211 125.64 156.2 94 70 143.77 70 105.77Z" />
      <path fill="var(--brand-ink, #182430)" d="M156.2 124 211 155.64 211 193.14 156.2 161.5ZM156.2 181.5 211 213.14 211 250.64 156.2 219Z" />
    </svg>
  );
}

/** Mark and name together, for the sidebar and sign-in pages. */
export function BrandLockup({ size = 28 }: { size?: number }) {
  return (
    <>
      <BrandMark size={size} />
      <span className="brand-name">FieldDeal</span>
    </>
  );
}
