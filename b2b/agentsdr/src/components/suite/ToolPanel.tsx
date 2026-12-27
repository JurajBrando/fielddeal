"use client";

import dynamic from "next/dynamic";
import { getTool } from "@/tools/lib/tools";
import "@/tools/siteReport.css";
import "./tools.css";

const wait = () => <p role="status" className="py-10 text-center text-paragraph-sm text-text-sub-600">Opening…</p>;
// Loaded when opened, in the browser only: they read files, draw video and keep drafts there.
const ToolView = dynamic(() => import("@/tools/components/ToolView"), { ssr: false, loading: wait });
const ResourceView = dynamic(() => import("@/tools/components/ResourceView"), { ssr: false, loading: wait });
const SiteReport = dynamic(() => import("@/tools/components/SiteReport"), { ssr: false, loading: wait });

/** One of the free tools, as a part of this app. */
export function ToolPanel({ id }: { id: string }) {
  const tool = getTool(id);
  return tool ? <div className="suite-tool"><ToolView tool={tool} /></div> : null;
}
export function WebsiteReportPanel() {
  return <div className="suite-tool suite-report"><SiteReport /></div>;
}
export function DatasetPanel({ resource }: { resource: React.ComponentProps<typeof ResourceView>["resource"] }) {
  return <div className="suite-tool"><ResourceView resource={resource} /></div>;
}
