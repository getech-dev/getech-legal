'use strict';
const contactForm = document.getElementById('contact-form');
const submitButton = document.getElementById('contact-submit');
const contactStatus = document.getElementById('contact-status');
let submissionId = crypto.randomUUID();
let previousPayload = '';
let sending = false;
contactForm.hidden = false;
contactForm.querySelector('a[href="#campaign-privacy"]').addEventListener('click', () => {
  document.getElementById('campaign-privacy').open = true;
});
contactForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (sending || !contactForm.reportValidity()) return;
  const fields = new FormData(contactForm);
  const payload = { name: fields.get('name').trim(), email: fields.get('email').trim(), message: fields.get('message').trim(), website: fields.get('website') };
  const serialized = JSON.stringify(payload);
  if (previousPayload && previousPayload !== serialized) submissionId = crypto.randomUUID();
  previousPayload = serialized;
  sending = true;
  contactForm.querySelectorAll('input, textarea').forEach(field => { field.readOnly = true; });
  submitButton.disabled = true;
  submitButton.textContent = 'Sending…';
  contactForm.setAttribute('aria-busy', 'true');
  contactStatus.hidden = false;
  contactStatus.textContent = 'Sending your enquiry…';
  let delivered = false;
  try {
    const response = await fetch('/api/contact', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, requestId: submissionId }), signal: AbortSignal.timeout(20000),
    });
    const result = await response.json();
    delivered = response.ok && result.ok === true;
    contactStatus.textContent = typeof result.message === 'string' ? result.message : 'We could not confirm delivery. Please try again or email contact@getech.dev.';
    if (delivered) {
      contactForm.reset();
      submitButton.textContent = 'Enquiry sent';
    }
  } catch {
    contactStatus.textContent = 'We could not confirm delivery. Your message is still here. Please check your connection and try again, or email contact@getech.dev.';
  } finally {
    sending = false;
    contactForm.querySelectorAll('input, textarea').forEach(field => { field.readOnly = false; });
    contactForm.setAttribute('aria-busy', 'false');
    if (!delivered) { submitButton.disabled = false; submitButton.textContent = 'Send enquiry'; }
    contactStatus.focus();
  }
});
