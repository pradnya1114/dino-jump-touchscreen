"use client";

import { stringifyCsv } from "./csv";
import type { KioskRecord } from "./local-store";

// ---------------------------------------------------------------------------
// CSV export, built entirely in the browser from the records stored on this
// device — so key 1 works with no connection.
// ---------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, "0");

function dateOf(isoTime: string): string {
  const d = new Date(isoTime);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function timeOf(isoTime: string): string {
  const d = new Date(isoTime);
  if (Number.isNaN(d.getTime())) return "";
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

const byTime = (a: KioskRecord, b: KioskRecord) =>
  a.playedAt < b.playedAt ? -1 : a.playedAt > b.playedAt ? 1 : 0;

export interface ExportInfo {
  fileName: string;
  records: number;
  folderSaved: boolean;
  folderError: string | null;
}

interface CsvData {
  csv: string;
  records: number;
}

export function downloadCsvBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function createRecordsCsv(records: KioskRecord[]): CsvData {
  const liveRecords = records.filter((r) => !r.archived);
  const ordered = [...liveRecords].sort((a, b) => byTime(b, a));
  const headers = [
    "Game ID",
    "Player Name",
    "Contact Number",
    "Email",
    "Score",
    "Jumps",
    "Obstacles Dodged",
    "Duration (s)",
    "Top Speed",
    "Date",
    "Time",
  ];
  const rows = ordered.map((r) => [
    r.gameId,
    r.playerName,
    r.contactNumber ?? "",
    r.email ?? "",
    r.score,
    r.jumps,
    r.obstaclesDodged,
    Math.round(r.durationMs / 100) / 10,
    r.topSpeed,
    dateOf(r.playedAt),
    timeOf(r.playedAt),
  ]);
  return { csv: stringifyCsv([headers, ...rows]), records: liveRecords.length };
}

async function saveCsvToGameFolder(csv: string): Promise<Pick<ExportInfo, "folderSaved" | "folderError">> {
  try {
    const response = await fetch("/api/scores/export", {
      method: "POST",
      headers: { "Content-Type": "text/csv; charset=utf-8" },
      body: csv,
      cache: "no-store",
    });
    const result = (await response.json().catch(() => null)) as
      | { ok?: boolean; error?: string }
      | null;
    if (!response.ok || !result?.ok) {
      return {
        folderSaved: false,
        folderError: result?.error ?? `Local server answered ${response.status}`,
      };
    }
    return { folderSaved: true, folderError: null };
  } catch (error) {
    return {
      folderSaved: false,
      folderError: error instanceof Error ? error.message : "Could not reach the local game server.",
    };
  }
}

export async function saveRecordsCsvToGameFolder(
  records: KioskRecord[],
): Promise<Pick<ExportInfo, "folderSaved" | "folderError">> {
  return saveCsvToGameFolder(createRecordsCsv(records).csv);
}

/** Builds one CSV with every current game, downloads it, and saves a local copy. */
export async function downloadRecordsCsv(records: KioskRecord[]): Promise<ExportInfo> {
  const { csv, records: liveCount } = createRecordsCsv(records);
  const now = new Date();
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const fileName = `dino-jump-records-${stamp}.csv`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  downloadCsvBlob(blob, fileName);

  const folderSave = await saveCsvToGameFolder(csv);
  return {
    fileName,
    records: liveCount,
    ...folderSave,
  };
}
