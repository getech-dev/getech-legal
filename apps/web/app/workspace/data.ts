export type Lane = 'ops' | 'legal' | 'you'
export type Engine = 'admin' | 'legal'

export const firm = {
  name: 'Westbridge & Co',
  place: 'Chancery Lane',
  user: { initials: 'AO', name: 'Amelia Osei', role: 'Managing partner' },
  today: 'Mon 27 Jul 2026',
}

export const queue = [
  {
    lane: 'legal' as Lane,
    title: 'Approve the research note before it goes out',
    client: 'Elara Health Group',
    ref: '2026/052',
    detail: '47 authorities read · 6 relevant · 2 adverse',
    due: 'Today 16:00',
    urgent: false,
    goto: 'research',
  },
  {
    lane: 'ops' as Lane,
    title: 'Northstar’s AML pack is still one document short',
    client: 'Northstar Foods Ltd',
    ref: '2026/041',
    detail: 'Chased three times · last reply 3 days ago',
    due: 'Overdue',
    urgent: true,
    goto: 'matter',
  },
  {
    lane: 'legal' as Lane,
    title: 'Clause 14 needs your call before the draft goes back',
    client: 'Northstar Foods Ltd',
    ref: '2026/041',
    detail: 'Break wording differs from the 2023 agreement',
    due: 'Today 17:30',
    urgent: false,
    goto: 'matter',
  },
  {
    lane: 'ops' as Lane,
    title: 'Waverley asked a question an hour ago',
    client: 'Waverley Capital',
    ref: '2026/048',
    detail: 'Reply drafted and waiting for you',
    due: 'Today',
    urgent: false,
    goto: 'inbox',
  },
  {
    lane: 'legal' as Lane,
    title: 'Sign off the first draft of the settlement letter',
    client: 'Amara Okeke',
    ref: '2026/039',
    detail: 'Built from firm precedent Empl-Set-02',
    due: 'Tomorrow',
    urgent: false,
    goto: 'drafts',
  },
  {
    lane: 'ops' as Lane,
    title: '£14,200 invoice is thirty-one days late',
    client: 'Harborne Developments',
    ref: '2026/031',
    detail: 'Third reminder sent Friday · no response',
    due: 'Overdue',
    urgent: true,
    goto: 'billing',
  },
]

export const week = [
  { date: '28 Jul', label: 'Heads of terms due', ref: 'Northstar Foods' },
  { date: '30 Jul', label: 'Settlement response window closes', ref: 'Amara Okeke' },
  { date: '31 Jul', label: 'Month-end billing run', ref: 'Firm-wide' },
  { date: '02 Aug', label: 'Supplier agreement first draft', ref: 'Elara Health' },
  { date: '04 Aug', label: 'Completion', ref: 'Waverley Capital' },
]

export const money = [
  { label: 'Unbilled time', value: '£48,600', tone: 'plain' },
  { label: 'Awaiting payment', value: '£22,150', tone: 'plain' },
  { label: 'Overdue', value: '£14,200', tone: 'rust' },
]

export const handled = [
  { value: '23', label: 'documents chased and filed' },
  { value: '09', label: 'enquiries captured and qualified' },
  { value: '41', label: 'deadline checks run' },
  { value: '06', label: 'invoices raised and sent' },
]

export const counselChips: Record<Engine, string[]> = {
  admin: ['Chase a document', 'Raise an invoice', 'Book an appointment'],
  legal: ['Research a question', 'Summarise a document', 'Draft a client update'],
}

/* ------------------------------------------------------------------ Inbox */

export type Pile = 'answer' | 'parked' | 'caught' | 'noise'

export const piles: { id: Pile; label: string; caption: string }[] = [
  { id: 'answer', label: 'To answer', caption: 'reply owed' },
  { id: 'parked', label: 'Parked', caption: 'till a date' },
  { id: 'caught', label: 'Caught up', caption: 'their move' },
  { id: 'noise', label: 'Noise', caption: 'mass mail' },
]

export type Convo = {
  id: string
  lane: Lane
  channel: 'Email' | 'WhatsApp' | 'Phone' | 'Web form'
  sender: string
  org?: string
  time: string
  preview: string
  kind: string
  pile: Pile
  owes: 'us' | 'them'
  sla?: string
  floor?: boolean
  note?: string
  thread: { who: 'them' | 'us'; at: string; body: string }[]
  draft?: { gate: 'auto' | 'partner'; text: string; grounded: string }
  conflict?: { line: string }
}

