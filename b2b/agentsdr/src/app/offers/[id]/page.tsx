import { notFound } from "next/navigation";
import { OfferMatch } from "@/components/suite/Offers";
import { ResultsDialog } from "@/components/suite/ResultsDialog";
import { deskAccess } from "@/lib/suite/deskPage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Offer" };

export default async function OfferPage({ params }: { params: Promise<{ id: string }> }) {
  const { available, admin } = await deskAccess();
  const id = Number((await params).id);
  if (!available || !admin || !Number.isInteger(id) || id < 1) notFound();
  return <><OfferMatch id={id} /><ResultsDialog /></>;
}
