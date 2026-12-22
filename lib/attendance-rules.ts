import { toCsv } from "./validation";

export type ShiftRule = {
  name: string;
  startTime: string; // "HH:MM" IST
  endTime: string; // "HH:MM" IST
  graceMinutes: number;
  breakMinutes: number;
  weeklyOffDays: number[]; // 0=Sun..6=Sat
};

export type AttendanceSessionRow = {
  id: string;
  employee_id: string;
  work_mode: string;
  started_at: string;
  ended_at: string | null;
  breaks?: { started_at: string; ended_at: string | null }[];
};

export type DailySummary = {
  employeeId: string;
  date: string; // YYYY-MM-DD IST
  firstCheckInIst: string;
  lastCheckOutIst: string;
  netMinutes: number;
  breakMinutes: number;
  status: "Present" | "Late" | "Early Departure" | "Late & Early" | "Half Day" | "Holiday" | "Weekly Off" | "Open Session";
  lateMinutes: number;
  earlyDepartureMinutes: number;
  overtimeMinutes: number;
  workModes: string[];
};

export const DEFAULT_SHIFT: ShiftRule = {
  name: "General Shift (IST)",
  startTime: "09:30",
  endTime: "18:30",
  graceMinutes: 15,
  breakMinutes: 60,
  weeklyOffDays: [0],
};