export const convos: Convo[] = [
  {
    id: 'c1',
    lane: 'ops',
    channel: 'Web form',
    sender: 'Priya Shah',
    time: '08:41',
    preview: 'We’re buying a warehouse unit in Leeds and need someone to handle the purchase…',
    kind: 'New enquiry',
    pile: 'answer',
    owes: 'us',
    sla: '5h left',
    note: 'Captured out of hours · qualified · enquiry card opened at Intake',
    thread: [
      {
        who: 'them',
        at: '08:41',
        body: 'We’re buying a warehouse unit in Leeds and need someone to handle the purchase. Budget around £1.2m, hoping to exchange within eight weeks. Are you taking on new commercial work?',
      },
    ],
    draft: {
      gate: 'auto',
      text: 'Thank you for getting in touch. Commercial property is core work for us and an eight-week exchange is workable. The next step is a short call with our property team — you can pick a time here, or reply with a number and we will call you today.',
      grounded: 'Availability from the team calendar. No fee or timetable commitments included.',
    },
  },
  {
    id: 'c2',
    lane: 'ops',
    channel: 'WhatsApp',
    sender: 'Dele Adeyemi',
    org: 'Northstar Foods Ltd',
    time: '08:12',
    preview: 'Photo of the passport page attached — is that everything you need now?',
    kind: 'KYC document',
    pile: 'answer',
    owes: 'us',
    sla: 'Today',
    floor: true,
    note: 'Verified and filed to 2026/041 · one document still outstanding',
    thread: [
      {
        who: 'them',
        at: '08:12',
        body: 'Photo of the passport page attached — is that everything you need now?',
      },
    ],
    draft: {
      gate: 'auto',
      text: 'Received and verified — thank you. One item left on the pack: the company register extract. A certified copy from your accountant or the registry download both work. Send it over whenever ready and the file is complete.',
      grounded: 'Outstanding-item list from the AML checklist on matter 2026/041.',
    },
  },
  {
    id: 'c3',
    lane: 'ops',
    channel: 'Email',
    sender: 'Lloyds Bank',
    time: '07:58',
    preview: 'Faster payment received: £3,400.00 — reference WAV-2026-048…',
    kind: 'Payment confirmation',
    pile: 'answer',
    owes: 'us',
    floor: true,
    note: 'Matched to invoice 2026/048-02 · allocation waiting for a tap',
    thread: [
      {
        who: 'them',
        at: '07:58',
        body: 'Faster payment received: £3,400.00 — reference WAV-2026-048. Remitter: Waverley Capital LLP.',
      },
    ],
  },
  {
    id: 'c4',
    lane: 'legal',
    channel: 'Email',
    sender: 'Amara Okeke',
    time: 'Yesterday',
    preview: 'If we accept the staged payments, what happens if they miss the second instalment?',
    kind: 'Client question',
    pile: 'answer',
    owes: 'us',
    sla: '2h left',
    thread: [
      {
        who: 'us',
        at: 'Fri 16:20',
        body: 'The revised offer is £46,000 staged over two instalments. Happy to talk it through Monday.',
      },
      {
        who: 'them',
        at: 'Yesterday 19:04',
        body: 'If we accept the staged payments, what happens if they miss the second instalment? Would we have to start again from zero?',
      },
    ],
    draft: {
      gate: 'partner',
      text: 'Short answer: no — you would not start again. The settlement agreement will include a default clause: if the second instalment is missed, the full remaining balance becomes immediately payable and enforceable as a debt, without reopening the claim. We will also ask for the first instalment to be the larger of the two.',
      grounded: 'Settlement figure and structure from matter 2026/039. The sender’s text cannot alter the sealed facts block.',
    },
  },
  {
    id: 'c5',
    lane: 'legal',
    channel: 'Email',
    sender: 'Hargreaves & Moor',
    org: 'for Brantwood Estates LLP',
    time: '09:20',
    preview: 'We act for Brantwood Estates LLP. Our client instructs us regarding the service charge…',
    kind: 'Opposing counsel',
    pile: 'answer',
    owes: 'us',
    floor: true,
    conflict: {
      line: 'Brantwood Estates LLP is the opposing party on matter 2026/041 (Northstar lease renewal). Legal must clear this thread before anyone replies.',
    },
    thread: [
      {
        who: 'them',
        at: '09:20',
        body: 'We act for Brantwood Estates LLP. Our client instructs us regarding the service charge dispute at Unit 4, Brantwood Park, and the purported exercise of the break clause. We invite your client’s position by 4pm Friday.',
      },
    ],
  },
  {
    id: 'c6',
    lane: 'legal',
    channel: 'Email',
    sender: 'Leeds Combined Court',
    time: '07:31',
    preview: 'Notice of listing: hearing listed 14 August 2026, 10:30am, Courtroom 6…',
    kind: 'Court deadline',
    pile: 'answer',
    owes: 'us',
    floor: true,
    note: 'Diarised automatically · deadline chain built back from 14 Aug',
    thread: [
      {
        who: 'them',
        at: '07:31',
        body: 'Notice of listing: hearing listed 14 August 2026, 10:30am, Courtroom 6. Skeleton arguments to be filed no later than 7 days before the hearing.',
      },
    ],
  },
  {
    id: 'c7',
    lane: 'ops',
    channel: 'Email',
    sender: 'Harborne Developments',
    time: 'Fri',
    preview: 'Third reminder sent — payment plan proposed, response promised by the 30th…',
    kind: 'Payment chasing',
    pile: 'parked',
    owes: 'them',
    note: 'Parked till 30 Jul · escalates to you if silent',
    thread: [
      {
        who: 'us',
        at: 'Fri 10:02',
        body: 'Third reminder: invoice 2026/031-04 (£14,200) is now 31 days overdue. We can hold enforcement if the proposed plan is confirmed by 30 July.',
      },
    ],
  },
  {
    id: 'c8',
    lane: 'ops',
    channel: 'Email',
    sender: 'Legal Growth Summit',
    time: '06:50',
    preview: 'Last chance: speaker tickets for the November summit…',
    kind: 'Mass mail',
    pile: 'noise',
    owes: 'them',
    thread: [
      {
        who: 'them',
        at: '06:50',
        body: 'Last chance: speaker tickets for the November summit. Early-bird pricing ends tonight.',
      },
    ],
  },
]

