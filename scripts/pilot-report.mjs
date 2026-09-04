// What the pilot users actually did, and what broke.
//
// WHY THIS EXISTS. The application records everything worth knowing — every run
// start, completion, failure with its problem code, every login allowed and
// denied, daily counts against each workspace's limit — and surfaces none of
// it. There is no admin page (MODULE_ADMIN is false in production, and that
// module is for the FIRM's own admin work, not for watching the service), and
// the only operations endpoint is a POST that provisions accounts. Answering
// "how is Emeka getting on, and is anything failing?" meant an SSH session and
// hand-written SQL, which is not monitoring — it is archaeology.
//
// This is deliberately a READ-ONLY SCRIPT rather than a web dashboard. A
// dashboard needs an auth story of its own, and usage data across workspaces is
// exactly the thing not to put behind a half-considered one. A script run by
// whoever already holds the database credential adds no attack surface.
//
// There is no node on the VPS host, so run it inside the app container, which
// has node and DATABASE_URL:
//
//   docker cp scripts/pilot-report.mjs <app>:/app/pilot-report.mjs
//   docker exec <app> sh -lc 'cd /app && node pilot-report.mjs'
//
// Optional: --days N (default 14), --workspace <slug>.

import pg from "pg";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const days = Number(arg("days", 14));
const workspace = arg("workspace", null);

const db = new pg.Client({
  connectionString: process.env.DATABASE_URL || (() => { throw new Error("DATABASE_URL required"); })(),
  application_name: "pilot-report",
});
await db.connect();

const scope = workspace ? `and w.slug = $2` : "";
const params = workspace ? [days, workspace] : [days];
const rule = (t) => `\n${t}\n${"─".repeat(t.length)}`;
const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : "—");

