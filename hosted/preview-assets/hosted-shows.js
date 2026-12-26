const hostedDates = $('#hosted-dates');
const detail = $('#detail');

function showDetails(show) {
  const content = $('#event', detail);
  const title = document.createElement('h2');
  title.textContent = show.venue;
  const summary = document.createElement('p');
  summary.textContent = [dateLabel(show.day), show.street, show.city, show.time && timeLabel(show.time),
    show.time && show.zone].filter(Boolean).join(' · ');
  const calendar = document.createElement('button');
  calendar.className = 'btn primary';
  calendar.textContent = 'Save calendar file';
  calendar.onclick = () => {
    const clean = value => String(value).replace(/[\\,;]/g, '\\$&').replace(/[\r\n]+/g, ' ');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bad Rebel Souls//Shows//EN',
      'BEGIN:VEVENT', 'UID:' + show.id + '-badrebelsouls@badrebelsouls.com', 'DTSTAMP:' + stamp,
      show.utc ? 'DTSTART:' + show.utc : 'DTSTART;VALUE=DATE:' + show.day.replaceAll('-', ''),
      'SUMMARY:' + clean('Bad Rebel Souls at ' + show.venue),
      'LOCATION:' + clean([show.venue, show.street, show.city].filter(Boolean).join(', ')),
      'END:VEVENT', 'END:VCALENDAR', ''];
    const url = URL.createObjectURL(new Blob([lines.join('\r\n')], {type:'text/calendar'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Bad-Rebel-Souls-' + show.day + '.ics';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };
  content.replaceChildren(title, summary, calendar);
  if (show.source && /^https:\/\//i.test(show.source)) {
    const link = document.createElement('a');
    link.href = show.source;
    link.className = 'text-link';
    link.rel = 'noopener noreferrer';
    link.target = '_blank';
    link.textContent = 'Official event listing';
    content.append(link);
  }
  detail.showModal();
}

$('.close', detail).onclick = () => detail.close();
async function loadHostedShows() {
  try {
    const {shows} = await request('/api/schedule');
    if (!shows.length) return;
    const rows = shows.map(show => {
      const row = document.createElement('article');
      row.className = 'show';
      const title = document.createElement('h2');
      title.textContent = show.venue;
      const date = document.createElement('p');
      date.textContent = dateLabel(show.day);
      const place = document.createElement('p');
      place.textContent = show.city;
      const button = document.createElement('button');
      button.className = 'btn small';
      button.textContent = 'Details';
      button.onclick = () => showDetails(show);
      row.append(date, title, place, button);
      return row;
    });
    hostedDates.replaceChildren(...rows);
    hostedDates.hidden = false;
    $('#no-upcoming-shows').hidden = true;
  } catch {
    // Leave the existing show listing visible when booking is disabled or unavailable.
  }
}
loadHostedShows();
