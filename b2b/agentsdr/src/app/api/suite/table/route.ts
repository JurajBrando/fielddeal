import { NextRequest, NextResponse } from "next/server";
import { listColumns } from "@/lib/grid/columns";
import { importRows, suggestMapping } from "@/lib/grid/import";
import { getTable } from "@/lib/grid/tables";
import { isUuid } from "@/lib/grid/validate";
import { createWorkbook } from "@/lib/grid/workbooks";
import { refuse, suiteRoute, tableOf } from "@/lib/suite/api";

export const dynamic = "force-dynamic";

// POST { name, columns, rows } makes a workbook; with { tableId } the rows go below the ones there. Up to 2,000 at a time.
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { name?: unknown; tableId?: unknown; columns?: unknown; rows?: unknown } | null;
  return suiteRoute(req, "table", async () => {
    const table = tableOf(body?.columns, body?.rows, 2000);
    if (!table) return refuse("Send columns and 1 to 2,000 rows");
    let id = body?.tableId;
    let workbookId: string | undefined;
    if (id !== undefined) {
      if (!isUuid(id) || !(await getTable(id))) return refuse("That table is gone", 404);
    } else {
      const name = (typeof body?.name === "string" && body.name.trim().slice(0, 100)) || "Results";
      const made = await createWorkbook({ name, firstTableName: "Results", folderId: null });
      id = made.table.id;
      workbookId = made.workbook.id;
    }
    const tableId = id as string;
    const mapping = suggestMapping(table.columns, table.rows, await listColumns(tableId));
    await importRows(tableId, { headers: table.columns, rows: table.rows, totalRows: table.rows.length, truncated: false }, mapping);
    return NextResponse.json({ tableId, workbookId });
  });
}
