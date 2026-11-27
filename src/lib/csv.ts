type CsvValue = string | number;

export function stringifyCsv(rows: ReadonlyArray<ReadonlyArray<CsvValue>>): string {
  const lines = rows.map((row) =>
    row
      .map((value) => {
        let text = String(value);
        if (/^[\u0000-\u0020]*[=+\-@]/.test(text)) text = `'${text}`;
        return `"${text.replace(/"/g, '""')}"`;
      })
      .join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}
