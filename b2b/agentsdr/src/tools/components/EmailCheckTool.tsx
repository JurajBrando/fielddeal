import PrintReport from '@/tools/components/PrintReport';
import { useMemo, useState } from 'react';
import { checkAddress, finishCheck, isRoleAddress, mxLookup, type AddressCheck, type MxAnswer } from '@/tools/lib/emailcheck';
import { downloadCsv } from '@/tools/lib/docread';
import type { ToolDef } from '@/tools/lib/tools';

const SAMPLE = [
  'anna.k@shopify.com',
  'info@shopify.com',
  'info@harbourbuild.com',
  'bob@gmial.com',
  'lead@mailinator.com',
  'not-an-email',
  'john@example.com',
  'mary@sitecrew.ie',
].join('\n');

const ADDRESS_RX = /[^\s,;<>()[\]"']+@[^\s,;<>()[\]"']+/g;

const badge: Record<string, string> = {
  valid: 'bg-primary-alpha-10 text-primary-base',
  risky: 'bg-warning-lighter text-warning-dark',
  invalid: 'bg-error-lighter text-error-base',
  unknown: 'bg-bg-weak-50 text-text-sub-600',
};

function extractAddresses(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const matches = line.match(ADDRESS_RX);
    const values = matches && matches.length ? matches : line.trim() ? [line.trim()] : [];
    for (const value of values) {
      const key = value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(value);
    }
  }
  return found;
}

