'use strict';

// All content and event labels are local constants, never extracted from customer input.
const stages = [
  { label: 'ENQUIRY RECEIVED', title: 'The request arrives.\nThe chasing doesn’t have to.', copy: 'An email and two attachments become a job record. Missing access details are flagged, and a reply is drafted for your office.', before: 'Someone reads, copies and chases.', after: 'A review-ready request, in the right place.', document: 'New request organised', items: ['Site address attached to the job', 'Drawings linked to the source email', 'Missing access details flagged'], human: 'Your office approves the first reply.' },
  { label: 'QUOTE PREPARED', title: 'Give your estimator\na head start.', copy: 'Approved templates and the job details become a draft quote pack. Uncertain quantities stay flagged, with the original documents one click away.', before: 'Rebuild a quote from the last job.', after: 'Start from an organised, traceable draft.', document: 'Quote pack ready for review', items: ['Approved scope template selected', 'Source drawings and exclusions linked', 'Uncertain quantities highlighted'], human: 'Your estimator approves scope, quantities and price.' },
  { label: 'HANDOVER ORGANISED', title: 'The right information.\nBefore the crew leaves.', copy: 'Once the quote is approved, the job details pass to your scheduling system. Your coordinator confirms people, equipment and access before release.', before: 'Copy the details into another system.', after: 'An approved handover, ready to schedule.', document: 'Handover checklist prepared', items: ['Approved quote linked to job', 'Access and equipment needs collected', 'Crew briefing prepared'], human: 'Your coordinator confirms the schedule and crew.' },
  { label: 'JOB RECORD UPDATED', title: 'Site notes belong\nwith the job.', copy: 'Completion notes, photos and requested changes are organised into the job record. Customer updates are drafted from confirmed information.', before: 'Hunt through messages for the latest update.', after: 'The office sees the record and the exceptions.', document: 'Completion evidence organised', items: ['Site notes linked to the job', 'Photos and completion record collected', 'Unapproved changes kept separate'], human: 'Your supervisor confirms completion and changes.' },
  { label: 'INVOICE PACK PREPARED', title: 'The crew finished.\nNow the office can finish.', copy: 'Approved work and completion evidence are assembled for accounts. The invoice stays a draft until your team checks it against the agreed scope.', before: 'Wait for someone to find the job sheet.', after: 'A checked evidence pack for accounts.', document: 'Invoice draft ready for review', items: ['Approved quote and changes linked', 'Completion evidence included', 'Duplicate invoice check completed'], human: 'Your accounts team approves invoice release.' },
  { label: 'FOLLOW-UP QUEUED', title: 'Follow up with context.\nNot another spreadsheet.', copy: 'The accounting system is checked before a follow-up is drafted. Paid or disputed invoices stay out of the reminder queue and exceptions reach your team.', before: 'Chase from an out-of-date list.', after: 'A current, reviewed follow-up queue.', document: 'Follow-up queue reconciled', items: ['Payment status checked at source', 'Disputes routed to a named person', 'Approved reminder draft prepared'], human: 'Your team controls collections policy and messages.' }
];
const buttons = [...document.querySelectorAll('[data-step]')];
let currentStage = 0;
function renderStage(index) {
  currentStage = index;
  const stage = stages[index];
  buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  document.getElementById('stage-label').textContent = `0${index + 1} / ${stage.label}`;
  const heading = document.getElementById('stage-title');
  heading.replaceChildren();
  stage.title.split('\n').forEach((line, i) => { if (i) heading.append(document.createElement('br')); heading.append(document.createTextNode(line)); });
  for (const [id, value] of Object.entries({ 'stage-copy': stage.copy, 'stage-before': stage.before, 'stage-after': stage.after, 'document-title': stage.document, 'document-number': `0${index + 1}`, 'stage-human': stage.human })) document.getElementById(id).textContent = value;
  document.getElementById('document-items').replaceChildren(...stage.items.map(text => { const li = document.createElement('li'); li.textContent = text; return li; }));
  document.getElementById('next-stage').textContent = index === 5 ? 'Start again ↺' : `Next: ${buttons[index + 1].textContent.replace(/^\d+/, '')} →`;
  const panel = document.getElementById('stage-panel');
  panel.classList.remove('changed');
  requestAnimationFrame(() => panel.classList.add('changed'));
  track('workflow_step', { stage: String(index + 1) });
}
buttons.forEach((button, index) => button.addEventListener('click', () => renderStage(index)));
document.getElementById('next-stage')?.addEventListener('click', () => renderStage((currentStage + 1) % stages.length));
document.querySelectorAll('a[href="#definitions"]').forEach(link => link.addEventListener('click', () => {
  document.getElementById('definitions').open = true;
}));
if (location.hash === '#definitions' && document.getElementById('definitions')) document.getElementById('definitions').open = true;