try {
  // ---- Who exists, and are they able to use it at all.
  console.log(rule("Accounts"));
  const users = await db.query(
    `select u.username, u.display_name, u.role, u.status,
            w.slug, w.status as ws_status, w.daily_research_limit, w.trial_ends_at
       from pilot_users u join pilot_workspaces w on w.id = u.workspace_id
      where true ${workspace ? "and w.slug = $1" : ""}
      order by u.status, u.created_at`,
    workspace ? [workspace] : [],
  );
  for (const u of users.rows) {
    const trial = u.trial_ends_at ? ` · trial ends ${new Date(u.trial_ends_at).toISOString().slice(0, 10)}` : "";
    // A suspended user or an ended workspace cannot log in. Saying so here
    // stops "it doesn't work for me" turning into a debugging session.
    const blocked = u.status !== "active" || !["trial", "active"].includes(u.ws_status) ? "  ← CANNOT SIGN IN" : "";
    console.log(`  ${u.username.padEnd(26)} ${u.status.padEnd(10)} ${u.slug} (${u.ws_status}) ${u.daily_research_limit}/day${trial}${blocked}`);
  }

  // ---- Usage against the limit, which is the number that decides whether the
  // pilot is being used at all or is quietly hitting a ceiling.
  console.log(rule(`Runs per day (last ${days})`));
  const usage = await db.query(
    `select d.usage_date, w.slug, d.research_runs, w.daily_research_limit, d.last_activity_at
       from pilot_usage_daily d join pilot_workspaces w on w.id = d.workspace_id
      where d.usage_date >= current_date - $1::int ${scope}
      order by d.usage_date desc, w.slug`,
    params,
  );
  if (usage.rows.length === 0) console.log("  (no runs in this window)");
  for (const r of usage.rows) {
    const at = r.research_runs >= r.daily_research_limit ? "  ← HIT THE DAILY LIMIT" : "";
    console.log(`  ${r.usage_date.toISOString().slice(0, 10)}  ${r.slug.padEnd(18)} ${String(r.research_runs).padStart(3)}/${r.daily_research_limit}${at}`);
  }

  // ---- Did the runs finish. A started-but-never-completed run is the shape a
  // crash makes, and it is invisible in a plain event count.
  console.log(rule(`Research outcomes (last ${days})`));
  const outcomes = await db.query(
    `select e.event_type, e.outcome, count(*)::int n
       from pilot_audit_events e join pilot_workspaces w on w.id = e.workspace_id
      where e.created_at >= now() - ($1::int * interval '1 day') ${scope}
      group by 1,2 order by 1,2`,
    params,
  );
  const get = (t, o) => outcomes.rows.find((r) => r.event_type === t && r.outcome === o)?.n ?? 0;
  // `continued` is a STAGE OF a run, not another run: a single research run
  // emits started, then continued when it resumes on cached evidence, then
  // completed. Adding started+continued double-counts every run and invented 12
  // phantom "unaccounted" ones on the first run of this report.
  const started = get("research.run", "started");
  const done = get("research.run", "completed");
  const failed = get("research.run", "failed");
  console.log(`  runs started    ${String(started).padStart(4)}`);
  console.log(`  completed       ${String(done).padStart(4)}   ${pct(done, started)}`);
  console.log(`  failed          ${String(failed).padStart(4)}   ${pct(failed, started)}`);
  const unaccounted = started - done - failed;
  if (unaccounted > 0) {
    // Neither completed nor failed: the process died, or the user closed the
    // tab. Worth seeing, because it is the one outcome nothing else reports.
    console.log(`  unaccounted     ${String(unaccounted).padStart(4)}   ← started but never finished either way`);
  }
  console.log(`  alignments      ${String(get("research.alignment", "started")).padStart(4)} started, ` +
              `${get("research.alignment", "completed")} completed, ${get("research.alignment", "failed")} failed`);
  const limited = get("research.run", "daily_limit");
  if (limited > 0) console.log(`  refused on limit ${String(limited).padStart(3)}   ← raise daily_research_limit if this is routine`);

  // ---- What actually broke, by cause. The problem code is the thing that says
  // whether it is our bug, their network, or an unpaid bill.
  console.log(rule(`Failures by cause (last ${days})`));
  const failures = await db.query(
    `select coalesce(e.metadata->>'code', '(no code)') as code, count(*)::int n,
            max(e.created_at) as latest
       from pilot_audit_events e join pilot_workspaces w on w.id = e.workspace_id
      where e.outcome = 'failed' and e.created_at >= now() - ($1::int * interval '1 day') ${scope}
      group by 1 order by n desc`,
    params,
  );
  if (failures.rows.length === 0) console.log("  (none)");
  for (const f of failures.rows) {
    console.log(`  ${f.code.padEnd(22)} ${String(f.n).padStart(3)}   last ${new Date(f.latest).toISOString().replace("T", " ").slice(0, 16)}`);
  }

  // ---- A run that finishes with nothing to say. It completed, so no failure
  // is recorded anywhere, and the user still got no answer — the one bad
  // outcome the success count hides.
  console.log(rule(`Completed runs that produced no findings (last ${days})`));
  const empty = await db.query(
    `select e.created_at, u.username,
            (e.metadata->>'sources')::int as sources,
            (e.metadata->>'durationMs')::int as ms
       from pilot_audit_events e
       left join pilot_users u on u.id = e.user_id
       join pilot_workspaces w on w.id = e.workspace_id
      where e.event_type = 'research.run' and e.outcome = 'completed'
        and coalesce((e.metadata->>'findings')::int, 0) = 0
        and e.created_at >= now() - ($1::int * interval '1 day') ${scope}
      order by e.created_at desc limit 10`,
    params,
  );
  if (empty.rows.length === 0) console.log("  (none — every completed run produced findings)");
  for (const r of empty.rows) {
    console.log(`  ${new Date(r.created_at).toISOString().replace("T", " ").slice(0, 16)}  ${(r.username ?? "—").padEnd(16)} ` +
                `${r.sources ?? "?"} sources, 0 findings, ${Math.round((r.ms ?? 0) / 1000)}s`);
  }

  // ---- Sign-in trouble. Repeated denials are either a forgotten password or
  // somebody trying doors, and both are worth seeing early.
  console.log(rule(`Sign-in (last ${days})`));
  const allowed = get("auth.login", "allowed");
  const denied = get("auth.login", "denied");
  console.log(`  allowed ${allowed}   denied ${denied}${denied > allowed ? "   ← more failures than successes" : ""}`);

  // Network observations are deliberately separate from the append-only audit
  // ledger so their 90-day deletion guarantee can be enforced. Geo fields are
  // nullable: the direct Traefik deployment records the validated IP without
  // sending it to a third-party location service.
  console.log(rule(`Successful sign-in observations (last ${Math.min(days, 90)} days, UTC)`));
  const observations = await db.query(
    `select o.created_at, u.username, host(o.ip_address) as ip_address,
            o.country_code, o.region, o.city, o.browser, o.operating_system, o.device_class
       from pilot_login_observations o
       join pilot_users u on u.id = o.user_id
       join pilot_workspaces w on w.id = o.workspace_id
      where o.created_at >= now() - (least($1::int, 90) * interval '1 day') ${scope}
      order by o.created_at desc limit 20`,
    params,
  );
  if (observations.rows.length === 0) console.log("  (none recorded since IP logging was enabled)");
  for (const o of observations.rows) {
    const place = [o.city, o.region, o.country_code].filter(Boolean).join(", ") || "location not supplied by edge";
    console.log(`  ${new Date(o.created_at).toISOString().replace("T", " ").slice(0, 16)}  ${o.username.padEnd(16)} ${o.ip_address.padEnd(39)} ${place} · ${o.browser}/${o.operating_system} (${o.device_class})`);
  }

  // ---- The last few things that happened, so "is it live and being used?" is
  // one glance rather than an inference from counts.
  console.log(rule("Most recent activity"));
  const recent = await db.query(
    `select e.created_at, u.username, e.event_type, e.outcome, e.metadata
       from pilot_audit_events e
       left join pilot_users u on u.id = e.user_id
       join pilot_workspaces w on w.id = e.workspace_id
      where true ${workspace ? "and w.slug = $1" : ""}
      order by e.created_at desc limit 12`,
    workspace ? [workspace] : [],
  );
  if (recent.rows.length === 0) console.log("  (nothing recorded)");
  for (const r of recent.rows) {
    const meta = r.metadata && Object.keys(r.metadata).length
      ? "  " + Object.entries(r.metadata).map(([k, v]) => `${k}=${v}`).join(" ")
      : "";
    console.log(`  ${new Date(r.created_at).toISOString().replace("T", " ").slice(0, 16)}  ${(r.username ?? "—").padEnd(16)} ${r.event_type}.${r.outcome}${meta}`);
  }
  console.log();
} finally {
  await db.end();
}
