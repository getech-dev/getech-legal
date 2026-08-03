'use client'

import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Circle,
  Globe,
  Mail,
  MessageCircle,
  Search,
  ShieldAlert,
} from 'lucide-react'
import type { Convo, Engine, Lane, Pile } from './data'
import {
  billing,
  chasing,
  clients,
  compare,
  conflict,
  convos,
  counselChips,
  draftsList,
  facts,
  findings,
  firm,
  handled,
  impact,
  intake,
  knowledge,
  documents,
  matter,
  money,
  passes,
  performance,
  piles,
  portal,
  queue,
  registers,
  run,
  team,
  teamAttention,
  thread,
  week,
} from './data'

// CSS-driven entrance. Resting state is visible; the animation only decorates.
const rise = (i: number, cls = '') => ({
  className: cls ? `${cls} lw-rise` : 'lw-rise',
  style: { animationDelay: `${Math.min(i, 12) * 0.045}s` },
})

const bar = (value: number) => ({ '--w': value }) as CSSProperties

const engineLane: Record<Engine, Lane> = { admin: 'ops', legal: 'legal' }

function Chip({ lane }: { lane: Lane }) {
  return (
    <span className={`lw-chip ${lane}`}>
      <i />
      {lane === 'legal' ? 'Legal' : lane === 'ops' ? 'Ops' : 'You'}
    </span>
  )
}

type ScreenProps = {
  go: (id: string) => void
  notify: (m: string) => void
  engine: Engine
  ask?: () => void
}

/* ------------------------------------------------------------------ Today */