const pagePath = location.pathname === '/contact' ? '/contact' : '/';
const pageTitle = pagePath === '/contact' ? 'Contact | Getech for Contractors' : 'Getech for Contractors';
const analyticsId = 'G-NJKN9BQRNL';
const privacySignal = navigator.globalPrivacyControl === true;
const preferenceKey = 'getech-contractors-analytics-v1';
const consentDialog = document.getElementById('consent-dialog');
let consent = false;
let analyticsLoaded = false;
let settingsOpener = null;
function readPreference() {
  try {
    const value = JSON.parse(localStorage.getItem(preferenceKey));
    if (value && typeof value.accepted === 'boolean' && value.expires > Date.now()) return value.accepted;
  } catch { /* Browsing still works if device storage is unavailable. */ }
  return null;
}
function savePreference(accepted) {
  try {
    localStorage.setItem(preferenceKey, JSON.stringify({ accepted, expires: Date.now() + 180 * 86400000 }));
    return true;
  } catch { return false; }
}
function loadAnalytics() {
  if (!consent || privacySignal || analyticsLoaded) return;
  analyticsLoaded = true;
  window[`ga-disable-${analyticsId}`] = false;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  window.gtag('consent', 'update', { analytics_storage: 'granted' });
  window.gtag('js', new Date());
  // Never send incoming query strings, fragments or arbitrary referrers.
  window.gtag('config', analyticsId, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false, cookie_domain: 'none', cookie_prefix: 'gt_contractors', cookie_expires: 15552000, page_location: `https://contractors.getech.dev${pagePath}`, page_referrer: '' });
  window.gtag('event', 'page_view', { page_location: `https://contractors.getech.dev${pagePath}`, page_title: pageTitle, page_referrer: '', campaign_vertical: 'contractors' });
  // Local QA exercises the event queue without sending test visits to the live property.
  if (location.hostname !== 'contractors.getech.dev') return;
  const script = document.createElement('script');
  script.id = 'campaign-analytics';
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${analyticsId}`;
  document.head.append(script);
}
const allowedEvents = new Set(['booking_intent', 'review_interest', 'email_intent', 'package_expand', 'workflow_step']);
function track(event, parameters) {
  if (!consent || privacySignal || !allowedEvents.has(event) || typeof window.gtag !== 'function') return;
  window.gtag('event', event, { ...parameters, campaign_vertical: 'contractors', transport_type: 'beacon' });
}
document.querySelectorAll('[data-event]').forEach(link => link.addEventListener('click', () => track(link.dataset.event, { location: link.dataset.location })));
document.querySelectorAll('[data-package]').forEach(details => details.addEventListener('toggle', () => { if (details.open) track('package_expand', { package: details.dataset.package }); }));
function openPreferences(opener = null) {
  settingsOpener = opener;
  if (!consentDialog.open) consentDialog.showModal();
}
function closePreferences() {
  consentDialog.close();
  settingsOpener?.focus();
}
consentDialog.addEventListener('close', () => settingsOpener?.focus());
function choose(accepted) {
  accepted = accepted && !privacySignal;
  const persisted = savePreference(accepted);
  if (!persisted) {
    const notice = document.getElementById('privacy-status');
    notice.hidden = false;
    notice.textContent = 'Your analytics choice applies to this page. Device storage is unavailable, so it could not be saved for future visits.';
  }
  consent = accepted;
  if (accepted) {
    window[`ga-disable-${analyticsId}`] = false;
    if (analyticsLoaded) window.gtag('consent', 'update', { analytics_storage: 'granted' });
    else loadAnalytics();
  } else {
    window[`ga-disable-${analyticsId}`] = true;
    // Remove only host-scoped cookies created by this campaign, preserving the legal site.
    document.cookie.split(';').forEach(cookie => {
      const name = cookie.split('=')[0].trim();
      if (name === 'gt_contractors_ga' || name === 'gt_contractors_ga_NJKN9BQRNL') document.cookie = `${name}=; Max-Age=0; path=/; SameSite=Lax`;
    });
    document.getElementById('campaign-analytics')?.remove();
    if (analyticsLoaded && persisted) {
      // Unload already-executed third-party code rather than leaving measurement listeners running.
      closePreferences();
      location.reload();
      return;
    }
  }
  closePreferences();
}
document.getElementById('accept-analytics').addEventListener('click', () => choose(true));
document.getElementById('reject-analytics').addEventListener('click', () => choose(false));
document.getElementById('close-consent').addEventListener('click', closePreferences);
document.getElementById('cookie-settings').addEventListener('click', event => openPreferences(event.currentTarget));
const preference = readPreference();
consent = preference === true && !privacySignal;
if (consent) loadAnalytics();
else if (preference === null && !privacySignal) openPreferences();
if (privacySignal) {
  document.getElementById('accept-analytics').disabled = true;
  document.getElementById('consent-copy').textContent = 'Your browser’s Global Privacy Control signal keeps optional analytics off. No Google Analytics tag will load. You can still use the page and booking links.';
}