export default function EmailCheckTool({ tool }: { tool: ToolDef }) {
  const [text, setText] = useState('');
  const [useMx, setUseMx] = useState(true);
  const [rows, setRows] = useState<AddressCheck[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const counts = useMemo(() => {
    const tally: Record<string, number> = { valid: 0, risky: 0, invalid: 0, unknown: 0 };
    for (const row of rows ?? []) tally[row.status] += 1;
    return tally;
  }, [rows]);

  const run = async () => {
    const addresses = extractAddresses(text);
    if (!addresses.length) return;
    setBusy(true);
    setProgress(null);

    let current = addresses.map(checkAddress);
    setRows(current);

    if (!useMx) {
      setRows(
        current.map((row) =>
          row.needsMx
            ? isRoleAddress(row.email)
              ? { ...row, needsMx: false, status: 'risky', detail: 'Role address (info@, sales@...) - lower reply rates.' }
              : { ...row, needsMx: false, status: 'unknown', detail: 'Mail server not checked in this run.' }
            : row,
        ),
      );
      setBusy(false);
      return;
    }

    const domains = [...new Set(current.filter((row) => row.needsMx).map((row) => row.domain))];
    const answers = new Map<string, MxAnswer>();
    let done = 0;
    setProgress({ done, total: domains.length });

    for (let i = 0; i < domains.length; i += 4) {
      const chunk = domains.slice(i, i + 4);
      await Promise.all(
        chunk.map(async (domain) => {
          answers.set(domain, await mxLookup(domain));
        }),
      );
      done += chunk.length;
      setProgress({ done, total: domains.length });
      current = current.map((row) =>
        row.needsMx && answers.has(row.domain)
          ? finishCheck(row, answers.get(row.domain) as MxAnswer)
          : row,
      );
      setRows([...current]);
    }

    setRows(
      current.map((row) =>
        row.needsMx ? { ...row, needsMx: false, status: 'unknown', detail: 'Could not check this domain.' } : row,
      ),
    );
    setBusy(false);
    setProgress(null);
  };

  const download = () => {
    if (!rows) return;
    downloadCsv(
      'email-check-' + Date.now() + '.csv',
      ['email', 'domain', 'status', 'detail', 'mail_server'],
      rows.map((row) => [row.email, row.domain, row.status, row.detail, row.mx[0] ?? '']),
    );
  };

  return (
    <div className="flex flex-col gap-6 animate-rise">
      <header className="max-w-[90ch]">
        <h2 className="sr-only">
          {tool.title}
        </h2>
        <p className="text-paragraph-sm text-text-sub-600">{tool.intro}</p>
      </header>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        <section className="min-w-0 rounded-lg border border-stroke-soft-200 bg-bg-white-0 p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-text-sub-600">
              The addresses
            </h3>
            <button
              type="button"
              onClick={() => setText(SAMPLE)}
              className="text-[0.8rem] font-medium text-primary-base underline underline-offset-2"
            >
              Use an example
            </button>
          </div>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={11}
            placeholder={'One address per line, or paste a whole column.\n\nanna.k@northroofs.co.uk\ninfo@harbourbuild.com'}
            className="mt-3 w-full rounded-lg border border-stroke-soft-200 bg-bg-weak-50 p-3 font-mono text-[0.82rem] leading-relaxed text-text-strong-950 outline-none focus:border-primary-base"
          />

          <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-[0.88rem] text-text-sub-600">
            <input
              type="checkbox"
              checked={useMx}
              onChange={(e) => setUseMx(e.target.checked)}
              className="h-4 w-4 accent-primary-base"
            />
            Ask the name servers whether the domain can receive mail
          </label>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={run}
              disabled={busy || !text.trim()}
              className="rounded-md bg-primary-base px-[18px] py-2.5 font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-base"
            >
              {busy ? 'Checking...' : 'Check the list'}
            </button>
            {rows ? (
              <div className="ea-report-actions">
              <button
                type="button"
                onClick={download}
                className="rounded-md border border-primary-base px-[18px] py-2.5 font-semibold text-primary-base transition-colors hover:bg-primary-alpha-10"
              >
                Save results
              </button>
              <PrintReport promo={['Can these domains receive mail?', rows.length + ' addresses checked. See the mail-server evidence.']} title={tool.title} header={['Email', 'Domain', 'Status', 'Detail', 'Mail server']}
                rows={rows.map((row) => [row.email, row.domain, row.status, row.detail, row.mx[0] ?? ''])} />
              </div>
            ) : null}
            {progress ? (
              <span className="font-mono text-[0.78rem] text-text-sub-600">
                {progress.done} of {progress.total} domains
              </span>
            ) : null}
          </div>

          {rows ? (
            <div className="mt-5">
              <div className="flex flex-wrap gap-2">
                <span className="rounded-md bg-primary-alpha-10 px-2.5 py-1 font-mono text-[0.75rem] text-primary-base">
                  {counts.valid} look deliverable
                </span>
                <span className="rounded-md bg-warning-lighter px-2.5 py-1 font-mono text-[0.75rem] text-warning-dark">
                  {counts.risky} risky
                </span>
                <span className="rounded-md bg-error-lighter px-2.5 py-1 font-mono text-[0.75rem] text-error-base">
                  {counts.invalid} will not work
                </span>
                {counts.unknown ? (
                  <span className="rounded-md bg-bg-weak-50 px-2.5 py-1 font-mono text-[0.75rem] text-text-sub-600">
                    {counts.unknown} unchecked
                  </span>
                ) : null}
              </div>

              <div className="mt-3 max-h-[30rem] overflow-auto rounded-md border border-stroke-soft-200">
                <table className="w-full border-collapse text-[0.85rem]">
                  <thead className="sticky top-0">
                    <tr>
                      <th className="border-b border-stroke-soft-200 bg-bg-weak-50 px-2 py-1.5 text-left font-semibold text-text-sub-600">
                        Address
                      </th>
                      <th className="border-b border-stroke-soft-200 bg-bg-weak-50 px-2 py-1.5 text-left font-semibold text-text-sub-600">
                        Verdict
                      </th>
                      <th className="border-b border-stroke-soft-200 bg-bg-weak-50 px-2 py-1.5 text-left font-semibold text-text-sub-600">
                        Why
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, i) => (
                      <tr key={i} className="odd:bg-bg-white-0 even:bg-bg-weak-50">
                        <td className="px-2 py-1.5 font-mono text-[0.8rem] text-text-strong-950">{row.email}</td>
                        <td className="px-2 py-1.5">
                          <span
                            className={[
                              'rounded px-1.5 py-0.5 font-mono text-[0.7rem] uppercase tracking-wide',
                              badge[row.status] ?? 'bg-bg-weak-50 text-text-sub-600',
                            ].join(' ')}
                          >
                            {row.status}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-[0.8rem] text-text-sub-600">{row.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[0.8rem] text-text-sub-600">
                Nothing was uploaded. The name-server question goes straight from this tab to the public
                resolver.
              </p>
            </div>
          ) : null}
        </section>

        <aside className="flex flex-col gap-4 rounded-lg border border-stroke-soft-200 bg-bg-white-0 p-5 shadow-sm lg:sticky lg:top-[9rem]">
          <div>
            <h3 className="m-0 text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-text-sub-600">
              What comes back
            </h3>
            <ul className="mt-2 flex list-none flex-col gap-2 p-0">
              {tool.outputs.map((o) => (
                <li key={o} className="flex gap-2 text-[0.9rem] text-text-sub-600">
                  <span aria-hidden className="text-primary-base">
                    &bull;
                  </span>
                  {o}
                </li>
              ))}
            </ul>
          </div>

          <div className="border-t border-stroke-soft-200 pt-4">
            <h3 className="m-0 text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-text-sub-600">
              What it cannot know
            </h3>
            <p className="mt-1.5 text-[0.85rem] leading-relaxed text-text-sub-600">
              No browser can ask a mailbox whether it exists. A domain with a mail server can still reject
              one person, and a catch-all accepts everyone. This removes what is certainly dead, which is
              the cheap half of verification.
            </p>
          </div>

          <div className="border-t border-stroke-soft-200 pt-4 text-[0.82rem] leading-relaxed text-text-sub-600">
            <p className="m-0">The list stays in this tab. No upload, no key, no account.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