export function Today({ go, notify, engine, ask }: ScreenProps) {
  const lane = engineLane[engine]
  const dimmed = queue.filter((q) => q.lane !== lane).length

  return (
    <div className="lw-split">
      <div>
        <div {...rise(0, 'lw-head')}>
          <p className="lw-kicker">
            {firm.today} — {firm.user.name}
          </p>
          <h1 className="lw-display">Six things need you today.</h1>
          <p>
            Four arrived overnight and were answered inside two minutes. Eleven more were
            cleared without you — the log is on the right. Showing the{' '}
            {engine === 'admin' ? 'admin' : 'legal'} engine; {dimmed} from the other lane stay
            visible, dimmed.
          </p>
        </div>

        <div {...rise(1, 'lw-panel lw-queue')}>
          {queue.map((item, i) => (
            <button
              key={item.title}
              {...rise(i + 2, `lw-item ${item.lane !== lane ? 'dim' : ''}`)}
              onClick={() => (item.goto ? go(item.goto) : notify(`${item.client} — opened`))}
            >
              <Chip lane={item.lane} />
              <span>
                <h3>{item.title}</h3>
                <span className="lw-meta">
                  <b>{item.client}</b> &nbsp;·&nbsp; <i>{item.ref}</i> &nbsp;·&nbsp; {item.detail}
                </span>
              </span>
              <span className={`lw-when ${item.urgent ? 'urgent' : ''}`}>
                {item.due}
                <ArrowRight size={14} strokeWidth={1.6} />
              </span>
            </button>
          ))}
        </div>
      </div>

      <aside className="lw-aside">
        <div {...rise(2, 'lw-counsel')}>
          <p className="lw-counsel-label">
            <i />
            Counsel Workspace
          </p>
          <div className="lw-counsel-ring">
            <b>47</b>
            <span>
              verified
              <br />
              sources
            </span>
          </div>
          <h4>Begin with the matter, not a blank prompt.</h4>
          <p>
            Research, drafts and replies grounded in the live matter, approved sources and the
            firm&rsquo;s own precedent — held for your sign-off.
          </p>
          <button className="lw-ask" onClick={ask ?? (() => notify('Counsel is ready'))}>
            Ask about a matter or document…
            <kbd>⌘K</kbd>
          </button>
          <div className="lw-counsel-chips">
            {counselChips[engine].map((chip) => (
              <button
                key={chip}
                onClick={() =>
                  chip === 'Research a question' ? go('research') : notify(`${chip} — started`)
                }
              >
                {chip}
              </button>
            ))}
          </div>
          <small>
            <Check size={12} strokeWidth={2.2} />
            Sources linked · Lawyer review required
          </small>
        </div>

        <section {...rise(3, 'lw-rail-card')}>
          <h3>This week</h3>
          {week.map((w) => (
            <button key={w.label} className="lw-week" onClick={() => notify(`${w.label} — opened`)}>
              <time>{w.date}</time>
              <strong>{w.label}</strong>
              <small>{w.ref}</small>
            </button>
          ))}
        </section>

        <section {...rise(4, 'lw-rail-card')}>
          <h3>Money</h3>
          <dl>
            {money.map((m) => (
              <div className="lw-row" key={m.label}>
                <dt>{m.label}</dt>
                <dd className={m.tone === 'rust' ? 'rust' : ''}>{m.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section {...rise(5, 'lw-rail-card')}>
          <h3>Handled without you</h3>
          {handled.map((h) => (
            <div className="lw-datum" key={h.label}>
              <b>{h.value}</b>
              <span>{h.label}</span>
            </div>
          ))}
          <p className="lw-rail-note">
            Since Monday. Every one of these used to be somebody&rsquo;s afternoon.
          </p>
        </section>
      </aside>
    </div>
  )
}

/* ------------------------------------------------------------------ Inbox */

const channelIcon = {
  Email: Mail,
  WhatsApp: MessageCircle,
  Phone: MessageCircle,
  'Web form': Globe,
}

export function Inbox({ go, notify, engine }: ScreenProps) {
  // The shell remounts this screen when the engine flips (render key), so
  // initial state re-derives per engine; only pile changes need handling here.
  const lane = engineLane[engine]
  const [pile, setPile] = useState<Pile>('answer')
  const inPile = useMemo(() => convos.filter((c) => c.pile === pile), [pile])
  const [selectedId, setSelectedId] = useState<string>(
    () => inPile.find((c) => c.lane === lane)?.id ?? inPile[0]?.id ?? '',
  )

  const selectPile = (next: Pile) => {
    setPile(next)
    const list = convos.filter((c) => c.pile === next)
    const current = list.find((c) => c.id === selectedId)
    if (!current || current.lane !== lane) {
      setSelectedId(list.find((c) => c.lane === lane)?.id ?? list[0]?.id ?? '')
    }
  }

  const selected: Convo | undefined = convos.find((c) => c.id === selectedId)
  const counts = useMemo(() => {
    const map: Record<Pile, number> = { answer: 0, parked: 0, caught: 0, noise: 0 }
    for (const c of convos) map[c.pile] += 1
    return map
  }, [])

  return (
    <div>
      <div {...rise(0, 'lw-head')}>
        <p className="lw-kicker">Desk — one inbox, both engines</p>
        <h1 className="lw-display">Inbox.</h1>
        <p>
          Email, WhatsApp, phone and the website land in one queue. The system files each thread
          by what it is and who owes the next move — nothing leaves without a person.
        </p>
      </div>

      <div {...rise(1, 'lw-piles')}>
        {piles.map((p) => (
          <button
            key={p.id}
            className={`lw-pile ${pile === p.id ? 'on' : ''}`}
            onClick={() => selectPile(p.id)}
          >
            {p.label}
            <b>{counts[p.id]}</b>
            <small>{p.caption}</small>
          </button>
        ))}
      </div>

      <div className="lw-inbox-split">
        <div {...rise(2, 'lw-panel')}>
          {inPile.map((c) => {
            const Icon = channelIcon[c.channel]
            return (
              <button
                key={c.id}
                className={`lw-convo ${c.id === selectedId ? 'sel' : ''} ${
                  c.lane !== lane ? 'dim' : ''
                }`}
                onClick={() => setSelectedId(c.id)}
              >
                <span className="lw-cicon">
                  <Icon size={15} strokeWidth={1.7} />
                </span>
                <span className="lw-convo-main">
                  <span className="lw-convo-top">
                    <strong>{c.sender}</strong>
                    {c.org && <em>{c.org}</em>}
                    <time>{c.time}</time>
                  </span>
                  <span className="lw-convo-prev">{c.preview}</span>
                  <span className="lw-convo-chips">
                    <span className="lw-chip you">{c.kind}</span>
                    <Chip lane={c.lane} />
                    {c.owes === 'us' ? (
                      <span className="lw-due">Reply owed{c.sla ? ` · ${c.sla}` : ''}</span>
                    ) : (
                      <span className="lw-due their">Their move</span>
                    )}
                  </span>
                </span>
              </button>
            )
          })}
          {inPile.length === 0 && (
            <div className="lw-convo-empty">Nothing in this pile. That is the point.</div>
          )}
        </div>

        <div {...rise(3, 'lw-panel lw-detail')}>
          {selected ? (
            <>
              <div className="lw-detail-head">
                <div>
                  <h2>{selected.sender}</h2>
                  <p>
                    {selected.org ? `${selected.org} · ` : ''}
                    {selected.channel}
                  </p>
                </div>
                <div className="lw-detail-chips">
                  <span className="lw-chip you">{selected.kind}</span>
                  <Chip lane={selected.lane} />
                  {selected.floor && <span className="lw-chip floor">Always surfaced</span>}
                </div>
              </div>

              {selected.thread.map((m) => (
                <div key={m.at + m.who} className={`lw-msg ${m.who}`}>
                  <span>
                    {m.who === 'them' ? 'Them' : 'Us'} · {m.at}
                  </span>
                  <p>{m.body}</p>
                </div>
              ))}

              {selected.note && <p className="lw-note-line">{selected.note}</p>}

              {selected.conflict && (
                <div className="lw-conflict">
                  <ShieldAlert size={16} strokeWidth={1.8} />
                  <div>
                    <strong>Possible conflict — reply is held.</strong>
                    <p>{selected.conflict.line}</p>
                    <button onClick={() => go('conflicts')}>
                      Open the conflict check
                      <ArrowUpRight size={13} strokeWidth={1.8} />
                    </button>
                  </div>
                </div>
              )}

              {selected.draft && (
                <div className="lw-draft">
                  <p className="lw-draft-label">
                    {selected.draft.gate === 'partner'
                      ? 'Suggested reply — held for partner approval'
                      : 'Suggested reply — ready when you are'}
                  </p>
                  <p className="lw-draft-body">{selected.draft.text}</p>
                  <p className="lw-draft-grounded">Grounded: {selected.draft.grounded}</p>
                  <div className="lw-draft-actions">
                    <button
                      className="lw-solid pine"
                      onClick={() => notify('Sent — filed to the matter and the clock reset')}
                    >
                      <Check size={14} strokeWidth={2} />
                      Approve &amp; send
                    </button>
                    <button className="lw-outline" onClick={() => notify('Draft opened for editing')}>
                      Edit
                    </button>
                    <button
                      className="lw-ghost-text"
                      onClick={() => notify('Rejected — the model is told why')}
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}

              {!selected.draft && !selected.conflict && (
                <div className="lw-draft-actions" style={{ marginTop: 18 }}>
                  <button className="lw-outline" onClick={() => notify('Reply opened')}>
                    Reply
                  </button>
                  <button className="lw-outline" onClick={() => notify('Parked till a date you pick')}>
                    Park
                  </button>
                  <button
                    className="lw-outline"
                    onClick={() => notify('Marked caught up — their move')}
                  >
                    Caught up
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="lw-convo-empty">Select a conversation.</div>
          )}
        </div>
      </div>

      <p {...rise(4, 'lw-trust')}>
        Payments, KYC documents, court deadlines and complaints are never auto-hidden — whatever
        the pile, they surface.
      </p>
    </div>
  )
}

/* -------------------------------------------------------------- Conflicts */

export function Conflicts({ go, notify, engine }: ScreenProps) {
  const decisionFirst = engine === 'legal'

  const processPanel = (
    <div className={`lw-panel lw-halfpanel ${decisionFirst ? 'faded' : ''}`}>
      <div className="lw-panel-head">
        <span className="lw-chip ops">
          <i />
          Ops
        </span>
        <h2>The process — admin runs it</h2>
      </div>
      <div className="lw-steps">
        {conflict.adminSteps.map((s) => (
          <div key={s.text} className={`lw-step ${s.done ? 'done' : ''}`}>
            {s.done ? (
              <Check size={14} strokeWidth={2.2} />
            ) : (
              <Circle size={13} strokeWidth={1.8} />
            )}
            <span>{s.text}</span>
          </div>
        ))}
      </div>
    </div>
  )

  const decisionPanel = (
    <div className={`lw-panel lw-halfpanel ${decisionFirst ? '' : 'faded'}`}>
      <div className="lw-panel-head">
        <span className="lw-chip legal">
          <i />
          Legal
        </span>
        <h2>The judgment — a partner decides</h2>
      </div>
      <div className="lw-decide">
        <button
          className="lw-solid pine"
          onClick={() => notify('Cleared — decision and reasons logged, reply released')}
        >
          <Check size={14} strokeWidth={2} />
          Clear &amp; proceed
        </button>
        <button
          className="lw-outline"
          onClick={() => notify('Cleared with an ethical wall — access list applied')}
        >
          Clear with ethical wall
        </button>
        <button
          className="lw-outline rust"
          onClick={() => notify('Declined — referral letter drafted for approval')}
        >
          Decline &amp; refer out
        </button>
        <p>Every decision is logged with its reasons. The audit trail writes itself.</p>
      </div>
    </div>
  )

  return (
    <div className="lw-measure">
      <div {...rise(0, 'lw-head')}>
        <p className="lw-kicker">One engine runs it — the other signs it</p>
        <h1 className="lw-display">Conflict check.</h1>
        <p>
          Every new party is searched against clients, adverse parties and related entities —
          automatically at intake, and again the moment one appears in the inbox.
        </p>
      </div>

      <div {...rise(1, 'lw-panel lw-section-panel')}>
        <div className="lw-panel-head">
          <b>01</b>
          <h2>{conflict.party}</h2>
          <span>{conflict.status}</span>
        </div>
        <div className="lw-check-body">
          <p className="lw-check-src">{conflict.source}</p>
          <p className="lw-check-src">{conflict.searched}</p>
          {conflict.hits.map((h) => (
            <div key={h.name} className="lw-hit">
              <span className={`lw-chip ${h.sev === 'red' ? 'rust' : 'amber'}`}>
                <i />
                {h.sev === 'red' ? 'Adverse' : 'Related'}
              </span>
              <div>
                <strong>{h.name}</strong>
                <small>{h.rel}</small>
              </div>
              <button className="lw-text-link" onClick={() => go('matter')}>
                Open 2026/041
                <ArrowUpRight size={13} strokeWidth={1.8} />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div {...rise(2, 'lw-check-grid')}>
        {decisionFirst ? (
          <>
            {decisionPanel}
            {processPanel}
          </>
        ) : (
          <>
            {processPanel}
            {decisionPanel}
          </>
        )}
      </div>

      <div {...rise(3, 'lw-panel lw-section-panel')}>
        <div className="lw-panel-head">
          <b>02</b>
          <h2>Recent checks</h2>
          <span>Every intake, every new inbox party</span>
        </div>
        {conflict.recent.map((r) => (
          <div key={r.party} className="lw-wf" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
            <span>
              <strong style={{ fontWeight: 500 }}>{r.party}</strong>
              <span style={{ color: 'var(--ink-3)' }}> — {r.res}</span>
            </span>
            <time>{r.when}</time>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------- Clients */

export function Clients({ go, notify, engine }: ScreenProps) {
  const [selectedId, setSelectedId] = useState(clients[0].id)
  // Remounted on engine flip (shell render key), so the default view re-derives.
  const [view, setView] = useState<Engine>(engine)

  const client = clients.find((c) => c.id === selectedId) ?? clients[0]

  return (
    <div>
      <div {...rise(0, 'lw-head')}>
        <p className="lw-kicker">One record — two views</p>
        <h1 className="lw-display">Clients.</h1>
      </div>

      <div className="lw-clients-split">
        <div {...rise(1, 'lw-panel')}>
          {clients.map((c) => (
            <button
              key={c.id}
              className={`lw-client-row ${c.id === selectedId ? 'sel' : ''}`}
              onClick={() => setSelectedId(c.id)}
            >
              <strong>{c.name}</strong>
              <span>
                {c.type} · {c.matters} {c.matters === 1 ? 'matter' : 'matters'} · {c.state}
              </span>
            </button>
          ))}
        </div>

        <div {...rise(2, 'lw-panel lw-client-detail')}>
          <div className="lw-detail-head">
            <div>
              <h2>{client.name}</h2>
              <p>
                {client.type} · {client.since}
              </p>
            </div>
            <div className="lw-view-tabs">
              {(['admin', 'legal'] as Engine[]).map((v) => (
                <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
                  {v === 'admin' ? 'Admin view' : 'Legal view'}
                </button>
              ))}
            </div>
          </div>

          {view === 'admin' ? (
            <dl className="lw-client-rows">
              {client.admin.map(([k, v, tone]) => (
                <div className="lw-row" key={k}>
                  <dt>{k}</dt>
                  <dd className={tone === 'rust' ? 'rust' : ''}>{v}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <div className="lw-client-rows">
              {client.legal.matters.map((m) => (
                <button
                  key={m.ref}
                  className="lw-client-matter"
                  onClick={() =>
                    m.ref === '2026/041' ? go('matter') : notify(`${m.ref} — opened`)
                  }
                >
                  <span>
                    <strong>{m.ref}</strong> — {m.title}
                  </span>
                  <em>{m.status}</em>
                </button>
              ))}
              <p className="lw-client-note">{client.legal.advice}</p>
              <p className="lw-client-note dim">{client.legal.privilege}</p>
            </div>
          )}

          <div className="lw-draft-actions" style={{ marginTop: 18 }}>
            <button className="lw-outline" onClick={() => go('portal')}>
              Preview the client portal
            </button>
          </div>
        </div>
      </div>

      <p {...rise(3, 'lw-trust')}>
        Records stay clean on their own — two duplicate contacts were merged automatically this
        month, with the originals kept.
      </p>
    </div>
  )
}

/* ----------------------------------------------------------------- Matter */

export function Matter({ go, notify }: ScreenProps) {
  return (
    <div className="lw-split">
      <div>
        <div {...rise(0, 'lw-matter-head')}>
          <p className="lw-kicker">Matter {matter.ref}</p>
          <h1 className="lw-display">{matter.client}</h1>
          <p>{matter.title}</p>
          <div className="lw-facts-inline">
            <span className="lw-chip legal">
              <i />
              {matter.status}
            </span>
            <span className="lw-chip you">{matter.owner}</span>
            <span className="lw-chip you">{matter.completion}</span>
          </div>
        </div>

        <div {...rise(1, 'lw-panel lw-thread-panel')}>
          <div className="lw-thread">
            {thread.map((e, i) => (
              <div key={e.title} {...rise(i + 2, `lw-event ${e.lane}`)}>
                <span className="lw-stamp">
                  <b>{e.day}</b>
                  {e.time}
                </span>
                <Chip lane={e.lane} />
                <h4>{e.title}</h4>
                {e.body && <p>{e.body}</p>}
                {e.action && (
                  <button
                    className="lw-inline-action"
                    onClick={() => (e.goto ? go(e.goto) : notify(`${e.action} — opened`))}
                  >
                    {e.action}
                    <ArrowUpRight size={14} strokeWidth={1.7} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <aside className="lw-aside" style={{ marginTop: 4 }}>
        {facts.map((block, bi) => (
          <section key={block.label} {...rise(bi + 2, 'lw-rail-card')}>
            <h3>{block.label}</h3>
            <dl>
              {block.rows.map(([k, v]) => (
                <div className="lw-row" key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </aside>
    </div>
  )
}

/* --------------------------------------------------------------- Research */

export function Research({ notify }: ScreenProps) {
  return (
    <div className="lw-measure">
      <div {...rise(0, 'lw-hero-navy')}>
        <p className="lw-kicker">
          Research run — matter {run.ref} — {run.started} to {run.finished}
        </p>
        <h1>{run.question}</h1>
        <div className="lw-run-stats">
          {run.stats.map(([value, label]) => (
            <div key={label}>
              <b>{value}</b>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </div>

      <div {...rise(1, 'lw-panel lw-section-panel')}>
        <div className="lw-panel-head">
          <b>01</b>
          <h2>What was swept</h2>
          <span>Five passes, in parallel</span>
        </div>
        {passes.map((p, i) => (
          <div key={p.scope} {...rise(i + 2, 'lw-pass')}>
            <p>
              {p.scope}
              <em>
                {p.read} read · {p.hit} {p.adverse ? 'adverse' : 'relevant'}
              </em>
            </p>
            <span className={`lw-bar ${p.adverse ? 'adverse' : ''}`}>
              <i style={bar(p.weight)} />
            </span>
            <time>{p.time}</time>
          </div>
        ))}
      </div>

      <div {...rise(3, 'lw-panel lw-section-panel')}>
        <div className="lw-panel-head">
          <b>02</b>
          <h2>What came back</h2>
          <span>Every line cited</span>
        </div>
        {findings.map((f, i) => (
          <div key={f.text} {...rise(i + 4, `lw-finding ${f.adverse ? 'adverse' : ''}`)}>
            <b>{String(i + 1).padStart(2, '0')}</b>
            <div>
              <p>{f.text}</p>
              <div className="lw-cites">
                {f.adverse && (
                  <span className="lw-chip rust">
                    <i />
                    Adverse
                  </span>
                )}
                {f.cites.map((c) => (
                  <button className="lw-cite" key={c} onClick={() => notify(`${c} — opened`)}>
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div {...rise(8, 'lw-gate')}>
        <div>
          <strong>Nothing has been sent.</strong>
          <p>
            The run reads and gathers. A partner decides. This note stays inside the firm until
            you approve it, and the client never sees a source you have not seen first.
          </p>
        </div>
        <div className="lw-gate-actions">
          <button className="lw-outline" onClick={() => notify('Sent back with your notes')}>
            Send back
          </button>
          <button
            className="lw-solid pine"
            onClick={() => notify('Approved and attached to matter 2026/041')}
          >
            <Check size={14} strokeWidth={2} />
            Approve
          </button>
        </div>
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------- Impact */

export function Impact() {
  const scale = 60
  const rowMax = 12

  return (
    <div className="lw-split">
      <div>
        <div {...rise(0, 'lw-head')}>
          <p className="lw-kicker">
            Measured period {impact.period} — {impact.month}
          </p>
          <div className="lw-hero-figure">
            <b>{impact.hours}</b>
            <span>hours returned to the firm this month</span>
          </div>
        </div>

        <div {...rise(1, 'lw-panel lw-meter-panel')}>
          <div className="lw-meter">
            <i style={bar(impact.actual / scale)} />
            <em>51.4 HRS</em>
            <u style={{ left: `${(impact.target / scale) * 100}%` }} />
          </div>
        </div>

        {impact.groups.map((g, gi) => {
          const lane: Lane = g.label === 'Operations' ? 'ops' : 'legal'
          return (
            <div key={g.label} {...rise(gi + 2, 'lw-panel lw-lane-panel')}>
              <div className="lw-panel-head">
                <Chip lane={lane} />
                <h2>{g.label}</h2>
                <span>{g.rows.reduce((sum, [, v]) => sum + v, 0).toFixed(1)} hrs</span>
              </div>
              {g.rows.map(([name, value]) => (
                <div className="lw-wf" key={name}>
                  <span>{name}</span>
                  <span className={`lw-bar ${lane === 'ops' ? 'ops' : ''}`}>
                    <i style={bar(value / rowMax)} />
                  </span>
                  <time>{value.toFixed(1)}</time>
                </div>
              ))}
            </div>
          )
        })}

        <p {...rise(5, 'lw-note')}>
          Measured against the baseline taken in week one, on the eleven workflows agreed at
          kickoff and nothing else. Reported on the last working day of the month. If the target
          is missed, the retainer is free until it is met.
        </p>
      </div>

      <aside className="lw-aside" style={{ marginTop: 4 }}>
        <section {...rise(3, 'lw-rail-card')}>
          <h3>Trend</h3>
          <dl>
            {impact.trend.map(([label, value]) => (
              <div className="lw-row" key={label}>
                <dt>{label}</dt>
                <dd>{value.toFixed(1)} hrs</dd>
              </div>
            ))}
          </dl>
        </section>
        <section {...rise(4, 'lw-rail-card')}>
          <h3>How it is measured</h3>
          {[
            'A one-week time audit sets the starting number before anything is built.',
            'The same workflows are measured every month, never a moving target.',
            'Both lanes count — operations and legal, on one figure.',
          ].map((line, i) => (
            <div className="lw-datum" key={line}>
              <b>{String(i + 1).padStart(2, '0')}</b>
              <span>{line}</span>
            </div>
          ))}
        </section>
      </aside>
    </div>
  )
}

/* ------------------------------------------------------------------ Intake */

export function Intake({ go, notify }: ScreenProps) {
  return (
    <div>
      <div {...rise(0, 'lw-head')}>
        <p className="lw-kicker">Admin engine — how work enters</p>
        <h1 className="lw-display">Client intake.</h1>
        <p>
          Website, phone, email — captured, qualified, conflict-checked and engaged. The firm
          replies in minutes while the enquiry is still warm.
        </p>
      </div>

      <div className="lw-board">
        {intake.cols.map((col, ci) => (
          <div key={col.title} {...rise(ci + 1, 'lw-panel lw-bcol')}>
            <p className="lw-bcol-head">
              {col.title}
              <b>{String(col.items.length).padStart(2, '0')}</b>
            </p>
            {col.items.map((item) => (
              <button
                key={item.name + item.src}
                className="lw-bcard"
                onClick={() =>
                  item.chip === 'Clear' ? go('conflicts') : notify(`${item.name} — opened`)
                }
              >
                <span className="lw-bcard-top">
                  <strong>{item.name}</strong>
                  <span className="lw-chip you">{item.chip}</span>
                </span>
                <em>{item.src}</em>
                <span>{item.note}</span>
              </button>
            ))}
          </div>
        ))}
      </div>

      <p {...rise(5, 'lw-trust')}>{intake.note}</p>
    </div>
  )
}

/* ----------------------------------------------------------------- Chasing */

export function Chasing({ notify }: ScreenProps) {
  return (
    <div className="lw-measure">
      <div {...rise(0, 'lw-head')}>
        <p className="lw-kicker">Admin engine — what the firm is owed</p>
        <h1 className="lw-display">Chasing.</h1>
        <p>
          Everything the firm is waiting on, who it is waiting on, and exactly what happens next
          if it does not arrive. Nobody keeps this list in their head any more.
        </p>
      </div>

      <div {...rise(1, 'lw-panel lw-section-panel')}>
        {chasing.map((row, i) => (
          <div key={row.what} {...rise(i + 2, 'lw-chase')}>
            <div>
              <strong>{row.what}</strong>
              <small>
                {row.from} · {row.ref}
              </small>
            </div>
            <span className="lw-chip you">
              {row.sent} {row.sent === 1 ? 'reminder' : 'reminders'} sent
            </span>
            <span className={`lw-chase-next ${row.tone === 'rust' ? 'rust' : ''}`}>{row.next}</span>
            <button className="lw-outline" onClick={() => notify(`${row.what} — chased again now`)}>
              Chase now
            </button>
          </div>
        ))}
      </div>

      <p {...rise(6, 'lw-trust')}>
        Reminders follow the schedule the firm sets. Silence escalates to a person — it never
        just goes quiet.
      </p>
    </div>
  )
}

/* ----------------------------------------------------------------- Billing */

export function Billing({ notify }: ScreenProps) {
  return (
    <div>
      <div {...rise(0, 'lw-head')}>
        <p className="lw-kicker">Admin engine — the end of the line</p>
        <h1 className="lw-display">Billing.</h1>
        <p>
          Time recorded, bills raised, money chased. The leak this engine closes first is the
          quietest one: work done and never invoiced.
        </p>
      </div>

      <div className="lw-split" style={{ marginTop: 26 }}>
        <div {...rise(1, 'lw-panel lw-section-panel')} style={{ marginTop: 0 }}>
          <div className="lw-panel-head">
            <b>01</b>
            <h2>Invoices out</h2>
            <span>Chased on schedule</span>
          </div>
          {billing.invoices.map((inv) => (
            <div key={inv.ref} className="lw-invoice">
              <div>
                <strong>
                  {inv.ref} — {inv.client}
                </strong>
                <small>{inv.state}</small>
              </div>
              <span className={`lw-chase-next ${inv.tone === 'rust' ? 'rust' : inv.tone === 'ok' ? 'ok' : ''}`}>
                {inv.age}
              </span>
              <b className="lw-amount">{inv.amount}</b>
              <button
                className="lw-outline"
                onClick={() =>
                  notify(
                    inv.tone === 'ok'
                      ? `${inv.ref} — allocated`
                      : `${inv.ref} — reminder sent now`,
                  )
                }
              >
                {inv.tone === 'ok' ? 'Allocate' : 'Chase now'}
              </button>
            </div>
          ))}
        </div>

        <aside className="lw-aside">
          <section {...rise(2, 'lw-rail-card')}>
            <h3>Unbilled time by matter</h3>
            <dl>
              {billing.unbilled.map(([label, value]) => (
                <div className="lw-row" key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <p className="lw-rail-note">£29,100 recorded and not yet billed. Month-end run: 31 Jul.</p>
          </section>
        </aside>
      </div>

      <p {...rise(3, 'lw-trust')}>{billing.note}</p>
    </div>
  )
}

/* ------------------------------------------------------------------ Drafts */

export function Drafts({ go, notify }: ScreenProps) {
  const [selectedId, setSelectedId] = useState(draftsList[0].id)
  const draft = draftsList.find((d) => d.id === selectedId) ?? draftsList[0]
  const held = draft.status.startsWith('Held')

  return (
    <div>
      <div {...rise(0, 'lw-head')}>
        <p className="lw-kicker">Legal engine — first drafts, firm voice</p>
        <h1 className="lw-display">Drafts &amp; review.</h1>
        <p>
          Every draft starts from the firm&rsquo;s own precedent, changes are tracked against it,
          and nothing leaves before a lawyer signs it off.
        </p>
      </div>

      <div className="lw-inbox-split" style={{ marginTop: 26 }}>
        <div {...rise(1, 'lw-panel')}>
          {draftsList.map((d) => (
            <button
              key={d.id}
              className={`lw-client-row ${d.id === selectedId ? 'sel' : ''}`}
              onClick={() => setSelectedId(d.id)}
            >
              <strong>{d.title}</strong>
              <span>
                {d.ref} · {d.source}
              </span>
              <span className="lw-convo-chips" style={{ marginTop: 7 }}>
                <span className={`lw-chip ${held && d.id === selectedId ? 'legal' : 'you'}`}>
                  {d.status}
                </span>
                <span className="lw-due their">{d.when}</span>
              </span>
            </button>
          ))}
        </div>

        <div {...rise(2, 'lw-panel lw-detail')}>
          <div className="lw-detail-head">
            <div>
              <h2>{draft.title}</h2>
              <p>
                {draft.ref} · {draft.source}
              </p>
            </div>
            <div className="lw-detail-chips">
              <span className={`lw-chip ${held ? 'legal' : 'you'}`}>{draft.status}</span>
            </div>
          </div>
          <div className="lw-msg">
            <span>Draft body</span>
            <p>{draft.body}</p>
          </div>
          <p className="lw-note-line">{draft.tracked}</p>
          {draft.checklist && (
            <div className="lw-checklist">
              <p className="lw-kicker" style={{ margin: '14px 0 6px' }}>
                Review checklist
              </p>
              {draft.checklist.map((c) => (
                <div key={c} className="lw-check-item">
                  <Check size={13} strokeWidth={2.2} />
                  <span>{c}</span>
                </div>
              ))}
            </div>
          )}
          {held ? (
            <div className="lw-draft-actions" style={{ marginTop: 16 }}>
              <button
                className="lw-solid pine"
                onClick={() => notify('Approved — released to the matter owner to send')}
              >
                <Check size={14} strokeWidth={2} />
                Approve
              </button>
              <button className="lw-outline" onClick={() => notify('Opened in the editor')}>
                Edit
              </button>
              <button
                className="lw-outline"
                onClick={() => notify('Sent back — your notes travel with it')}
              >
                Send back
              </button>
            </div>
          ) : (
            <div className="lw-draft-actions" style={{ marginTop: 16 }}>
              <button className="lw-outline" onClick={() => go('matter')}>
                Open the matter
              </button>
            </div>
          )}
        </div>
      </div>

      <p {...rise(3, 'lw-trust')}>
        Drafted from precedent, never from a blank prompt. The review reads the differences, not
        the whole document.
      </p>
    </div>
  )
}

/* --------------------------------------------------------------- Knowledge */

export function Knowledge({ notify, ask }: ScreenProps) {
  return (
    <div className="lw-measure">
      <div {...rise(0, 'lw-head')}>
        <p className="lw-kicker">Legal engine — what the firm already knows</p>
        <h1 className="lw-display">Firm knowledge.</h1>
      </div>

      <button {...rise(1, 'lw-knowledge-query')} onClick={ask ?? (() => notify('Search'))}>
        <Search size={16} strokeWidth={1.7} />
        <span>{knowledge.query}</span>
        <em>4 results · 0.8s</em>
      </button>

      <div {...rise(2, 'lw-panel lw-section-panel')}>
        {knowledge.results.map((r, i) => (
          <button
            key={r.title}
            {...rise(i + 3, 'lw-result')}
            onClick={() => notify(`${r.title} — opened`)}
          >
            <span className={`lw-chip ${r.type === 'Precedent' || r.type === 'Research note' ? 'legal' : 'you'}`}>
              {r.type}
            </span>
            <span className="lw-result-main">
              <strong>{r.title}</strong>
              <em>{r.meta}</em>
              <span>{r.snippet}</span>
            </span>
            <ArrowUpRight size={15} strokeWidth={1.6} />
          </button>
        ))}
      </div>

      <p {...rise(7, 'lw-trust')}>{knowledge.note}</p>
    </div>
  )
}

/* ----------------------------------------------------------------- Compare */

function markText(text: string, mark: string, kind: 'del' | 'add') {
  const at = text.indexOf(mark)
  if (at === -1) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <mark className={kind}>{mark}</mark>
      {text.slice(at + mark.length)}
    </>
  )
}

export function Compare({ go, notify }: ScreenProps) {
  return (
    <div className="lw-measure">
      <div {...rise(0, 'lw-head')}>
        <p className="lw-kicker">{compare.ref}</p>
        <h1 className="lw-display">{compare.clause}</h1>
        <p>
          The renewal draft moves one condition — and that one move changes who carries the risk
          on the break date.
        </p>
      </div>

      <div className="lw-diff-grid">
        <div {...rise(1, 'lw-panel lw-diff-panel')}>
          <p className="lw-bcol-head">{compare.left.label}</p>
          <p className="lw-diff-text">{markText(compare.left.text, compare.left.mark, 'del')}</p>
        </div>
        <div {...rise(2, 'lw-panel lw-diff-panel')}>
          <p className="lw-bcol-head">{compare.right.label}</p>
          <p className="lw-diff-text">{markText(compare.right.text, compare.right.mark, 'add')}</p>
        </div>
      </div>

      <div {...rise(3, 'lw-conflict')} style={{ marginTop: 18 }}>
        <ShieldAlert size={16} strokeWidth={1.8} />
        <div>
          <strong>What the change does.</strong>
          <p>{compare.risk}</p>
          <button onClick={() => go('research')}>
            See the research behind this
            <ArrowUpRight size={13} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      <div className="lw-check-grid">
        {compare.options.map((o, i) => (
          <div key={o.title} {...rise(i + 4, 'lw-panel lw-halfpanel')}>
            <div className="lw-panel-head">
              <b>{String(i + 1).padStart(2, '0')}</b>
              <h2>{o.title}</h2>
            </div>
            <div className="lw-steps">
              <p className="lw-option-body">{o.consequence}</p>
              <button
                className={i === 0 ? 'lw-solid pine' : 'lw-outline'}
                style={{ marginTop: 14 }}
                onClick={() => notify(`${o.title} — position noted, draft updated for your review`)}
              >
                {i === 0 ? 'Take this position' : 'Take this instead'}
              </button>
            </div>
          </div>
        ))}
      </div>

      <p {...rise(6, 'lw-trust')}>
        The comparison reads both documents; a lawyer chooses the position. The draft updates and
        waits for review — it does not send itself.
      </p>
    </div>
  )
}

/* -------------------------------------------------------------------- Team */

export function Team({ go, notify }: ScreenProps) {
  return (
    <div>
      <div {...rise(0, 'lw-head')}>
        <p className="lw-kicker">The firm — who is carrying what</p>
        <h1 className="lw-display">Team.</h1>
        <p>
          Every person, their load, and their open work — with reassignment one tap away when
          someone is out. Nothing depends on asking around.
        </p>
      </div>

      <div {...rise(1, 'lw-panel lw-section-panel')}>
        <div className="lw-panel-head">
          <b>01</b>
          <h2>Needs a decision</h2>
          <span>What the system noticed on its own</span>
        </div>
        {teamAttention.map((a) => (
          <div key={a.text} className="lw-chase" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
            <div>
              <span className={a.tone === 'rust' ? 'lw-chase-next rust' : 'lw-chase-next'} style={{ whiteSpace: 'normal', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.55 }}>
                {a.text}
              </span>
            </div>
            <button
              className="lw-outline"
              onClick={() => (a.goto ? go(a.goto) : notify('Reassigned to Marcus — deadline chain intact'))}
            >
              {a.action}
            </button>
          </div>
        ))}
      </div>

      <div {...rise(2, 'lw-panel lw-section-panel')}>
        <div className="lw-panel-head">
          <b>02</b>
          <h2>The team</h2>
          <span>Load is live, from open tasks and deadlines</span>
        </div>
        {team.map((p) => (
          <div key={p.id} className="lw-person">
            <span className="lw-person-avatar">{p.initials}</span>
            <div className="lw-person-main">
              <div className="lw-person-top">
                <strong>{p.name}</strong>
                <em>
                  {p.role} · {p.dept}
                </em>
                {p.away && <span className="lw-chip amber">{p.away}</span>}
              </div>
              <div className="lw-person-tasks">
                {p.tasks.map((t) => (
                  <span key={t.title} className="lw-person-task">
                    <i className={t.state === 'Done today' ? 'done' : t.state === 'Waiting' ? 'wait' : ''} />
                    {t.title} <b>{t.ref}</b>
                  </span>
                ))}
              </div>
            </div>
            <div className="lw-person-load">
              <span className="lw-bar">
                <i style={{ ...bar(p.load), background: p.load > 0.85 ? 'var(--rust)' : undefined }} />
              </span>
              <em>
                {Math.round(p.load * 100)}% · {p.feeEarner ? `${p.matters} matters` : 'operations'}
              </em>
            </div>
            <button className="lw-outline" onClick={() => notify(`Assign work to ${p.name.split(' ')[0]} — pick a matter or task`)}>
              Assign
            </button>
          </div>
        ))}
      </div>

      <p {...rise(3, 'lw-trust')}>
        Load counts open tasks, deadlines and working calendars — court leave and holidays
        included. Assignment respects who is actually there.
      </p>
    </div>
  )
}

/* ------------------------------------------------------------- Performance */

export function Performance({ notify }: ScreenProps) {
  return (
    <div className="lw-split">
      <div>
        <div {...rise(0, 'lw-head')}>
          <p className="lw-kicker">Partner view — {performance.period}</p>
          <h1 className="lw-display">Performance.</h1>
          <p>
            What each fee-earner records, bills, collects and brings in — and the supervision
            record behind every piece of work that left the building.
          </p>
        </div>

        <div {...rise(1, 'lw-panel lw-section-panel')}>
          <div className="lw-panel-head">
            <b>01</b>
            <h2>Fee-earners</h2>
            <span>Utilisation against a 1,440-hour year</span>
          </div>
          <div className="lw-perf-head">
            <span>Fee-earner</span>
            <span>Recorded</span>
            <span>Billed</span>
            <span>Collected</span>
            <span>Utilisation</span>
            <span>Origination</span>
          </div>
          {performance.rows.map((r) => (
            <button key={r.id} className="lw-perf-row" onClick={() => notify(`${r.name} — full breakdown opened`)}>
              <strong>{r.name}</strong>
              <span>{r.recorded} hrs</span>
              <span>{r.billed}</span>
              <span>{r.collected}</span>
              <span className="lw-perf-util">
                <span className="lw-bar">
                  <i style={bar(r.util)} />
                </span>
                <em>{Math.round(r.util * 100)}%</em>
              </span>
              <span>{r.origination}</span>
            </button>
          ))}
        </div>

        <div {...rise(2, 'lw-panel lw-section-panel')}>
          <div className="lw-panel-head">
            <b>02</b>
            <h2>Supervision record</h2>
            <span>Every draft shows who signed it</span>
          </div>
          {performance.reviews.map((r) => (
            <div key={r.what} className="lw-wf" style={{ gridTemplateColumns: 'minmax(0,1fr) auto auto' }}>
              <span>{r.what}</span>
              <span className="lw-chip legal">
                <i />
                {r.who}
              </span>
              <time>{r.when}</time>
            </div>
          ))}
        </div>

        <p {...rise(3, 'lw-note')}>{performance.captureNote}</p>
        <p className="lw-trust" style={{ marginTop: 10 }}>
          {performance.sensitivityNote}
        </p>
      </div>

      <aside className="lw-aside" style={{ marginTop: 4 }}>
        <section {...rise(2, 'lw-rail-card')}>
          <h3>{performance.portfolio.label}</h3>
          <dl>
            {performance.portfolio.rows.map(([k, v]) => (
              <div className="lw-row" key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section {...rise(3, 'lw-rail-card')}>
          <h3>Lock-up</h3>
          <div className="lw-datum">
            <b>{performance.lockup.days}</b>
            <span>days — target {performance.lockup.target}</span>
          </div>
          <p className="lw-rail-note">{performance.lockup.line}</p>
        </section>
      </aside>
    </div>
  )
}

/* --------------------------------------------------------------- Registers */

export function Registers({ notify }: ScreenProps) {
  return (
    <div className="lw-measure">
      <div {...rise(0, 'lw-head')}>
        <p className="lw-kicker">The firm — nothing expires quietly</p>
        <h1 className="lw-display">Registers.</h1>
        <p>{registers.note}</p>
      </div>

      <div {...rise(1, 'lw-panel lw-section-panel')}>
        <div className="lw-panel-head">
          <b>01</b>
          <h2>Limitation &amp; critical dates</h2>
          <span>Named backstop on every entry</span>
        </div>
        {registers.limitation.map((r) => (
          <div key={r.event} className="lw-chase" style={{ gridTemplateColumns: 'minmax(0,1fr) auto auto auto' }}>
            <div>
              <strong>{r.event}</strong>
              <small>{r.matter}</small>
            </div>
            <span className={`lw-chase-next ${r.tone === 'rust' ? 'rust' : ''}`}>
              {r.date} · {r.left}
            </span>
            <span className="lw-chip you">Backstop {r.backstop}</span>
            <button className="lw-outline" onClick={() => notify(`${r.event} — chain opened`)}>
              Open
            </button>
          </div>
        ))}
      </div>

      <div {...rise(2, 'lw-panel lw-section-panel')}>
        <div className="lw-panel-head">
          <b>02</b>
          <h2>Undertakings</h2>
          <span>Given, tracked, discharged</span>
        </div>
        {registers.undertakings.map((u) => (
          <div key={u.what} className="lw-chase" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
            <div>
              <strong>{u.what}</strong>
              <small>
                To {u.to} · given {u.given}
              </small>
            </div>
            <span className="lw-chase-next">{u.status}</span>
          </div>
        ))}
      </div>

      <div {...rise(3, 'lw-panel lw-section-panel')}>
        <div className="lw-panel-head">
          <b>03</b>
          <h2>Complaints</h2>
          <span>One open · handled on time</span>
        </div>
        {registers.complaints.map((c) => (
          <div key={c.ref} className="lw-chase" style={{ gridTemplateColumns: 'minmax(0,1fr) auto auto' }}>
            <div>
              <strong>{c.ref}</strong>
              <small>{c.stage}</small>
            </div>
            <span className="lw-chase-next rust">Due {c.due}</span>
            <span className="lw-chip you">Owner {c.owner}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ Portal */

export function Portal({ go, notify }: ScreenProps) {
  return (
    <div className="lw-measure">
      <div {...rise(0, 'lw-head')}>
        <p className="lw-kicker">What your client sees — {portal.client}</p>
        <h1 className="lw-display">Client portal.</h1>
        <p>{portal.matterLine}</p>
      </div>

      <div {...rise(1, 'lw-panel lw-portal')}>
        <div className="lw-portal-status">
          <span className="lw-chip legal">
            <i />
            {portal.status}
          </span>
          <p>{portal.next}</p>
        </div>
        {portal.items.map((item) => (
          <div key={item.text} className="lw-chase" style={{ gridTemplateColumns: 'auto minmax(0,1fr) auto' }}>
            <span className="lw-chip you">{item.kind}</span>
            <div>
              <strong style={{ fontWeight: 450 }}>{item.text}</strong>
            </div>
            <span className={`lw-chase-next ${item.state === 'Waiting on you' ? 'rust' : item.state === 'Paid' || item.state === 'Done' ? 'ok' : ''}`}>
              {item.state}
            </span>
          </div>
        ))}
      </div>

      <div className="lw-draft-actions" style={{ marginTop: 18 }}>
        <button className="lw-outline" onClick={() => go('clients')}>
          Back to the client record
        </button>
        <button className="lw-outline" onClick={() => notify('Portal link copied — sign-in is passwordless')}>
          Copy portal link
        </button>
      </div>

      <p {...rise(2, 'lw-trust')}>{portal.note}</p>
    </div>
  )
}

/* --------------------------------------------------------------- Documents */

export function Documents({ notify }: ScreenProps) {
  return (
    <div className="lw-measure">
      <div {...rise(0, 'lw-head')}>
        <p className="lw-kicker">One place, one naming convention</p>
        <h1 className="lw-display">Documents.</h1>
      </div>

      <div {...rise(1, 'lw-panel lw-section-panel')}>
        {documents.files.map((f) => (
          <button key={f.name} className="lw-result" onClick={() => notify(`${f.name} — opened`)}>
            <span className={`lw-chip ${f.kind === 'KYC' ? 'ops' : f.kind === 'Draft' ? 'legal' : 'you'}`}>
              {f.kind}
            </span>
            <span className="lw-result-main">
              <strong style={{ fontFamily: 'var(--mono)', fontSize: 12.5, fontWeight: 500 }}>
                {f.name}
              </strong>
              <em>{f.meta}</em>
            </span>
            <ArrowUpRight size={15} strokeWidth={1.6} />
          </button>
        ))}
      </div>

      <p {...rise(2, 'lw-trust')}>{documents.note}</p>
    </div>
  )
}
