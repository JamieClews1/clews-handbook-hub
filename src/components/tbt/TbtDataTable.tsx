import * as React from "react";
import { cn } from "@/lib/utils";

export interface TbtColumn<T> {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  className?: string;
}

interface TbtDataTableProps<T> {
  columns: TbtColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty?: string;
  onRowClick?: (row: T) => void;
  caption?: string;
}

/** Table with a dark header row. Under 600px each row becomes a labelled card. */
export function TbtDataTable<T>({ columns, rows, rowKey, empty = "Nothing to show yet.", onRowClick, caption }: TbtDataTableProps<T>) {
  if (rows.length === 0) {
    return <p className="rounded-[10px] border border-tbt-line bg-tbt-surface p-6 text-[15px] text-tbt-mute">{empty}</p>;
  }
  const rowProps = (row: T) =>
    onRowClick
      ? {
          role: "button" as const,
          tabIndex: 0,
          onClick: () => onRowClick(row),
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onRowClick(row);
            }
          },
        }
      : {};
  return (
    <>
      <div className="hidden overflow-x-auto rounded-[10px] border border-tbt-line bg-tbt-surface min-[600px]:block">
        <table className="w-full border-collapse text-left text-[15px] text-tbt-ink">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr className="bg-tbt-ink text-white">
              {columns.map(c => (
                <th key={c.key} scope="col" className={cn("px-4 py-3 font-tbt-heading text-[17px] font-semibold", c.className)}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={rowKey(row)} {...rowProps(row)} className={cn("min-h-11 border-t border-tbt-line", onRowClick && "cursor-pointer hover:bg-tbt-panel")}>
                {columns.map(c => (
                  <td key={c.key} className={cn("px-4 py-3 align-top", c.className)}>
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-3 min-[600px]:hidden" aria-label={caption}>
        {rows.map(row => (
          <li key={rowKey(row)} {...rowProps(row)} className={cn("rounded-[10px] border border-tbt-line bg-tbt-surface p-4 text-[15px] text-tbt-ink", onRowClick && "cursor-pointer")}>
            <dl className="space-y-2">
              {columns.map(c => (
                <div key={c.key} className="grid grid-cols-[7.5rem_1fr] gap-3">
                  <dt className="font-tbt-heading text-[17px] font-semibold text-tbt-mute">{c.header}</dt>
                  <dd className="min-w-0">{c.cell(row)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
