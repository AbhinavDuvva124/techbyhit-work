import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('.') && !/\.[a-z]+$/i.test(spec)) return next(spec + '.ts', ctx);
    return next(spec, ctx);
  },
});

const { checkRateLimit, resetRateLimitsForTest } = await import('../lib/rate-limit.ts');
const { isUuid, isIsoDate, isEmail, isSafeHttpUrl, isAllowedAttachment, csvCell, toCsv, isSafeFilename, publicOrigin, isSameOrigin } = await import('../lib/validation.ts');
const { resolveSupabaseUrl } = await import('../lib/supabase-config.ts');
const { summarizeDailyAttendance, attendanceSummariesToCsv, attendanceSummariesToSpreadsheetXml, DEFAULT_SHIFT } = await import('../lib/attendance-rules.ts');
const { buildIcsCalendar } = await import('../lib/ics.ts');
const { sendCorporateMail, isMailProviderConfigured, isMarketingDeliveryAllowed, allowedSenders } = await import('../lib/email-service.ts');
const { backupPayload, checksum, validateRecoverySnapshot } = await import('../lib/backup.ts');

test('rate limiter enforces window, blocks bursts, and resets cleanly after expiry', () => {
  resetRateLimitsForTest();
  const base = 1_700_000_000_000;
  for (let i = 0; i < 3; i++) {
    assert.equal(checkRateLimit({ key: 'login:ip:u', limit: 3, windowMs: 10_000, blockMs: 30_000, now: base + i }).allowed, true);
  }
  const blocked = checkRateLimit({ key: 'login:ip:u', limit: 3, windowMs: 10_000, blockMs: 30_000, now: base + 10 });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 29);
  assert.equal(checkRateLimit({ key: 'login:ip:u', limit: 3, windowMs: 10_000, blockMs: 30_000, now: base + 40_000 }).allowed, true);
});

test('validation rejects malformed UUIDs, invalid calendar dates, dangerous URLs and blocked attachment extensions', () => {
  assert.equal(isUuid('12345678-1234-4234-8234-123456789012'), true);
  assert.equal(isUuid('not-a-uuid'), false);
  assert.equal(isIsoDate('2026-12-22'), true);
  assert.equal(isIsoDate('2026-02-31'), false);
  assert.equal(isEmail('hr@techbyhit.com'), true);
  assert.equal(isEmail('bad email@x'), false);
  assert.equal(isSafeHttpUrl('https://meet.google.com/abc'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedAttachment('report.pdf', 'application/pdf', 2048), true);
  assert.equal(isAllowedAttachment('evil.html', 'text/html', 100), false);
  assert.equal(isAllowedAttachment('payload.svg', 'image/svg+xml', 100), false);
  assert.equal(isAllowedAttachment('huge.pdf', 'application/pdf', 20 * 1024 * 1024), false);
  assert.equal(isSafeFilename('../../etc/passwd'), '.._.._etc_passwd'.replace(/^\.+/, ''));
});

test('CSV export neutralizes spreadsheet formula injection cleanly', () => {
  assert.equal(csvCell('=SUM(A1)'), '"\'=SUM(A1)"');
  assert.equal(csvCell('+cmd'), '"\'+cmd"');
  assert.equal(csvCell('@alert'), '"\'@alert"');
  assert.equal(csvCell('Normal "quoted"'), '"Normal ""quoted"""');
  assert.match(toCsv(['A'], [['=1+1']]), /"'=1\+1"/);
});

test('environment config keeps staging fail-closed and gates production explicitly', () => {
  assert.equal(resolveSupabaseUrl({}), 'https://fbjbieargezrbcndqgym.supabase.co');
  assert.throws(() => resolveSupabaseUrl({ EMS_SUPABASE_URL: 'https://otherprod.supabase.co' }), /dedicated/);
  assert.throws(() => resolveSupabaseUrl({ EMS_ENVIRONMENT: 'production', EMS_SUPABASE_URL: 'https://prodproj.supabase.co' }), /EMS_PRODUCTION_CONFIRMED/);
  assert.throws(() => resolveSupabaseUrl({ EMS_ENVIRONMENT: 'production', EMS_PRODUCTION_CONFIRMED: 'true', EMS_SUPABASE_URL: 'https://fbjbieargezrbcndqgym.supabase.co' }), /staging/);
  assert.equal(resolveSupabaseUrl({ EMS_ENVIRONMENT: 'production', EMS_PRODUCTION_CONFIRMED: 'true', EMS_SUPABASE_URL: 'https://prodproj.supabase.co' }), 'https://prodproj.supabase.co');
});

test('attendance IST rules compute late, break deduction, overtime and export CSV & Excel XML', () => {
  // 2026-12-22 is a Tuesday. 04:30 UTC = 10:00 IST (30 min after 09:30 shift, 15 min past 15m grace)
  // 14:30 UTC = 20:00 IST (10h span - 1h break = 9h = 540 min net -> 60 min overtime over 480 min expected)
  const sessions = [{
    id: 's1',
    employee_id: 'TBH-EMP-001',
    work_mode: 'Office',
    started_at: '2026-12-22T04:30:00Z',
    ended_at: '2026-12-22T14:30:00Z',
    breaks: [{ started_at: '2026-12-22T07:30:00Z', ended_at: '2026-12-22T08:30:00Z' }],
  }];
  const [summary] = summarizeDailyAttendance(sessions, DEFAULT_SHIFT, new Set(), new Date('2026-12-22T15:00:00Z'));
  assert.equal(summary.date, '2026-12-22');
  assert.equal(summary.breakMinutes, 60);
  assert.equal(summary.netMinutes, 540);
  assert.equal(summary.lateMinutes, 15);
  assert.equal(summary.overtimeMinutes, 60);
  assert.equal(summary.status, 'Late');
  assert.match(attendanceSummariesToCsv([summary]), /TBH-EMP-001/);
  const xls = attendanceSummariesToSpreadsheetXml([summary]);
  assert.match(xls, /<Workbook/);
  assert.match(xls, /TBH-EMP-001/);
});

test('ICS calendar generator outputs valid RFC 5545 VCALENDAR with escaping', () => {
  const ics = buildIcsCalendar([{
    uid: 'mtg-1',
    title: 'Sprint Sync, Q4',
    description: 'Line 1\nLine 2; details',
    location: 'https://meet.example.test',
    startsAt: '2026-12-23T04:30:00Z',
    endsAt: '2026-12-23T05:30:00Z',
  }]);
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /UID:mtg-1@techbyhit\.com/);
  assert.match(ics, /SUMMARY:Sprint Sync\\, Q4/);
  assert.match(ics, /END:VCALENDAR/);
});