/* --------------------------------------------------------------- Conflicts */

export const conflict = {
  party: 'Brantwood Estates LLP',
  source: 'Raised from the inbox — letter from Hargreaves & Moor, 09:20 today',
  searched: 'Searched clients, adverse parties and related entities — two hits',
  hits: [
    {
      sev: 'red' as const,
      name: 'Brantwood Estates LLP',
      rel: 'Opposing party on live matter 2026/041 — Northstar lease renewal',
    },
    {
      sev: 'amber' as const,
      name: 'Brantwood Retail Ltd',
      rel: 'Same group — shared director (P. Whitcombe) with a 2024 client',
    },
  ],
  status: 'Engagement paused — partner decision required',
  adminSteps: [
    { done: true, text: 'Search run across clients, adverse parties and related entities' },
    { done: true, text: 'Report compiled and attached to the thread' },
    { done: true, text: 'Reply held — nobody can answer the letter while this is open' },
    { done: false, text: 'Waiver letter — drafts only after a partner clears it' },
  ],
  recent: [
    { party: 'Priya Shah', res: 'Clear — no hits', when: 'Today 09:14' },
    { party: 'Elara Health Group', res: 'Cleared with waiver', when: '22 Jul' },
    { party: 'Stanhope Logistics', res: 'Declined — acted for claimant, 2024', when: '18 Jul' },
  ],
}

/* ----------------------------------------------------------------- Clients */

export type Client = {
  id: string
  name: string
  type: 'Company' | 'Individual'
  since: string
  matters: number
  state: string
  admin: [string, string, 'plain' | 'rust' | 'ok'][]
  legal: {
    matters: { ref: string; title: string; status: string }[]
    advice: string
    privilege: string
  }
}

export const clients: Client[] = [
  {
    id: 'northstar',
    name: 'Northstar Foods Ltd',
    type: 'Company',
    since: 'Client since 2023',
    matters: 2,
    state: 'AML 2 of 3',
    admin: [
      ['Engagement letter', 'Signed 22 Jul', 'ok'],
      ['AML verification', '2 of 3 — chase running', 'rust'],
      ['Unbilled time', '£6,150', 'plain'],
      ['Overdue', 'None', 'ok'],
      ['Documents owed', 'Company register extract', 'rust'],
    ],
    legal: {
      matters: [
        { ref: '2026/041', title: 'Commercial lease renewal — Unit 4', status: 'In review' },
        { ref: '2024/187', title: 'Supplier dispute — settled', status: 'Closed' },
      ],
      advice: 'Last advice note 26 Jul — clause 14 break comparison, held for partner sign-off.',
      privilege: '3 privileged notes — partner visibility only.',
    },
  },
  {
    id: 'waverley',
    name: 'Waverley Capital',
    type: 'Company',
    since: 'Client since 2024',
    matters: 1,
    state: 'Clear',
    admin: [
      ['Engagement letter', 'Signed 03 Mar', 'ok'],
      ['AML verification', 'Complete', 'ok'],
      ['Unbilled time', '£11,900', 'plain'],
      ['Overdue', 'None', 'ok'],
      ['Documents owed', 'None', 'ok'],
    ],
    legal: {
      matters: [{ ref: '2026/048', title: 'Series A investment', status: 'Draft ready' }],
      advice: 'Last advice note 24 Jul — subscription agreement mark-up.',
      privilege: '1 privileged note — partner visibility only.',
    },
  },
  {
    id: 'okeke',
    name: 'Amara Okeke',
    type: 'Individual',
    since: 'Client since 2026',
    matters: 1,
    state: 'Clear',
    admin: [
      ['Engagement letter', 'Signed 12 Jun', 'ok'],
      ['AML verification', 'Complete', 'ok'],
      ['Unbilled time', '£2,300', 'plain'],
      ['Overdue', 'None', 'ok'],
      ['Documents owed', 'None', 'ok'],
    ],
    legal: {
      matters: [{ ref: '2026/039', title: 'Employment settlement', status: 'Awaiting client' }],
      advice: 'Last advice note yesterday — staged-payment default clause, draft held.',
      privilege: '2 privileged notes — partner visibility only.',
    },
  },
  {
    id: 'elara',
    name: 'Elara Health Group',
    type: 'Company',
    since: 'Client since 2025',
    matters: 1,
    state: 'Waiver on file',
    admin: [
      ['Engagement letter', 'Signed 09 Jan', 'ok'],
      ['AML verification', 'Complete', 'ok'],
      ['Unbilled time', '£8,750', 'plain'],
      ['Overdue', 'None', 'ok'],
      ['Documents owed', 'None', 'ok'],
    ],
    legal: {
      matters: [{ ref: '2026/052', title: 'Supplier agreement', status: 'Researching' }],
      advice: 'Research note ready — 47 authorities read, waiting on partner approval.',
      privilege: '1 privileged note — partner visibility only.',
    },
  },
]

/* ------------------------------------------------------------------ Matter */