function parseHHMM(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function istDateString(ts: number | string | Date): string {
  return new Date(ts).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function istMinutesOfDay(ts: number | string | Date): number {
  const formatted = new Date(ts).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return parseHHMM(formatted);
}

export function istTimeLabel(ts: number | string | Date): string {
  return new Date(ts).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function overlapMs(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

export function computeSessionBreakAndNetMs(session: AttendanceSessionRow, nowMs: number, dayLo = -Infinity, dayHi = Infinity) {
  const s = Date.parse(session.started_at);
  const e = session.ended_at ? Date.parse(session.ended_at) : nowMs;
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return { netMs: 0, breakMs: 0 };
  const gross = overlapMs(s, e, dayLo, dayHi);
  const breakMs = (session.breaks || []).reduce((acc, b) => {
    const bs = Date.parse(b.started_at);
    const be = b.ended_at ? Date.parse(b.ended_at) : nowMs;
    if (!Number.isFinite(bs) || !Number.isFinite(be) || be < bs) return acc;
    return acc + overlapMs(bs, be, Math.max(s, dayLo), Math.min(e, dayHi));
  }, 0);
  return { netMs: Math.max(0, gross - breakMs), breakMs };
}

export function summarizeDailyAttendance(
  sessions: AttendanceSessionRow[],
  shift: ShiftRule = DEFAULT_SHIFT,
  holidays: Set<string> = new Set(),
  now: Date = new Date()
): DailySummary[] {
  const groups = new Map<string, AttendanceSessionRow[]>();
  const nowMs = now.getTime();

  for (const s of sessions) {
    const day = istDateString(s.started_at);
    const key = `${s.employee_id}|${day}`;
    const list = groups.get(key) ?? [];
    list.push(s);
    groups.set(key, list);
  }

  const shiftStart = parseHHMM(shift.startTime);
  const shiftEnd = parseHHMM(shift.endTime);
  const expectedNetMinutes = Math.max(60, shiftEnd - shiftStart - shift.breakMinutes);

  const summaries: DailySummary[] = [];
  for (const [key, list] of groups) {
    const [employeeId, date] = key.split("|");
    const dayStartMs = Date.parse(`${date}T00:00:00+05:30`);
    const dayEndMs = dayStartMs + 86_400_000;
    const sorted = list.slice().sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));

    let netMs = 0;
    let breakMs = 0;
    const modes = new Set<string>();
    let hasOpen = false;
    for (const s of sorted) {
      const r = computeSessionBreakAndNetMs(s, nowMs, dayStartMs, dayEndMs);
      netMs += r.netMs;
      breakMs += r.breakMs;
      modes.add(s.work_mode);
      if (!s.ended_at) hasOpen = true;
    }

    const firstStart = sorted[0].started_at;
    const lastEnded = sorted.filter((s) => s.ended_at).at(-1)?.ended_at ?? null;
    const firstMin = istMinutesOfDay(firstStart);
    const lastMin = lastEnded ? istMinutesOfDay(lastEnded) : null;
    const netMinutes = Math.floor(netMs / 60_000);
    const breakMinutes = Math.floor(breakMs / 60_000);

    const lateMinutes = Math.max(0, firstMin - (shiftStart + shift.graceMinutes));
    const earlyDepartureMinutes = lastMin !== null && !hasOpen ? Math.max(0, shiftEnd - lastMin) : 0;
    const overtimeMinutes = Math.max(0, netMinutes - expectedNetMinutes);

    const dayOfWeek = new Date(`${date}T12:00:00+05:30`).getUTCDay();
    let status: DailySummary["status"] = "Present";
    if (holidays.has(date)) status = "Holiday";
    else if (shift.weeklyOffDays.includes(dayOfWeek)) status = "Weekly Off";
    else if (hasOpen) status = "Open Session";
    else if (netMinutes > 0 && netMinutes < expectedNetMinutes * 0.55) status = "Half Day";
    else if (lateMinutes > 0 && earlyDepartureMinutes > 0) status = "Late & Early";
    else if (lateMinutes > 0) status = "Late";
    else if (earlyDepartureMinutes > 0) status = "Early Departure";

    summaries.push({
      employeeId,
      date,
      firstCheckInIst: istTimeLabel(firstStart),
      lastCheckOutIst: lastEnded ? istTimeLabel(lastEnded) : "—",
      netMinutes,
      breakMinutes,
      status,
      lateMinutes,
      earlyDepartureMinutes,
      overtimeMinutes,
      workModes: [...modes].sort(),
    });
  }

  return summaries.sort((a, b) => b.date.localeCompare(a.date) || a.employeeId.localeCompare(b.employeeId));
}

export function attendanceSummariesToCsv(rows: DailySummary[]): string {
  return toCsv(
    ["Employee ID", "Date (IST)", "First Check-in", "Last Check-out", "Break (min)", "Net (min)", "Late (min)", "Early (min)", "Overtime (min)", "Work Mode", "Status"],
    rows.map((r) => [
      r.employeeId,
      r.date,
      r.firstCheckInIst,
      r.lastCheckOutIst,
      r.breakMinutes,
      r.netMinutes,
      r.lateMinutes,
      r.earlyDepartureMinutes,
      r.overtimeMinutes,
      r.workModes.join(" / "),
      r.status,
    ])
  );
}

/** Generate XML-based Excel workbook (.xls / SpreadsheetML) — opens cleanly in Excel, LibreOffice & Google Sheets with zero extra dependencies. */
function escXml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function attendanceSummariesToSpreadsheetXml(rows: DailySummary[]): string {
  const headers = ["Employee ID", "Date (IST)", "First Check-in", "Last Check-out", "Break (min)", "Net (min)", "Late (min)", "Early (min)", "Overtime (min)", "Work Mode", "Status"];
  const headerXml = "<Row>" + headers.map((h) => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${escXml(h)}</Data></Cell>`).join("") + "</Row>";
  const bodyXml = rows
    .map(
      (r) =>
        "<Row>" +
        [
          { v: r.employeeId, t: "String" },
          { v: r.date, t: "String" },
          { v: r.firstCheckInIst, t: "String" },
          { v: r.lastCheckOutIst, t: "String" },
          { v: r.breakMinutes, t: "Number" },
          { v: r.netMinutes, t: "Number" },
          { v: r.lateMinutes, t: "Number" },
          { v: r.earlyDepartureMinutes, t: "Number" },
          { v: r.overtimeMinutes, t: "Number" },
          { v: r.workModes.join(" / "), t: "String" },
          { v: r.status, t: "String" },
        ]
          .map((c) => {
            const val = c.t === "String" && /^[=+\-@\t\r]/.test(String(c.v)) ? "'" + c.v : c.v;
            return `<Cell><Data ss:Type="${c.t}">${escXml(val)}</Data></Cell>`;
          })
          .join("") +
        "</Row>"
    )
    .join("");

  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="hdr"><Font ss:Bold="1"/><Interior ss:Color="#EDF4FF" ss:Pattern="Solid"/></Style></Styles>
<Worksheet ss:Name="Attendance"><Table>${headerXml}${bodyXml}</Table></Worksheet>
</Workbook>`;
}
