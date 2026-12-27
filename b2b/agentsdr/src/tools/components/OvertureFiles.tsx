import ReportPromo from '@/tools/components/ReportPromo';
import DatasetFilePromo from '@/tools/components/DatasetFilePromo';
import { useEffect, useMemo, useState } from 'react';
import {
  BUCKET,
  FALLBACK_RELEASE,
  THEMES,
  fileUrl,
  humanSize,
  latestRelease,
  listFiles,
  shortName,
  type OvertureFile,
} from '@/tools/lib/overture';

const VISIBLE = 40;

export default function OvertureFiles() {
  const [release, setRelease] = useState(FALLBACK_RELEASE);
  const [themeId, setThemeId] = useState('places');
  const [files, setFiles] = useState<OvertureFile[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const theme = THEMES.find((t) => t.id === themeId) ?? THEMES[0];

  useEffect(() => {
    let alive = true;
    setStatus('loading');
    setFiles([]);
    setShowAll(false);

    (async () => {
      const current = await latestRelease();
      if (!alive) return;
      setRelease(current);
      try {
        const list = await listFiles(current, theme);
        if (!alive) return;
        setFiles(list);
        setStatus('ready');
      } catch (err) {
        if (!alive) return;
        setError(err instanceof Error ? err.message : 'Could not read the bucket.');
        setStatus('error');
      }
    })();

    return () => {
      alive = false;
    };
  }, [themeId, theme]);

  const total = useMemo(() => files.reduce((sum, file) => sum + file.size, 0), [files]);

  const downloadAll = async () => {
    if (!files.length || progress) return;
    setProgress({ done: 0, total: files.length });
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      const link = document.createElement('a');
      link.href = fileUrl(file.key);
      link.download = file.name;
      link.rel = 'noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setProgress({ done: i + 1, total: files.length });
      await new Promise((resolve) => setTimeout(resolve, 900));
    }
    setProgress(null);
  };

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="m-0 text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-text-sub-600">
          Files in this release
        </h3>
        <span className="font-mono text-[0.75rem] text-text-sub-600">{release}</span>
      </div>

      <p className="m-0 mt-1 text-[0.82rem] leading-relaxed text-text-sub-600">
        Places is the lead list. The other five datasets enrich it.
      </p>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {THEMES.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setThemeId(item.id)}
            title={item.blurb}
            aria-pressed={item.id === themeId}
            className={[
              'rounded-md border px-2.5 py-1 text-[0.8rem] font-medium transition-colors',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-base',
              item.id === themeId
                ? 'border-primary-base bg-primary-base text-white'
                : 'border-stroke-soft-200 bg-bg-white-0 text-text-sub-600 hover:border-stroke-soft-200 hover:text-text-strong-950',
            ].join(' ')}
          >
            {item.label}
          </button>
        ))}
      </div>

      {status === 'loading' ? (
        <p className="mt-3 text-[0.88rem] text-text-sub-600">Reading the bucket...</p>
      ) : null}

      {status === 'error' ? (
        <div className="mt-3 rounded-md border border-error-light bg-error-lighter px-3 py-2.5">
          <p className="m-0 text-[0.85rem] text-error-base">{error}</p>
          <a
            href={BUCKET + '?list-type=2&prefix=' + encodeURIComponent('release/' + release + '/' + theme.path)}
            target="_blank"
            rel="noreferrer"
            className="mt-1 inline-block text-[0.82rem] font-medium text-primary-base underline underline-offset-2"
          >
            Open the folder by hand
          </a>
        </div>
      ) : null}

      {status === 'ready' ? (
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-[0.78rem] text-text-sub-600">
              {files.length} file{files.length === 1 ? '' : 's'} &middot; {humanSize(total)}
            </span>
            <button
              type="button"
              onClick={downloadAll}
              disabled={!files.length || progress !== null}
              className="rounded-md bg-primary-base px-4 py-2 text-[0.9rem] font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-base"
            >
              {progress ? 'Starting ' + progress.done + ' of ' + progress.total + '...' : 'Download all ' + files.length}
            </button>
            {!!files.length && <ReportPromo title="Overture Maps download bundle" finding={files.length.toLocaleString() + ' files · ' + humanSize(total) + ' of open map data'} detail="Choose the map layers you need for your territory." dataset />}
          </div>

          <p className="m-0 mt-1.5 text-[0.78rem] text-text-sub-600">
            Your browser will ask to allow more than one download. Say allow, and every file lands in your
            downloads folder.
          </p>

          <ul className="mt-3 max-h-[22rem] overflow-auto rounded-md border border-stroke-soft-200 p-0">
            {(showAll ? files : files.slice(0, VISIBLE)).map((file) => (
              <li
                key={file.key}
                className="flex items-center justify-between gap-3 border-b border-stroke-soft-200 px-2.5 py-1.5 last:border-b-0 odd:bg-bg-white-0 even:bg-bg-weak-50"
              >
                <span className="min-w-0 flex-1 truncate font-mono text-[0.74rem] text-text-sub-600" title={file.name}>
                  {shortName(file.name)}
                </span>
                <span className="flex-none font-mono text-[0.72rem] text-text-soft-400">{humanSize(file.size)}</span>
                <a
                  href={fileUrl(file.key)}
                  download={file.name}
                  rel="noreferrer"
                  className="ea-action ea-action-secondary flex-none"
                >
                  Download
                </a>
                <DatasetFilePromo title={"Overture Maps · " + shortName(file.name)} finding={humanSize(file.size) + " of open map data in one file."} detail={"Map layer · " + shortName(file.name)} />
              </li>
            ))}
          </ul>

          {files.length > VISIBLE && !showAll ? (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="ea-action ea-action-secondary mt-2"
            >
              Show all {files.length} files
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