test('corporate mail & marketing fail closed in staging and never fake delivery', async () => {
  assert.equal(isMailProviderConfigured({}), false);
  assert.equal(isMarketingDeliveryAllowed({ EMS_ENVIRONMENT: 'staging' }), false);
  assert.ok(allowedSenders({}).includes('hr@techbyhit.com'));
  const unauth = await sendCorporateMail({ from: 'spoof@other.com', to: ['a@example.test'], subject: 'Hi', text: 'Test' }, {});
  assert.equal(unauth.ok, false);
  assert.equal(unauth.status, 'Blocked');
  const blocked = await sendCorporateMail({ from: 'hr@techbyhit.com', to: ['a@example.test'], subject: 'Hi', text: 'Test' }, { EMS_ENVIRONMENT: 'staging' });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 'Blocked');
});

test('backup v2 relational snapshots validate checksum and report table counts for isolated recovery', async () => {
  const baseResults = [
    { results: [{ revision: 9, payload: JSON.stringify({ company: 'TechbyHIT', employees: [{ id: 'E1' }] }) }] },
    { results: [{ email: 'a@techbyhit.com', role: 'Employee' }] },
    { results: [] },
    { results: [{ actor: 'a@techbyhit.com', action: 'test', time: '2026-12-22T00:00:00Z' }] },
  ];
  const relational = { attendanceSessions: [{ id: 's1' }, { id: 's2' }], tasks: [{ id: 't1' }] };
  const payload = backupPayload(baseResults, '2026-12-22T00:00:00Z', 'Manual', relational);
  assert.equal(payload.formatVersion, 2);
  const text = JSON.stringify(payload);
  const sha = await checksum(text);
  const okReport = await validateRecoverySnapshot(text, sha);
  assert.equal(okReport.ok, true);
  assert.equal(okReport.revision, 9);
  assert.equal(okReport.employeeCount, 1);
  assert.equal(okReport.relationalCounts.attendanceSessions, 2);
  assert.equal(okReport.relationalCounts.tasks, 1);
  const badReport = await validateRecoverySnapshot(text + ' ', sha);
  assert.equal(badReport.ok, false);
});

test('publicOrigin and isSameOrigin enforce EMS_PUBLIC_BASE_URL behind reverse proxies', () => {
  const prev = process.env.EMS_PUBLIC_BASE_URL;
  try {
    process.env.EMS_PUBLIC_BASE_URL = 'https://work.techbyhit.com';
    const proxiedReq = new Request('http://127.0.0.1:3000/api/auth', {
      method: 'POST',
      headers: { Origin: 'https://work.techbyhit.com', 'X-Forwarded-Host': 'evil.example' },
    });
    assert.equal(publicOrigin(proxiedReq), 'https://work.techbyhit.com');
    assert.equal(isSameOrigin(proxiedReq), true);
    const evilReq = new Request('http://127.0.0.1:3000/api/auth', {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(isSameOrigin(evilReq), false);
    process.env.EMS_PUBLIC_BASE_URL = 'http://insecure.example';
    assert.throws(() => publicOrigin(proxiedReq), /HTTPS/);
    assert.equal(isSameOrigin(proxiedReq), false);
  } finally {
    if (prev === undefined) delete process.env.EMS_PUBLIC_BASE_URL;
    else process.env.EMS_PUBLIC_BASE_URL = prev;
  }
});
