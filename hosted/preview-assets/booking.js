const booking = $('#booking'), form = $('#inquiry'), fields = form.elements;
let schedule, step = 1, saving = false, submission;

function checkDate() {
  const day = fields.day.value;
  const message = !day ? '' : day < fields.day.min ? 'Choose today or a future date.' :
    schedule?.unavailable.includes(day) ? 'That date is unavailable.' : '';
  fields.day.setCustomValidity(message);
  $('#date-check').textContent = message;
}

function showStep(next) {
  step = next;
  for (const [selector, visible] of [['#event-step', next === 1], ['#contact-step', next === 2]]) {
    $(selector).hidden = !visible;
    $$('input,select,textarea', $(selector)).forEach(input => { input.disabled = !visible; });
  }
  $('#progress').textContent = 'Booking step ' + next + ' of 2';
  $('#step-heading').textContent = next === 1 ? 'Book the band' : 'Your contact details';
  $('#previous').hidden = next === 1;
  $('#advance').textContent = next === 1 ? 'Continue' : 'Submit inquiry';
  $('#failure').textContent = '';
  $('#step-heading').focus();
}

async function openBooking() {
  if (booking.open) return;
  $('#receipt').hidden = true;
  form.hidden = false;
  booking.showModal();
  showStep(1);
  $('#advance').disabled = true;
  try {
    schedule = await request('/api/schedule');
    if (schedule.staging !== true) throw new Error('Booking is unavailable.');
    const selected = fields.kind.value;
    fields.kind.replaceChildren(new Option('Choose type', ''), ...schedule.kinds.map(kind => new Option(kind, kind)));
    fields.kind.value = selected;
    fields.day.min = schedule.today;
    $('#booking-test-notice').hidden = !schedule.staging;
    checkDate();
    $('#advance').disabled = false;
  } catch (error) {
    $('#failure').textContent = error.message;
  }
}

fields.day.oninput = checkDate;
$$('[data-book]').forEach(button => { button.onclick = openBooking; });
$('.close', booking).onclick = () => { if (!saving) booking.close(); };
$('#done').onclick = () => booking.close();
booking.oncancel = event => { if (saving) event.preventDefault(); };
$('#previous').onclick = () => showStep(1);
form.onsubmit = async event => {
  event.preventDefault();
  if (saving) return;
  if (step === 1) {
    $('#recap').textContent = [dateLabel(fields.day.value), fields.venue.value, fields.city.value].join(' · ');
    showStep(2);
    return;
  }

  submission ??= crypto.randomUUID();
  const data = Object.fromEntries($$('input,select,textarea', form).map(field => [field.name, field.value.trim()]));
  saving = true;
  const buttons = [$('#advance'), $('#previous'), $('.close', booking)];
  buttons.forEach(button => { button.disabled = true; });
  $('#failure').textContent = '';
  try {
    const {id} = await request('/api/inquire', {...data, submission});
    $('#reference').textContent = 'Inquiry BRS-' + String(id).padStart(4, '0');
    $('#saved-event').textContent = $('#recap').textContent;
    form.reset();
    submission = undefined;
    form.hidden = true;
    $('#receipt').hidden = false;
    $('#receipt h2').focus();
  } catch (error) {
    if (error.message.includes('date is unavailable')) {
      if (!schedule.unavailable.includes(data.day)) schedule.unavailable.push(data.day);
      showStep(1);
      checkDate();
    }
    $('#failure').textContent = error.message;
  } finally {
    buttons.forEach(button => { button.disabled = false; });
    saving = false;
  }
};

async function enableRehearsalBooking() {
  try {
    const availability = await request('/api/schedule');
    if (availability.staging !== true) return;
    $('#booking-status-heading').textContent = 'Booking inquiries';
    $('#booking-availability').textContent = 'Private rehearsal. Use synthetic details only. An inquiry does not reserve the date.';
    $('[data-book]').hidden = false;
    $('#hero-booking strong').textContent = 'Book the Band';
    $('#band-booking-label').textContent = 'Book the Band';
  } catch {
    // Preserve the static booking-unavailable state until the preview API is ready.
  }
}
enableRehearsalBooking();