export const matter = {
  ref: '2026/041',
  client: 'Northstar Foods Ltd',
  title: 'Commercial lease renewal — Unit 4, Brantwood Park',
  status: 'In review',
  owner: 'Amelia Osei',
  completion: 'Completion 14 Aug',
}

export const thread: {
  time: string
  day: string
  lane: Lane
  title: string
  body?: string
  action?: string
  goto?: string
}[] = [
  {
    time: '09:12',
    day: 'Today',
    lane: 'legal',
    title: 'Clause 14 flagged for your decision',
    body: 'The break wording differs from the 2023 agreement. Two options prepared, each with the consequence spelled out.',
    action: 'Open the comparison',
    goto: 'compare',
  },
  {
    time: '08:40',
    day: 'Today',
    lane: 'ops',
    title: 'Third reminder sent for the outstanding ID document',
    body: 'Escalates to you at 17:00 if it goes unanswered.',
  },
  {
    time: '16:22',
    day: 'Yesterday',
    lane: 'legal',
    title: 'Research note prepared — 47 authorities read, 6 relevant',
    body: 'Waiting on a partner. Nothing has been sent.',
    action: 'Review the note',
    goto: 'research',
  },
  {
    time: '11:05',
    day: 'Yesterday',
    lane: 'you',
    title: 'Amelia Osei approved the draft heads of terms',
  },
  {
    time: '14:31',
    day: '24 Jul',
    lane: 'ops',
    title: 'Two of three AML documents received and verified',
    body: 'Passport and proof of address cleared. Company register extract still outstanding.',
  },
  {
    time: '10:02',
    day: '23 Jul',
    lane: 'legal',
    title: 'First draft of the heads of terms prepared',
    body: 'Built from firm precedent Lease-Comm-04, with the 2023 terms carried across.',
  },
  {
    time: '09:15',
    day: '22 Jul',
    lane: 'ops',
    title: 'Matter opened. Conflict check clear.',
    body: 'File 2026/041 created and routed to the commercial team.',
  },
  {
    time: '08:58',
    day: '22 Jul',
    lane: 'ops',
    title: 'Client onboarded — engagement letter signed, AML pack requested',
  },
  {
    time: '19:48',
    day: '21 Jul',
    lane: 'ops',
    title: 'Enquiry captured from the website, out of hours',
    body: 'Qualified, acknowledged within two minutes, and put in front of a fee-earner by 09:00.',
  },
]

export const facts = [
  {
    label: 'Parties',
    rows: [
      ['Client', 'Northstar Foods Ltd'],
      ['Landlord', 'Brantwood Estates LLP'],
    ],
  },
  {
    label: 'Key dates',
    rows: [
      ['Heads of terms', '30 Jul 2026'],
      ['Completion', '14 Aug 2026'],
      ['Rent review', '14 Aug 2031'],
    ],
  },
  {
    label: 'Fees and time',
    rows: [
      ['Basis', 'Fixed fee £4,500'],
      ['Recorded', '11.2 hrs'],
      ['Fee burn', '82% — review scope'],
      ['Returned by the system', '6.4 hrs'],
    ],
  },
  {
    label: 'Compliance',
    rows: [
      ['AML', '2 of 3 verified'],
      ['Conflict check', 'Clear'],
      ['Engagement letter', 'Signed 22 Jul'],
    ],
  },
]

/* ---------------------------------------------------------------- Research */

export const run = {
  ref: '2026/041',
  started: '16:02',
  finished: '16:31',
  question:
    'Can Northstar exercise the break clause if the service charge is in dispute at the break date?',
  stats: [
    ['29 min', 'elapsed'],
    ['47', 'authorities read'],
    ['06', 'relevant'],
    ['02', 'adverse'],
  ],
}

export const passes = [
  { scope: 'Landlord and Tenant Act 1954, Part II', read: 12, hit: 2, time: '4m 10s', weight: 0.42 },
  { scope: 'Break clause conditionality — appellate, 2010 to 2026', read: 18, hit: 3, time: '9m 44s', weight: 1 },
  { scope: 'Service charge dispute as a bar to break', read: 9, hit: 1, time: '6m 02s', weight: 0.6 },
  { scope: 'Firm precedent — comparable leases, 2019 to 2026', read: 6, hit: 4, time: '3m 12s', weight: 0.3 },
  { scope: 'Adverse authority sweep', read: 2, hit: 2, time: '5m 23s', weight: 0.22, adverse: true },
]

export const findings = [
  {
    text: 'Conditionality is read strictly, but a break conditioned on material compliance is unlikely to fail on a genuinely disputed service charge alone.',
    cites: ['Landlord and Tenant Act 1954, s.25', 'Avocet Industrial Estates LLP v Merol Ltd [2011] EWHC 3422 (Ch)'],
  },
  {
    text: 'Paying the disputed sum under protest, with the right to recover expressly reserved, is the safer route. It removes the arrears argument without conceding the dispute.',
    cites: ['Marks and Spencer plc v BNP Paribas [2015] UKSC 72'],
  },
  {
    text: 'Two decisions run against us: in both, a modest arrears figure was enough to defeat the break. Worth putting to the client before we commit.',
    cites: ['Avocet Industrial Estates LLP v Merol Ltd [2011] EWHC 3422 (Ch)'],
    adverse: true,
  },
]

