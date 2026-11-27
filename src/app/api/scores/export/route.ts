import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { db } from "@/db";
import { gameRecords } from "@/db/schema";
import { stringifyCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";
const MAX_CSV_BYTES = 10 * 1024 * 1024;
const CSV_FILE_NAME = "dino-jump-records.csv";

class CsvTooLargeError extends Error {}

async function readCsvBody(request: NextRequest): Promise<Uint8Array> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    byteLength += value.byteLength;
    if (byteLength > MAX_CSV_BYTES) {
      await reader.cancel();
      throw new CsvTooLargeError();
    }
    chunks.push(value);
  }

  const body = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
function fmtTime(d: Date): string {
  return d.toISOString().slice(11, 19);
}

// GET /api/scores/export — download and save all current game records.
export async function GET(_req: NextRequest) {
  try {
    const all = await db.select().from(gameRecords).orderBy(desc(gameRecords.createdAt));

    const headers = [
      "Game ID",
      "Record #",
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
    const rows = all.map((r) => {
      const playedAt = new Date(r.createdAt);
      return [
        r.gameId,
        r.id,
        r.playerName,
        r.contactNumber ?? "",
        r.email ?? "",
        r.score,
        r.jumps,
        r.obstaclesDodged,
        Math.round(r.durationMs / 100) / 10,
        r.topSpeed,
        fmtDate(playedAt),
        fmtTime(playedAt),
      ];
    });
    const content = stringifyCsv([headers, ...rows]);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const filename = `dino-jump-records-${stamp}.csv`;
    const body = new TextEncoder().encode(content);
    await writeFile(join(process.cwd(), CSV_FILE_NAME), body);
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(body.byteLength),
        "X-Record-Count": String(all.length),
      },
    });
  } catch (err) {
    console.error("GET /api/scores/export failed:", err);
    return NextResponse.json(
      { ok: false, error: "Could not generate CSV file." },
      { status: 500 },
    );
  }
}

// POST /api/scores/export — save the browser's offline CSV in the project root.
// The filename is fixed to prevent path traversal.
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  let sameOrigin = false;
  try {
    const originUrl = new URL(origin ?? "");
    sameOrigin =
      originUrl.host.toLowerCase() === request.headers.get("host")?.toLowerCase() &&
      originUrl.protocol === request.nextUrl.protocol;
  } catch {
    sameOrigin = false;
  }
  if (!sameOrigin) {
    return NextResponse.json({ ok: false, error: "Same-origin request required." }, { status: 403 });
  }
  if (!request.headers.get("content-type")?.startsWith("text/csv")) {
    return NextResponse.json({ ok: false, error: "CSV content is required." }, { status: 415 });
  }

  try {
    const body = await readCsvBody(request);
    const csv = new TextDecoder("utf-8", { fatal: true }).decode(body);
    const header = csv.split(/\r?\n/, 1)[0].replace(/^\uFEFF/, "");
    if (
      !header.includes('"Game ID"') ||
      !header.includes('"Player Name"') ||
      !header.includes('"Contact Number"') ||
      !header.includes('"Email"')
    ) {
      return NextResponse.json({ ok: false, error: "CSV headers are invalid." }, { status: 400 });
    }

    await writeFile(join(process.cwd(), CSV_FILE_NAME), body);
    return NextResponse.json({ ok: true, file: CSV_FILE_NAME });
  } catch (err) {
    if (err instanceof CsvTooLargeError) {
      return NextResponse.json({ ok: false, error: "CSV file exceeds the 10 MB limit." }, { status: 413 });
    }
    console.error("POST /api/scores/export failed:", err);
    return NextResponse.json({ ok: false, error: "Could not save CSV in the game folder." }, { status: 500 });
  }
}
