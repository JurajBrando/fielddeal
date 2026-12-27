import { openResults } from '@/components/suite/results';

/** Collects the rows and hands them to the results window. */
export async function exportCsv(name: string, columns: string[], collect: (append: (rows: string[][]) => Promise<void>) => Promise<void>): Promise<boolean> {
  const rows: string[][] = [];
  await collect(async (more) => {
    for (const row of more) rows.push(row);
  });
  if (rows.length) openResults(name, columns, rows);
  return true;
}