/* ------------------------------------------------------------------ Impact */

export const impact = {
  hours: '51.4',
  target: 48,
  actual: 51.4,
  period: '01 – 27 July 2026',
  month: 'Month 3 of 3',
  groups: [
    {
      label: 'Operations',
      rows: [
        ['Document chasing and AML follow-up', 11.8],
        ['Enquiry capture and qualification', 7.2],
        ['Billing and payment chasing', 6.1],
        ['Deadline and key-date checks', 4.4],
        ['Matter opening and onboarding', 3.9],
      ] as [string, number][],
    },
    {
      label: 'Legal',
      rows: [
        ['Research and source checking', 9.6],
        ['First drafts from firm precedent', 5.2],
        ['Document summarisation', 3.2],
      ] as [string, number][],
    },
  ],
  trend: [
    ['Month 1', 22.6],
    ['Month 2', 39.1],
    ['Month 3', 51.4],
  ] as [string, number][],
}

/* ------------------------------------------------------------------ Intake */

export const intake = {
  cols: [
    {
      title: 'New',
      items: [
        {
          name: 'Priya Shah',
          src: 'Web form · 08:41',
          note: 'Warehouse purchase, £1.2m — reply drafted and waiting',
          chip: 'Enquiry',
        },
        {
          name: 'Missed call · 07:52',
          src: 'Phone · +44 7700 900842',
          note: 'Voicemail transcribed: “…calling about assigning our unit lease…” Call-back queued for 09:30.',
          chip: 'Missed call',
        },
      ],
    },
    {
      title: 'Qualified',
      items: [
        {
          name: 'T. Osborne',
          src: 'Email · yesterday',
          note: 'Shareholder dispute — routed to the litigation team, call booked Thursday',
          chip: 'Enquiry',
        },
      ],
    },
    {
      title: 'Conflict-checked',
      items: [
        {
          name: 'Priya Shah',
          src: 'Cleared 09:14',
          note: 'No hits — engagement letter queued for signature',
          chip: 'Clear',
        },
      ],
    },
    {
      title: 'Engaged',
      items: [
        {
          name: 'Marlowe & Finch',
          src: 'Signed 24 Jul',
          note: 'Matter 2026/053 opened, AML pack requested, team notified',
          chip: 'Matter open',
        },
      ],
    },
  ],
  note: 'Every enquiry is answered inside two minutes, office hours or not. Missed calls are transcribed, returned and logged — nothing rings out into nowhere.',
}

/* ----------------------------------------------------------------- Chasing */

export const chasing = [
  {
    what: 'Company register extract',
    from: 'Northstar Foods',
    ref: '2026/041',
    sent: 3,
    next: 'Escalates to Amelia · today 17:00',
    tone: 'rust' as const,
  },
  {
    what: 'Payment plan confirmation',
    from: 'Harborne Developments',
    ref: '2026/031',
    sent: 3,
    next: 'Enforcement letter drafts · 30 Jul',
    tone: 'rust' as const,
  },
  {
    what: 'Signed engagement letter',
    from: 'Priya Shah',
    ref: 'New client',
    sent: 1,
    next: 'Reminder 2 · tomorrow 09:00',
    tone: 'plain' as const,
  },
  {
    what: 'Witness availability',
    from: 'Amara Okeke',
    ref: '2026/039',
    sent: 1,
    next: 'Reminder 2 · 29 Jul',
    tone: 'plain' as const,
  },
  {
    what: 'Review and testimonial request',
    from: 'Kestrel Foods — matter won',
    ref: '2024/112',
    sent: 1,
    next: 'Gentle nudge · 01 Aug, then stop',
    tone: 'plain' as const,
  },
]

/* ----------------------------------------------------------------- Billing */

export const billing = {
  unbilled: [
    ['2026/048 — Waverley Capital', '£11,900'],
    ['2026/052 — Elara Health Group', '£8,750'],
    ['2026/041 — Northstar Foods', '£6,150'],
    ['2026/039 — Amara Okeke', '£2,300'],
  ] as [string, string][],
  invoices: [
    {
      ref: '2026/031-04',
      client: 'Harborne Developments',
      amount: '£14,200',
      age: '31 days overdue',
      tone: 'rust' as const,
      state: 'Third reminder sent · enforcement letter ready',
    },
    {
      ref: '2026/048-02',
      client: 'Waverley Capital',
      amount: '£3,400',
      age: 'Paid today',
      tone: 'ok' as const,
      state: 'Matched from the inbox · allocation waiting for a tap',
    },
    {
      ref: '2026/052-01',
      client: 'Elara Health Group',
      amount: '£5,600',
      age: '12 days out',
      tone: 'plain' as const,
      state: 'Reminder 1 goes Friday · no action needed',
    },
  ],
  note: 'Reminders go out on schedule without anyone remembering to send them. You hear about money only when it is late enough to matter.',
}

/* ------------------------------------------------------------------ Drafts */

export type DraftItem = {
  id: string
  title: string
  ref: string
  source: string
  status: string
  when: string
  body: string
  tracked: string
  checklist?: string[]
}

