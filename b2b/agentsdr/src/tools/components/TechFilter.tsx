import PrintReport from '@/tools/components/PrintReport';
import { useMemo, useState } from 'react';
import { exportCsv } from '@/tools/lib/fullCsv';
import { formatCount } from '@/tools/lib/format';
import type { ToolDef } from '@/tools/lib/tools';
import {
  MAX_ROWS,
  PAGE_SIZE,
  TECH_SUGGESTIONS,
  listsTechnology,
  searchTechnology,
  type TechRow,
} from '@/tools/lib/techfilter';

const siteHref = (host: string): string => (/^https?:\/\//i.test(host) ? host : 'https://' + host);

const category = (row: TechRow): string => row.category || row.basicCategory || 'not recorded';

const place = (row: TechRow): string => [row.locality, row.region, row.country].filter(Boolean).join(', ');

const slug = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'technology';

export default function TechFilter({ tool }: { tool: ToolDef }) {
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');
  const [rows, setRows] = useState<TechRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [onlyStack, setOnlyStack] = useState(true);
  const [exhausted, setExhausted] = useState(false);
  const [status, setStatus] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState('');
  const [lastMode, setLastMode] = useState<'new' | 'more'>('new');

  const stackCount = useMemo(
    () => (searched ? rows.filter((row) => listsTechnology(row, searched)).length : 0),
    [rows, searched],
  );

  const shown = useMemo(
    () => (onlyStack ? rows.filter((row) => listsTechnology(row, searched)) : rows),
    [rows, searched, onlyStack],
  );

  const run = async (mode: 'new' | 'more', termOverride?: string) => {
    const term = (termOverride ?? (mode === 'new' ? query : searched)).trim();
    if (term.length < 2 || busy) return;
    setLastMode(mode);
    setBusy(true);
    setError('');
    setStatus('Searching the index...');
    const start = mode === 'new' ? 0 : offset;
    try {
      const result = await searchTechnology(term, start, {
        onRetry: ({ attempt, total, waitMs }) => {
          setStatus(
            'Index rebuilding \u2014 retry ' +
              (attempt + 1) +
              ' of ' +
              total +
              ' in ' +
              Math.round(waitMs / 1000) +
              's',
          );
        },
      });
      setRows((previous) => {
        if (mode === 'new') return result.rows;
        const seen = new Set(previous.map((row) => row.id || row.host));
        return [...previous, ...result.rows.filter((row) => !seen.has(row.id || row.host))];
      });
      setOffset(start + result.rows.length);
      setTotal(result.total);
      setSearched(term);
      setExhausted(result.rows.length < PAGE_SIZE);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The search did not answer.');
    } finally {
      setBusy(false);
      setStatus('');
    }
  };

  const pick = (term: string) => {
    setQuery(term);
    void run('new', term);
  };

  const download = async () => {
    setExporting(true);
    setError('');
    setExportStatus('Starting full export…');
    try {
      const saved = await exportCsv(
        'technology-' + slug(searched) + '-' + Date.now() + '.csv',
        [
          'host',
          'name',
          'basic_category',
          'category',
          'locality',
          'region',
          'country',
          'emails',
          'phones',
          'technologies',
          'popularity_rank',
          'confidence',
          'matched_sites',
          'technology_listed',
        ],
      async (append) => {
        let start = 0;
        let written = 0;
        while (true) {
          const result = await searchTechnology(searched, start, {
            onRetry: () => setExportStatus('Waiting for the technology index…'),
          });
          if (!result.rows.length && start < result.total) {
            throw new Error('The technology index ended before returning all matches.');
          }
          const matching = onlyStack ? result.rows.filter((row) => listsTechnology(row, searched)) : result.rows;
          await append(matching.map((row) => [
              row.host,
              row.name,
              row.basicCategory,
              row.category,
              row.locality,
              row.region,
              row.country,
              row.emails.join('; '),
              row.phones.join('; '),
              row.technologies,
              row.popularityRank === null ? '' : String(row.popularityRank),
              row.confidence === null ? '' : row.confidence.toFixed(3),
              row.matchedSites === null ? '' : String(row.matchedSites),
              listsTechnology(row, searched) ? 'yes' : 'no',
          ]));
          start += result.rows.length;
          written += matching.length;
          setExportStatus('Collected ' + formatCount(written) + ' rows');
          if (!result.rows.length || start >= result.total) break;
        }
      });
      if (!saved) setExportStatus('');
      else setExportStatus((message) => message + ' · complete');
    } catch (err) {
      setExportStatus('');
      setError(err instanceof Error ? err.message : 'The export did not finish.');
    } finally {
      setExporting(false);
    }
  };

  const hasMore = rows.length > 0 && !exhausted && offset < total && rows.length < MAX_ROWS;
  const reachedCap = rows.length >= MAX_ROWS && offset < total;

  return (
    <div className="flex flex-col gap-6 animate-rise">
      <header className="max-w-[90ch]">
        <h2 className="sr-only">
          {tool.title}
        </h2>
        <p className="text-paragraph-sm text-text-sub-600">{tool.intro}</p>
      </header>

      {exportStatus && <p role="status">{exportStatus}</p>}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        <section className="min-w-0 rounded-lg border border-stroke-soft-200 bg-bg-white-0 p-5 shadow-sm">
          <h3 className="m-0 text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-text-sub-600">
            The technology
          </h3>

          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void run('new');
              }}
              placeholder="Shopify, Klaviyo, WordPress, HubSpot"
              className="min-w-0 flex-1 rounded-md border border-stroke-soft-200 bg-bg-weak-50 px-3 py-2.5 text-[0.95rem] text-text-strong-950 outline-none focus:border-primary-base"
              aria-label="Technology to filter the websites by"
            />
            <button
              type="button"
              onClick={() => void run('new')}
              disabled={busy || query.trim().length < 2}
              className="rounded-md bg-primary-base px-[18px] py-2.5 font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-base"
            >
              {busy ? 'Searching...' : 'Search'}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {TECH_SUGGESTIONS.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => pick(term)}
                disabled={busy}
                className="rounded-full border border-stroke-soft-200 bg-bg-white-0 px-2.5 py-1 text-[0.78rem] font-medium text-text-sub-600 transition-colors hover:border-primary-base hover:text-primary-base disabled:opacity-50"
              >
                {term}
              </button>
            ))}
          </div>

          {busy && status ? (
            <p role="status" className="mt-3 text-[0.85rem] text-text-sub-600">
              {status}
            </p>
          ) : null}

          {error ? (
            <div className="mt-4 rounded-md border border-error-light bg-error-lighter px-3 py-2.5">
              <p className="m-0 text-[0.85rem] text-error-base">{error}</p>
              <button
                type="button"
                onClick={() => void run(lastMode)}
                disabled={busy}
                className="mt-2 text-[0.82rem] font-semibold text-error-base underline underline-offset-2 disabled:opacity-50"
              >
                Try again
              </button>
            </div>
          ) : null}

          {searched && rows.length ? (
            <div className="mt-5">
              <p className="m-0 text-[0.9rem] leading-relaxed text-text-sub-600">
                <span className="font-mono text-[1.05rem] font-semibold text-text-strong-950">
                  {formatCount(total)}
                </span>{' '}
                rows mention &ldquo;{searched}&rdquo; anywhere in the index. Of the{' '}
                <span className="font-mono text-[0.85rem] text-text-strong-950">{formatCount(rows.length)}</span> loaded,{' '}
                <span className="font-mono text-[0.85rem] text-text-strong-950">{formatCount(stackCount)}</span> list it in
                their technology stack.
              </p>

              <label className="mt-3 flex items-start gap-2 text-[0.85rem] leading-snug text-text-sub-600">
                <input
                  type="checkbox"
                  checked={onlyStack}
                  onChange={(event) => setOnlyStack(event.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-primary-base"
                />
                <span>
                  Only rows whose technology list contains &ldquo;{searched}&rdquo;
                  <span className="text-text-sub-600">
                    {' '}
                    ({formatCount(shown.length)} of {formatCount(rows.length)} loaded)
                  </span>
                </span>
              </label>

              {shown.length ? (
                <div className="mt-3 max-h-[30rem] overflow-auto rounded-md border border-stroke-soft-200">
                  <table className="w-full min-w-[54rem] border-collapse text-[0.85rem]">
                    <thead className="sticky top-0">
                      <tr>
                        {['Company', 'Category', 'Country', 'Technologies', 'Email'].map((heading) => (
                          <th
                            key={heading}
                            className="border-b border-stroke-soft-200 bg-bg-weak-50 px-2 py-1.5 text-left font-semibold text-text-sub-600"
                          >
                            {heading}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((row) => {
                        const inStack = listsTechnology(row, searched);
                        return (
                          <tr key={row.id || row.host} className="odd:bg-bg-white-0 even:bg-bg-weak-50">
                            <td className="px-2 py-1.5 align-top">
                              <div className="font-medium text-text-strong-950">{row.name || row.host}</div>
                              <a
                                href={siteHref(row.host)}
                                target="_blank"
                                rel="noreferrer"
                                className="break-all font-mono text-[0.76rem] text-primary-base underline underline-offset-2"
                              >
                                {row.host}
                              </a>
                              {!inStack ? (
                                <span className="ml-2 rounded bg-warning-lighter px-1.5 py-0.5 font-mono text-[0.65rem] uppercase tracking-wide text-warning-dark">
                                  name match
                                </span>
                              ) : null}
                            </td>
                            <td className="px-2 py-1.5 align-top text-[0.8rem] text-text-sub-600">
                              {category(row)}
                              <div className="text-[0.75rem] text-text-soft-400">{place(row)}</div>
                            </td>
                            <td className="px-2 py-1.5 align-top font-mono text-[0.78rem] text-text-sub-600">
                              {row.country || '\u2014'}
                            </td>
                            <td className="px-2 py-1.5 align-top">
                              <div
                                title={row.technologies}
                                className="max-w-[26rem] truncate text-[0.8rem] text-text-sub-600"
                              >
                                {row.technologies || 'not detected'}
                              </div>
                            </td>
                            <td className="px-2 py-1.5 align-top">
                              {row.emails.length ? (
                                <div className="max-w-[16rem] break-all font-mono text-[0.76rem] text-text-sub-600">
                                  {row.emails[0]}
                                  {row.emails.length > 1 ? (
                                    <span className="text-text-soft-400"> +{row.emails.length - 1}</span>
                                  ) : null}
                                </div>
                              ) : (
                                <span className="text-[0.8rem] text-text-soft-400">no email found</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-3 rounded-md border border-stroke-soft-200 bg-bg-weak-50 px-3 py-2.5 text-[0.85rem] text-text-sub-600">
                  None of the {formatCount(rows.length)} loaded rows list &ldquo;{searched}&rdquo; in their stack. Turn
                  the switch off to see the name and email matches, or load more rows.
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-3">
                {rows.length ? (
                  <button
                    type="button"
                    onClick={download}
                    disabled={busy || exporting}
                    className="rounded-md border border-primary-base px-[18px] py-2.5 font-semibold text-primary-base transition-colors hover:bg-primary-alpha-10"
                  >
                    Save results
                  </button>
                ) : null}
            {shown.length > 0 && <PrintReport title="Technology search report" header={['Domain', 'Business', 'Location', 'Technologies']}
              summary={`${shown.length.toLocaleString()} sites loaded in this preview.`}
              rows={shown.map((row) => [row.host, row.name, place(row), row.technologies])} note="This report contains the loaded preview. Save the results for all matches."
              spec={{ id: 'tool-tech-filter', kind: 'tool', query: searched, resultLabel: 'SITES IN THIS PREVIEW' }} />}
                {hasMore ? (
                  <button
                    type="button"
                    onClick={() => void run('more')}
                    disabled={busy}
                    className="text-[0.82rem] font-medium text-primary-base underline underline-offset-2 disabled:opacity-50"
                  >
                    {busy ? 'Loading...' : 'Load ' + PAGE_SIZE + ' more'}
                  </button>
                ) : null}
              </div>

              {reachedCap ? (
                <p className="mt-2 text-[0.8rem] leading-relaxed text-text-sub-600">
                  The on-page list stops at {formatCount(MAX_ROWS)} rows to keep the browser responsive. Save results to export every matching row from the index.
                </p>
              ) : null}

              <p className="mt-2 text-[0.8rem] leading-relaxed text-text-sub-600">
                The search covers every column, so some rows match on the company name or an email. The technology
                column is checked on a whole-word basis, so &ldquo;Commerce&rdquo; does not match
                &ldquo;WooCommerce&rdquo;. A detected tool is an observation, not proof it is still in use.
              </p>
            </div>
          ) : null}

          {searched && !rows.length && !busy && !error ? (
            <p className="mt-4 rounded-md border border-stroke-soft-200 bg-bg-weak-50 px-3 py-2.5 text-[0.85rem] text-text-sub-600">
              No rows came back for &ldquo;{searched}&rdquo;. Check the spelling, or try the shorter product name.
            </p>
          ) : null}
        </section>

        <aside className="flex flex-col gap-4 rounded-lg border border-stroke-soft-200 bg-bg-white-0 p-5 shadow-sm lg:sticky lg:top-[9rem]">
          <div>
            <h3 className="m-0 text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-text-sub-600">
              What comes back
            </h3>
            <ul className="mt-2 flex list-none flex-col gap-2 p-0">
              {tool.outputs.map((output) => (
                <li key={output} className="flex gap-2 text-[0.9rem] text-text-sub-600">
                  <span aria-hidden className="text-primary-base">
                    &bull;
                  </span>
                  {output}
                </li>
              ))}
            </ul>
          </div>

          <div className="border-t border-stroke-soft-200 pt-4">
            <h3 className="m-0 text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-text-sub-600">
              What the count means
            </h3>
            <p className="mt-1.5 text-[0.85rem] leading-relaxed text-text-sub-600">
              The index is full-text across all 15 columns, so the headline count includes companies whose name, host
              or email contains the word. The switch above keeps only rows whose technology list really lists it, and
              that is what the CSV contains.
            </p>
          </div>

          <div className="border-t border-stroke-soft-200 pt-4">
            <h3 className="m-0 text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-text-sub-600">
              Need every row?
            </h3>
            <p className="mt-1.5 text-[0.85rem] leading-relaxed text-text-sub-600">
              The whole 33,374,164-row table is a free download: 1.79 GB of parquet with emails and phones, or 3.49 GB
              as CSV.
            </p>
            <a
              href="/toolbox/data#res-technographics"
              className="mt-1.5 inline-block text-[0.85rem] font-medium text-primary-base underline underline-offset-2"
            >
              Open the technology dataset
            </a>
          </div>

          <div className="border-t border-stroke-soft-200 pt-4 text-[0.82rem] leading-relaxed text-text-sub-600">
            <p className="m-0">
              Free, no key, no account. The search runs from this tab to Hugging Face&rsquo;s public dataset index.
              Hugging Face rebuilds that index after the dataset changes; if a search fails, wait a minute and press
              Try again.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
