import { getColumnLabel, type SheetSnapshot } from "../excel-manager";

export function formatSheetDataAsMarkdown(sheet: SheetSnapshot, data: unknown[][]): string {
  const colLabels: string[] = [];
  for (let i = 0; i < sheet.columnCount; i++) {
    colLabels.push(getColumnLabel(sheet.columnIndex + i));
  }

  const rows = [
    `| | ${colLabels.join(" | ")} |`,
    `| --- | ${colLabels.map(() => "---").join(" | ")} |`,
  ];
  for (let r = 0; r < sheet.rowCount; r++) {
    const rowLabel = `**${sheet.rowIndex + r + 1}**`;
    const rowCells = data[r].map((cell) => formatCellForMarkdown(cell));
    rows.push(`| ${rowLabel} | ${rowCells.join(" | ")} |`);
  }

  return rows.join("\n");
}

export function formatSheetAsMarkdown(sheet: SheetSnapshot): string {
  return formatSheetDataAsMarkdown(
    sheet,
    sheet.formulas.map((row, rowIndex) =>
      row.map((formula, columnIndex) => {
        if (typeof formula === "string" && formula.startsWith("=")) {
          return `${formula} [value: ${sheet.values[rowIndex][columnIndex] ?? ""}]`;
        } else {
          return sheet.values[rowIndex][columnIndex];
        }
      })
    )
  );
}

function formatCellForMarkdown(cell: unknown): string {
  return String(cell ?? "")
    .replace(/\{/g, "\\u007B")
    .replace(/\}/g, "\\u007D")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, "\\n");
}
