import type { ReactNode } from "react";

/** A plain table. The first column is text, the others are right-aligned. */
export function DataTable({ columns, rows, scroll = false, testId }: { columns: string[]; rows: { key: string; cells: ReactNode[] }[]; scroll?: boolean; testId?: string }) {
  const table = (
    <table data-testid={testId} className={`w-full border-collapse text-left ${scroll ? "min-w-155" : ""}`}>
      <thead>
        <tr>
          {columns.map((column, i) => (
            <th key={column} className={`border-b border-border py-1 text-sm font-medium text-muted ${i > 0 ? "pl-4 text-right" : ""}`}>
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} data-testid={testId ? `${testId}-row-${row.key}` : undefined}>
            {row.cells.map((cell, i) => (
              <td key={i} className={`border-b border-border py-2 ${i > 0 ? "pl-4 text-right tabular-nums" : ""}`}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
  // `scroll`: the table keeps its width and scrolls sideways inside its box when there is no room (D-234).
  return scroll ? <div className="overflow-x-auto">{table}</div> : table;
}