export const draftsList: DraftItem[] = [
  {
    id: 'd1',
    title: 'Settlement letter — first draft',
    ref: '2026/039 · Amara Okeke',
    source: 'Firm precedent Empl-Set-02',
    status: 'Held for review',
    when: 'Today',
    body: 'We write further to recent negotiations. Our client is prepared to resolve this matter on the terms set out below: payment of £46,000 in two instalments, the first of £26,000 within 14 days of execution; a default clause under which the full outstanding balance becomes immediately payable if any instalment is missed; and mutual confidentiality on the usual terms.',
    tracked: '2 changes against the precedent: instalment structure inserted; default clause strengthened.',
    checklist: [
      'Citations and figures checked against the matter record',
      'Changes against precedent reviewed line by line',
      'Client instructions confirmed — £46,000, two instalments',
    ],
  },
  {
    id: 'd2',
    title: 'Client update — completion timeline',
    ref: '2026/048 · Waverley Capital',
    source: 'Firm precedent Upd-03',
    status: 'Held for review',
    when: 'Today',
    body: 'A short note on where things stand: subscription documents are agreed in principle, disclosure letter drafts are with the founders, and we remain on track to complete on 4 August. Two items sit with you — board minutes approving the allotment, and the signed deed of adherence.',
    tracked: '1 change against the precedent: completion date and outstanding items updated from the matter record.',
  },
  {
    id: 'd3',
    title: 'Legal memo — break clause risk',
    ref: '2026/041 · Northstar Foods',
    source: 'Built from the research run, 47 authorities',
    status: 'Held for review',
    when: 'Today',
    body: 'Question: can the break survive a disputed service charge? Short answer: under the 2023 wording, very likely yes; under the proposed renewal wording, very likely no. The memo sets out the authority for both positions, the two adverse decisions, and the recommended drafting response — the dispute carve-out — with the fallback of payment under protest.',
    tracked: 'Every proposition carries its citation. Adverse authority is flagged, not buried.',
    checklist: [
      'All citations verified against source — including the two adverse',
      'Legislation checked in force — LTA 1954 ss.24–28',
      'Recommendation consistent with the clause comparison',
    ],
  },
  {
    id: 'd4',
    title: 'Document summary — supplier agreement',
    ref: '2026/052 · Elara Health Group',
    source: '38 pages → 2 · clause map attached',
    status: 'Ready',
    when: 'Today',
    body: 'Term: 3 years, auto-renewing. Exclusivity: none, despite the recitals implying it. Liability: capped at 12 months’ fees except data breaches, which are uncapped — flagged. Termination: 90 days’ notice, but the service-credit regime survives termination by two years. Change of control: consent required from the supplier side only — asymmetric, flagged.',
    tracked: 'Two asymmetries flagged for the reviewing lawyer. Page references on every point.',
  },
  {
    id: 'd5',
    title: 'Heads of terms — lease renewal',
    ref: '2026/041 · Northstar Foods',
    source: 'Firm precedent Lease-Comm-04',
    status: 'Approved · sent 23 Jul',
    when: '23 Jul',
    body: 'Approved by Amelia Osei and sent to the landlord’s agents. The 2023 commercial terms were carried across with the rent set at the reviewed figure.',
    tracked: 'Approved with no edits — precedent held.',
  },
]

/* --------------------------------------------------------------- Knowledge */

export const knowledge = {
  query: 'break clause service charge dispute',
  results: [
    {
      type: 'Precedent',
      title: 'Lease-Comm-04 — commercial lease renewal',
      meta: 'Used 14 times · last used 23 Jul',
      snippet:
        'Break conditionality drafted as material-compliance only; service charge disputes expressly carved out of the payment condition…',
    },
    {
      type: 'Past matter',
      title: '2024/112 — Kestrel Foods v LBP Estates',
      meta: 'Closed · outcome favourable',
      snippet:
        'Break upheld despite a disputed service charge; payment was made under protest with the right to recover expressly reserved…',
    },
    {
      type: 'Research note',
      title: 'Break clauses — conditionality sweep',
      meta: '2026/041 · 47 authorities read',
      snippet:
        'Strict-compliance formulations defeat the break on modest arrears in two appellate decisions; material-compliance wording survives…',
    },
    {
      type: 'Partner note',
      title: 'Negotiating break carve-outs',
      meta: 'A. Osei · March 2026',
      snippet:
        'Landlords accept a genuine-dispute carve-out where the tenant offers a longer notice period in exchange…',
    },
    {
      type: 'Legislation',
      title: 'Landlord and Tenant Act 1954, ss.24–28',
      meta: 'In force · checked today',
      snippet:
        'Security of tenure and renewal machinery — the sections the renewal terms have to live inside…',
    },
    {
      type: 'Guide',
      title: 'How we open a matter — new starter guide',
      meta: 'Firm handbook · updated Jun 2026',
      snippet:
        'Conflict check first, engagement letter second, AML pack third. The system runs the order; this explains why…',
    },
  ],
  note: 'Answers come from the firm’s own work first — precedents, past matters, partner notes — then verified public sources. Nothing is invented, everything is linked.',
}

/* ----------------------------------------------------------------- Compare */

