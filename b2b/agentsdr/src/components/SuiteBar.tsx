/** Added for the suite this runs in (not part of the original AgentSDR): the switch back to its other apps. */
export function SuiteBar({ url }: { url?: string }) {
  if (!url || !/^https?:\/\//.test(url)) return null;
  const app = "rounded-md px-2.5 py-0.5 text-label-xs text-text-sub-600 transition hover:bg-bg-white-0 hover:text-text-strong-950";
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-stroke-soft-200 bg-bg-white-0 px-4 py-1.5">
      <nav aria-label="Switch between apps" className="flex gap-0.5 rounded-lg bg-bg-weak-50 p-0.5">
        <a className={app} href={`${url}/management`}>Management</a>
        <a className={app} href={`${url}/`}>Field service</a>
        <a className={app} href={`${url}/erp`}>ERP</a>
        <a className="rounded-md bg-bg-strong-950 px-2.5 py-0.5 text-label-xs text-text-white-0" aria-current="true" href={`${url}/b2b`}>B2B</a>
      </nav>
    </div>
  );
}
