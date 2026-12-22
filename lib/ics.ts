/** RFC 5545 compliant ICS calendar export generator (meetings, leave, holidays, deadlines). */

export type CalendarEvent = {
  uid: string;
  title: string;
  description?: string;
  location?: string;
  startsAt: string; // ISO date or timestamp
  endsAt?: string;
  allDay?: boolean;
};

function escIcs(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function toIcsTimestamp(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function toIcsDate(isoDate: string): string {
  return isoDate.slice(0, 10).replace(/-/g, "");
}

function nextIsoDate(isoDate: string): string {
  const d = new Date(isoDate.slice(0, 10) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return toIcsDate(d.toISOString());
}

export function buildIcsCalendar(events: CalendarEvent[], calendarName = "TechbyHIT One Calendar"): string {
  const nowStamp = toIcsTimestamp(new Date().toISOString());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TechbyHIT Private Limited//TechbyHIT One EMS//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escIcs(calendarName)}`,
    "X-WR-TIMEZONE:Asia/Kolkata",
  ];

  for (const ev of events) {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${escIcs(ev.uid)}@techbyhit.com`);
    lines.push(`DTSTAMP:${nowStamp}`);
    if (ev.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${toIcsDate(ev.startsAt)}`);
      lines.push(`DTEND;VALUE=DATE:${ev.endsAt ? nextIsoDate(ev.endsAt) : nextIsoDate(ev.startsAt)}`);
    } else {
      lines.push(`DTSTART:${toIcsTimestamp(ev.startsAt)}`);
      const endIso = ev.endsAt || new Date(Date.parse(ev.startsAt) + 3600_000).toISOString();
      lines.push(`DTEND:${toIcsTimestamp(endIso)}`);
    }
    lines.push(`SUMMARY:${escIcs(ev.title)}`);
    if (ev.description) lines.push(`DESCRIPTION:${escIcs(ev.description)}`);
    if (ev.location) lines.push(`LOCATION:${escIcs(ev.location)}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
