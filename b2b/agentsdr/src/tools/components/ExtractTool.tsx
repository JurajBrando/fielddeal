import PrintReport from '@/tools/components/PrintReport';
import { useEffect, useRef, useState } from 'react';
import { downloadCsv, readPage, resetReader, textToTable, type Table } from '@/tools/lib/docread';
import type { ToolDef } from '@/tools/lib/tools';

const MAX_UPLOAD_MB = 15;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

type Status = 'idle' | 'working' | 'done' | 'error';
type Mode = 'file' | 'paste';

const isPdf = (file: File) => file.type === 'application/pdf';

export default function ExtractTool({ tool }: { tool: ToolDef }) {
  const [mode, setMode] = useState<Mode>('file');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');
  const [table, setTable] = useState<Table | null>(null);
  const [note, setNote] = useState('');
  const [pasted, setPasted] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setFile(null);
    setPreview(null);
    setTable(null);
    setStatus('idle');
    setError('');
    setNote('');
    setProgress(0);
    setStage('');
  }, [tool.id]);

  useEffect(() => {
    if (!file || isPdf(file)) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const pick = (next: File | null) => {
    if (!next) return;
    if (!ACCEPTED.includes(next.type)) {
      setError('That file type is not supported. Use a JPG, PNG, WebP or PDF.');
      setStatus('error');
      return;
    }
    if (next.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setError('That file is larger than ' + MAX_UPLOAD_MB + ' MB.');
      setStatus('error');
      return;
    }
    setError('');
    setStatus('idle');
    setTable(null);
    setNote('');
    setFile(next);
  };

  const run = async () => {
    if (mode === 'paste') {
      if (!pasted.trim()) {
        setError('Paste the text first.');
        setStatus('error');
        return;
      }
      setError('');
      setTable(textToTable(pasted));
      setNote('Read from the text you pasted, so it is exact.');
      setStatus('done');
      return;
    }

    if (!file) return;
    setStatus('working');
    setError('');
    setProgress(0);
    setStage('opening the page');
    try {
      const result = await readPage(file, (value, label) => {
        setProgress(value);
        setStage(label);
      });
      if (!result.table.rows.length && !result.table.columns.length) {
        throw new Error('Nothing readable was found. Try a straighter, brighter photo.');
      }
      setTable(result.table);
      setNote(result.note);
      setStatus('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The page could not be read.');
      setStatus('error');
    }
  };

  const setCell = (row: number, col: number, value: string) => {
    setTable((t) => {
      if (!t) return t;
      const rows = t.rows.map((r, ri) => (ri === row ? r.map((c, ci) => (ci === col ? value : c)) : r));
      return { ...t, rows };
    });
  };

  const download = () => {
    if (!table) return;
    const name = (tool.kind === 'invoice' ? 'invoice' : 'site-order') + '-' + Date.now() + '.csv';
    downloadCsv(name, table.columns, table.rows);
  };

  const reset = () => {
    setFile(null);
    setTable(null);
    setNote('');
    setStatus('idle');
    setError('');
    setProgress(0);
    setStage('');
    if (inputRef.current) inputRef.current.value = '';
  };

  const busy = status === 'working';
  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100);

  return (
    <div className="flex flex-col gap-6 animate-rise">
      <header className="max-w-[90ch]">
        <h2 className="sr-only">
          {tool.title}
        </h2>
        <p className="text-paragraph-sm text-text-sub-600">{tool.intro}</p>
      </header>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
        <section className="min-w-0 rounded-lg border border-stroke-soft-200 bg-bg-white-0 p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-text-sub-600">
              The page
            </h3>
            <div className="flex gap-1 rounded-md bg-bg-weak-50 p-0.5">
              {(['file', 'paste'] as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMode(m);
                    setStatus('idle');
                    setError('');
                  }}
                  aria-pressed={mode === m}
                  className={[
                    'rounded px-2.5 py-1 text-[0.8rem] font-medium transition-colors',
                    mode === m ? 'bg-bg-white-0 text-text-strong-950 shadow-sm' : 'text-text-sub-600 hover:text-text-strong-950',
                  ].join(' ')}
                >
                  {m === 'file' ? 'Upload' : 'Paste text'}
                </button>
              ))}
            </div>
          </div>

          {mode === 'paste' ? (
            <div className="mt-3">
              <textarea
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                rows={12}
                placeholder={'Paste lines here. Tabs, commas or semicolons become columns.\n\nCement 25kg\t40\t6.90\nSand 1t\t2\t48.00'}
                className="w-full rounded-lg border border-stroke-soft-200 bg-bg-weak-50 p-3 font-mono text-[0.82rem] leading-relaxed text-text-strong-950 outline-none focus:border-primary-base"
              />
              <p className="mt-1.5 text-[0.8rem] text-text-sub-600">
                Useful when a phone already read the paper for you: copy that text and paste it here.
              </p>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                pick(e.dataTransfer.files?.[0] ?? null);
              }}
              className={[
                'mt-3 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors',
                dragOver ? 'border-primary-base bg-primary-alpha-10' : 'border-stroke-soft-200 bg-bg-weak-50',
              ].join(' ')}
            >
              {preview ? (
                <img
                  src={preview}
                  alt="The page you uploaded"
                  className="max-h-64 w-auto rounded border border-stroke-soft-200"
                />
              ) : file ? (
                <div className="flex items-center gap-2 text-text-sub-600">
                  <span className="rounded bg-bg-weak-50 px-1.5 py-0.5 font-mono text-[0.7rem] uppercase">pdf</span>
                  <span className="max-w-[26ch] truncate text-[0.9rem]">{file.name}</span>
                </div>
              ) : (
                <>
                  <p className="m-0 text-[0.95rem] font-medium text-text-sub-600">Drop a photo or PDF here</p>
                  <p className="m-0 text-[0.82rem] text-text-sub-600">{tool.accepts}</p>
                </>
              )}

              <input
                ref={inputRef}
                id="extract-file"
                type="file"
                accept={ACCEPTED.join(',')}
                className="sr-only"
                onChange={(e) => pick(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="mt-1 rounded-md border border-stroke-soft-200 bg-bg-white-0 px-3 py-1.5 text-[0.9rem] font-medium text-text-sub-600 transition-colors hover:border-stroke-soft-200 hover:text-text-strong-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-base"
              >
                {file ? 'Choose another file' : 'Choose a file'}
              </button>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={run}
              disabled={busy || (mode === 'file' ? !file : !pasted.trim())}
              className="rounded-md bg-primary-base px-[18px] py-2.5 font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-base"
            >
              {busy ? 'Reading the page...' : 'Read it'}
            </button>
            {(file || table) && !busy ? (
              <button
                type="button"
                onClick={reset}
                className="text-[0.9rem] font-medium text-text-sub-600 underline underline-offset-2 hover:text-text-strong-950"
              >
                Start over
              </button>
            ) : null}
            {table ? (
              <div className="ea-report-actions">
              <button
                type="button"
                onClick={download}
                className="rounded-md border border-primary-base px-[18px] py-2.5 font-semibold text-primary-base transition-colors hover:bg-primary-alpha-10"
              >
                Save results
              </button>
              <PrintReport promo={[table.rows.length + (tool.kind === 'invoice' ? ' invoice rows extracted.' : ' site-order rows extracted.'), 'Review the line items before sending them to your team.']} title={tool.title} header={table.columns} rows={table.rows} note={note} />
              </div>
            ) : null}
          </div>

          {busy ? (
            <div className="mt-3">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-weak-50">
                <div
                  className="h-full rounded-full bg-primary-base transition-[width] duration-300"
                  style={{ width: Math.max(4, pct) + '%' }}
                />
              </div>
              <p className="mt-1.5 font-mono text-[0.75rem] uppercase tracking-wide text-text-sub-600">
                {stage || 'working'} {pct > 0 ? pct + '%' : ''}
              </p>
              <p className="mt-1 text-[0.8rem] text-text-sub-600">
                The first run downloads the text reader once, about 10 MB. After that it is instant.
              </p>
            </div>
          ) : null}

          {error ? (
            <p className="mt-3 rounded-md bg-error-lighter px-3 py-2 text-[0.85rem] text-error-base">{error}</p>
          ) : null}

          {table ? (
            <div className="mt-5">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="m-0 text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-text-sub-600">
                  {table.title}
                </h4>
                <span className="font-mono text-[0.72rem] text-text-sub-600">
                  {table.rows.length} rows &middot; editable
                </span>
              </div>
              <div className="overflow-x-auto rounded-md border border-stroke-soft-200">
                <table className="w-full border-collapse text-[0.85rem]">
                  <thead>
                    <tr>
                      {table.columns.map((c) => (
                        <th
                          key={c}
                          className="whitespace-nowrap border-b border-stroke-soft-200 bg-bg-weak-50 px-2 py-1.5 text-left font-semibold text-text-sub-600"
                        >
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row, ri) => (
                      <tr key={ri} className="odd:bg-bg-white-0 even:bg-bg-weak-50">
                        {row.map((cell, ci) => (
                          <td key={ci} className="p-0">
                            <input
                              value={cell}
                              onChange={(e) => setCell(ri, ci, e.target.value)}
                              aria-label={(table.columns[ci] ?? 'column') + ' row ' + (ri + 1)}
                              className="w-full min-w-[8ch] bg-transparent px-2 py-1.5 font-mono text-[0.82rem] text-text-strong-950 outline-none focus:bg-primary-alpha-10"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {note ? <p className="mt-2 text-[0.8rem] text-text-sub-600">{note}</p> : null}
              <p className="mt-1 text-[0.8rem] text-text-sub-600">
                Correct anything that is wrong, then download. The CSV opens straight in Excel, Sheets or Numbers.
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

          {tool.hint ? (
            <div className="border-t border-stroke-soft-200 pt-4">
              <h3 className="m-0 text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-text-sub-600">
                For a better read
              </h3>
              <p className="mt-1.5 text-[0.88rem] leading-relaxed text-text-sub-600">{tool.hint}</p>
            </div>
          ) : null}

          <div className="border-t border-stroke-soft-200 pt-4 text-[0.82rem] leading-relaxed text-text-sub-600">
            <p className="m-0">
              Everything happens in this tab: the PDF is read by the browser and the picture by an OCR engine
              running on your machine. No upload, no key, no account.
            </p>
            <button
              type="button"
              onClick={resetReader}
              className="mt-2 text-[0.82rem] font-medium text-primary-base underline underline-offset-2"
            >
              Free the reader memory
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