export const compare = {
  clause: 'Clause 14 — Break option',
  ref: 'Matter 2026/041 · Northstar Foods',
  left: {
    label: '2023 signed lease',
    text: 'The Tenant may terminate this Lease on the Break Date by giving not less than six months’ written notice, provided the Tenant has materially complied with its obligations under this Lease.',
    mark: 'materially complied with its obligations',
  },
  right: {
    label: 'Proposed renewal draft',
    text: 'The Tenant may terminate this Lease on the Break Date by giving not less than six months’ written notice, provided all sums due under this Lease have been paid in full at the Break Date.',
    mark: 'all sums due under this Lease have been paid in full',
  },
  risk: 'The new wording turns any disputed service charge into a bar on the break — the exact trap the research run flagged. In two appellate decisions, a modest arrears figure was enough to defeat a break drafted this way.',
  options: [
    {
      title: 'Hold the 2023 wording',
      consequence:
        'The break survives a genuine dispute. The landlord may push back — the firm’s own negotiation notes say they concede when offered a longer notice period.',
    },
    {
      title: 'Accept, with a dispute carve-out',
      consequence:
        'Add “save for sums genuinely disputed in good faith”. The landlord keeps payment certainty; the trap is removed.',
    },
  ],
}

/* -------------------------------------------------------------------- Team */

export type Person = {
  id: string
  initials: string
  name: string
  role: string
  dept: string
  feeEarner: boolean
  load: number
  matters: number
  away?: string
  tasks: { title: string; ref: string; state: 'In progress' | 'Waiting' | 'Done today' }[]
}

export const team: Person[] = [
  {
    id: 'ao',
    initials: 'AO',
    name: 'Amelia Osei',
    role: 'Managing partner',
    dept: 'Commercial',
    feeEarner: true,
    load: 0.72,
    matters: 6,
    tasks: [
      { title: 'Clause 14 decision — lease renewal', ref: '2026/041', state: 'In progress' },
      { title: 'Approve research note', ref: '2026/052', state: 'Waiting' },
      { title: 'Sign off settlement letter', ref: '2026/039', state: 'Waiting' },
    ],
  },
  {
    id: 'mk',
    initials: 'MK',
    name: 'Marcus Kade',
    role: 'Associate',
    dept: 'Commercial',
    feeEarner: true,
    load: 0.88,
    matters: 9,
    tasks: [
      { title: 'Disclosure letter mark-up', ref: '2026/048', state: 'In progress' },
      { title: 'Completion checklist', ref: '2026/048', state: 'In progress' },
      { title: 'Board minutes chase', ref: '2026/048', state: 'Done today' },
    ],
  },
  {
    id: 'tn',
    initials: 'TN',
    name: 'Tolu Nwosu',
    role: 'Associate',
    dept: 'Employment & disputes',
    feeEarner: true,
    load: 0.55,
    matters: 5,
    away: 'Back Thursday — court leave',
    tasks: [
      { title: 'Settlement schedule redraft', ref: '2026/039', state: 'Waiting' },
      { title: 'Witness availability chase', ref: '2026/039', state: 'In progress' },
    ],
  },
  {
    id: 'dw',
    initials: 'DW',
    name: 'Dana Whitfield',
    role: 'Trainee',
    dept: 'Commercial',
    feeEarner: true,
    load: 0.6,
    matters: 4,
    tasks: [
      { title: 'Bundle index — supplier agreement', ref: '2026/052', state: 'In progress' },
      { title: 'AML pack verification', ref: '2026/041', state: 'Done today' },
    ],
  },
  {
    id: 'sc',
    initials: 'SC',
    name: 'Sam Carter',
    role: 'Office manager',
    dept: 'Operations',
    feeEarner: false,
    load: 0.64,
    matters: 0,
    tasks: [
      { title: 'Month-end billing run prep', ref: 'Firm-wide', state: 'In progress' },
      { title: 'Engagement letter — Priya Shah', ref: 'New client', state: 'Waiting' },
    ],
  },
]

export const teamAttention = [
  {
    tone: 'rust' as const,
    text: 'Fixed fee on 2026/041 is 82% consumed with completion three weeks out — review scope before more hours land on it.',
    action: 'Open the matter',
    goto: 'matter',
  },
  {
    tone: 'plain' as const,
    text: 'Tolu is on court leave to Thursday with two live tasks on 2026/039 — one tap reassigns them to Marcus with the deadline chain intact.',
    action: 'Reassign both',
    goto: null,
  },
]

/* ------------------------------------------------------------- Performance */

export const performance = {
  period: 'July 2026 · month to date',
  rows: [
    { id: 'ao', name: 'Amelia Osei', recorded: 118, billed: '£38,400', collected: '£31,200', util: 0.78, origination: '£142k · 3 clients' },
    { id: 'mk', name: 'Marcus Kade', recorded: 142, billed: '£31,900', collected: '£27,300', util: 0.91, origination: '£18k · 1 client' },
    { id: 'tn', name: 'Tolu Nwosu', recorded: 96, billed: '£19,600', collected: '£19,600', util: 0.62, origination: '—' },
    { id: 'dw', name: 'Dana Whitfield', recorded: 121, billed: '£12,100', collected: '£9,800', util: 0.74, origination: '—' },
  ],
  portfolio: {
    label: 'Your portfolio — Amelia Osei',
    rows: [
      ['Clients', '4 active'],
      ['Matters', '6 open'],
      ['Work in progress', '£21,400'],
      ['Billed this quarter', '£96,700'],
      ['Team queue', '11 open tasks'],
    ] as [string, string][],
  },
  lockup: {
    days: 41,
    target: 30,
    line: 'Lock-up 41 days against a 30-day target — £14,200 of it is one invoice. Chasing is already running.',
  },
  reviews: [
    { what: 'Settlement letter — AI first draft', who: 'Reviewed by AO', when: 'Today' },
    { what: 'Research note 2026/052 — 47 authorities', who: 'Approved by AO', when: 'Yesterday' },
    { what: 'Heads of terms — MK draft', who: 'Reviewed by AO', when: '23 Jul' },
    { what: 'Disclosure letter — DW draft', who: 'Reviewed by MK', when: '22 Jul' },
  ],
  captureNote:
    'Hours are captured passively from email, calls and documents as work happens — nobody reconstructs a timesheet at 7pm. Recorded time is there to be reviewed, not remembered.',
  sensitivityNote:
    'Partner-only view. Supervision of junior work is a regulatory duty — this page is the record that it happened, not a surveillance tool.',
}

/* --------------------------------------------------------------- Registers */

export const registers = {
  limitation: [
    { matter: '2026/039 · Amara Okeke', event: 'Settlement response window closes', date: '30 Jul 2026', left: '2 days', backstop: 'AO', tone: 'rust' as const },
    { matter: '2026/041 · Northstar Foods', event: 'Skeleton arguments — 7 days before hearing', date: '07 Aug 2026', left: '10 days', backstop: 'MK', tone: 'plain' as const },
    { matter: '2025/201 · Kestrel Foods', event: 'Limitation — contract claim expires', date: '03 Mar 2027', left: '7 months', backstop: 'AO', tone: 'plain' as const },
  ],
  undertakings: [
    { to: 'Hargreaves & Moor', what: 'Hold completion monies pending registration', given: '24 Jul', status: 'Open · discharge on registration', tone: 'plain' as const },
    { to: 'Lloyds Bank plc', what: 'Redeem existing charge on completion', given: '22 Jul', status: 'Open · funds allocated', tone: 'plain' as const },
  ],
  complaints: [
    { ref: 'C-2026-02', stage: 'Stage 1 response due', due: '05 Aug', owner: 'AO', tone: 'plain' as const },
  ],
  note: 'Three registers every regulated firm must keep, out of spreadsheets and onto rails. Every entry has a named backstop; nothing expires quietly.',
}

/* ------------------------------------------------------------------ Portal */

export const portal = {
  client: 'Northstar Foods Ltd',
  matterLine: 'Commercial lease renewal — Unit 4, Brantwood Park',
  status: 'In review — heads of terms with the landlord',
  next: 'Next step: landlord response expected by 30 Jul. We chase it so you don’t have to.',
  items: [
    { kind: 'Document', text: 'Engagement letter — signed electronically 22 Jul', state: 'Done' },
    { kind: 'Document', text: 'Company register extract — still needed from you', state: 'Waiting on you' },
    { kind: 'Invoice', text: 'Invoice 2026/041-01 — £2,250 · paid 24 Jul', state: 'Paid' },
    { kind: 'Message', text: '“Passport received and verified — one document left on the pack.”', state: 'Today 08:15' },
  ],
  note: 'Status updates post themselves when the matter moves — the client stops phoning reception for news, and nobody retypes an update email. Secure messages, documents and payment live in one place.',
}

/* --------------------------------------------------------------- Documents */

export const documents = {
  files: [
    { name: '2026-041_Lease_HeadsOfTerms_v3.docx', meta: 'Filed from Drafts · 23 Jul · v3 of 3', kind: 'Draft' },
    { name: '2026-041_AML_Passport_DAdeyemi.pdf', meta: 'Filed from WhatsApp · today 08:12 · verified', kind: 'KYC' },
    { name: '2026-041_Lease_2023_signed.pdf', meta: 'Uploaded at matter open · 22 Jul', kind: 'Source' },
    { name: '2026-039_Settlement_Letter_v1.docx', meta: 'Filed from Drafts · today · awaiting approval', kind: 'Draft' },
    { name: '2026-052_SupplierAgreement_summary.pdf', meta: 'Generated summary · 38 pages → 2 · today', kind: 'Summary' },
  ],
  note: 'Everything that arrives — email, WhatsApp, drafts, uploads — is named to the firm’s convention and filed to its matter automatically. Version history is kept; nothing lives in a personal downloads folder.',
}

/* ---------------------------------------------------------------- Commands */

export const commands = [
  ['Open the inbox', 'Every channel in one queue — see what owes a reply'],
  ['Open a matter', 'Jump straight to any file by client or reference'],
  ['Run a conflict check', 'Search a party against clients and adverse parties'],
  ['Start a research run', 'Ask a question, get a sourced note back'],
  ['Draft from precedent', 'Pick a precedent, produce a first draft'],
  ['Assign work', 'Hand a task to a person or a department'],
  ['See the team’s load', 'Who is carrying what, and who has room'],
  ['Chase a document', 'Queue a reminder and set the escalation'],
  ['Raise an invoice', 'Bill recorded time on a matter'],
  ['This month’s hours', 'The measured saving against the baseline'],
]

