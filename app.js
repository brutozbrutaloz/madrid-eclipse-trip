const COMPLETED_KEY = 'madrid-completed-events';
const TATTOO_FILTER = 'tattoo';

function loadCompletedEvents() {
  try {
    const stored = JSON.parse(localStorage.getItem(COMPLETED_KEY) || '[]');
    return new Set(Array.isArray(stored) ? stored.filter(id => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

const state = {
  data: null,
  selected: localStorage.getItem('madrid-selected-day') || '2026-08-12',
  completed: loadCompletedEvents(),
  map: null,
  layers: new Map(),
  markerByEvent: new Map()
};

const els = {
  filters: document.querySelector('#day-filters'),
  list: document.querySelector('#schedule-list'),
  title: document.querySelector('#schedule-title'),
  summary: document.querySelector('#schedule-summary'),
  eclipse: document.querySelector('#eclipse-brief'),
  transport: document.querySelector('#transport'),
  sources: document.querySelector('#sources'),
  template: document.querySelector('#event-template')
};

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
}

function euro(value) {
  return value === 0 ? 'kostenlos' : `ca. ${Number(value).toLocaleString('de-DE')} €`;
}

function mapsLink(event) {
  return `https://www.google.com/maps/search/?api=1&query=${event.lat},${event.lon}`;
}

function initMap() {
  state.map = L.map('map', { zoomControl: false, minZoom: 4 }).setView([40.4168, -3.7038], 11);
  L.control.zoom({ position: 'bottomright' }).addTo(state.map);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(state.map);
}

function markerIcon(number, color, eclipse = false) {
  return L.divIcon({
    className: `numbered-pin${eclipse ? ' eclipse' : ''}`,
    html: `<span style="--marker-color:${color}"><b>${number}</b></span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 28],
    popupAnchor: [0, -29]
  });
}

function popup(event) {
  return `<div class="popup-time">${event.start}–${event.end}</div><div class="popup-title">${escapeHtml(event.title)}</div><div>${escapeHtml(event.place)}</div><p>${escapeHtml(event.note)}</p><a class="popup-link" href="${mapsLink(event)}" target="_blank" rel="noreferrer">In Google Maps öffnen ↗</a>`;
}

function tattooPopup(stop) {
  const routeTime = stop.walkFromPreviousMinutes ? `${stop.walkFromPreviousMinutes} Min. Fußweg` : 'Start';
  const note = stop.kind === 'studio' ? stop.walkInNote : stop.note;
  return `<div class="popup-time">${routeTime}</div><div class="popup-title">${escapeHtml(stop.title)}</div><div>${escapeHtml(stop.address)}</div><p>${escapeHtml(note)}</p><a class="popup-link" href="${mapsLink(stop)}" target="_blank" rel="noreferrer">In Google Maps öffnen ↗</a>`;
}

function buildMapLayers() {
  state.data.days.forEach(day => {
    const group = L.layerGroup();
    const mapped = day.events.filter(event => Number.isFinite(event.lat) && Number.isFinite(event.lon));
    mapped.forEach((event, index) => {
      const marker = L.marker([event.lat, event.lon], { icon: markerIcon(index + 1, day.color, event.type === 'eclipse') })
        .bindPopup(popup(event));
      marker.addTo(group);
      state.markerByEvent.set(event.id, marker);

      const next = mapped[index + 1];
      if (!next || (event.lat === next.lat && event.lon === next.lon)) return;
      L.polyline([[event.lat, event.lon], [next.lat, next.lon]], {
        color: day.color,
        weight: 2.5,
        opacity: .7,
        dashArray: event.modeToNext === 'transit' ? '7 8' : null,
        interactive: false
      }).addTo(group);
    });
    state.layers.set(day.date, group);
  });

  const tour = state.data.tattooTour;
  const tattooGroup = L.layerGroup();
  tour.stops.forEach((stop, index) => {
    const marker = L.marker([stop.lat, stop.lon], { icon: markerIcon(index + 1, tour.color) })
      .bindPopup(tattooPopup(stop));
    marker.addTo(tattooGroup);
    state.markerByEvent.set(stop.id, marker);

    const next = tour.stops[index + 1];
    if (!next) return;
    L.polyline([[stop.lat, stop.lon], [next.lat, next.lon]], {
      color: tour.color,
      weight: 3,
      opacity: .8,
      interactive: false
    }).addTo(tattooGroup);
  });
  state.layers.set(TATTOO_FILTER, tattooGroup);
}

function selectedDays() {
  return state.selected === 'all' ? state.data.days : state.data.days.filter(day => day.date === state.selected);
}

function fitVisible() {
  const points = state.selected === TATTOO_FILTER
    ? state.data.tattooTour.stops.map(stop => [stop.lat, stop.lon])
    : selectedDays().flatMap(day => day.events.filter(event => Number.isFinite(event.lat)).map(event => [event.lat, event.lon]));
  if (points.length) state.map.fitBounds(points, { padding: [35, 35], maxZoom: state.selected === 'all' ? 9 : 13 });
}

function renderMap() {
  state.layers.forEach(layer => state.map.removeLayer(layer));
  if (state.selected === TATTOO_FILTER) state.layers.get(TATTOO_FILTER).addTo(state.map);
  else selectedDays().forEach(day => state.layers.get(day.date).addTo(state.map));
  window.setTimeout(() => { state.map.invalidateSize(); fitVisible(); }, 50);
}

function renderFilters() {
  els.filters.replaceChildren();
  state.data.days.forEach(day => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'day-filter';
    button.dataset.dayFilter = day.date;
    button.textContent = day.label.replace(/, \d+\. August/, '');
    button.title = day.theme;
    els.filters.append(button);
    if (day.date === '2026-08-11') {
      const tattooButton = document.createElement('button');
      tattooButton.type = 'button';
      tattooButton.className = 'day-filter tattoo-filter';
      tattooButton.dataset.dayFilter = TATTOO_FILTER;
      tattooButton.textContent = state.data.tattooTour.label;
      tattooButton.title = state.data.tattooTour.title;
      els.filters.append(tattooButton);
    }
  });
  document.querySelectorAll('[data-day-filter]').forEach(button => {
    button.classList.toggle('active', button.dataset.dayFilter === state.selected);
    button.setAttribute('aria-pressed', button.dataset.dayFilter === state.selected ? 'true' : 'false');
  });
}

function renderEclipse() {
  const e = state.data.eclipse;
  const show = state.selected === 'all' || state.selected === '2026-08-12';
  els.eclipse.classList.toggle('visible', show);
  els.eclipse.innerHTML = `
    <p class="kicker">12 AUG · GEPRÜFTER TOTALITÄTSSTANDORT</p>
    <h2>${escapeHtml(e.primary)}</h2>
    <div class="totality-time">20:31:16—20:32:23</div>
    <p>${escapeHtml(e.why)} Die Sonne steht nur ${escapeHtml(e.officialLocalTimesCEST.sunElevation)} hoch – freie Sicht Richtung West-Nordwest ist entscheidend.</p>
    <p><strong>Sicherheit:</strong> ${escapeHtml(e.safety)}</p>
    <p class="alert-line"><strong>Nicht Cercedilla:</strong> ${escapeHtml(e.rejectedOption)} <a href="${e.source}" target="_blank" rel="noreferrer">IGN prüfen ↗</a></p>`;
}

function renderTattooTour() {
  const tour = state.data.tattooTour;
  const studioCount = tour.stops.filter(stop => stop.kind === 'studio').length;
  const extraStopCount = tour.stops.length - studioCount;
  els.list.replaceChildren();
  els.title.textContent = tour.title;
  els.summary.textContent = `${studioCount} Studios · ${extraStopCount} Zwischenstopp · ${tour.totalWalkingMinutes} Min. reine Gehzeit · ${tour.estimatedTotalMinutes} Min. Gesamtzeit`;

  const section = document.createElement('section');
  section.className = 'day-group tattoo-group';
  section.style.setProperty('--day-color', tour.color);
  section.innerHTML = `<div class="day-group-head"><h3>${escapeHtml(tour.route)}</h3><p>${escapeHtml(tour.note)}</p></div>`;

  tour.stops.forEach((stop, index) => {
    const row = els.template.content.firstElementChild.cloneNode(true);
    row.dataset.eventId = stop.id;
    row.dataset.type = 'tattoo';
    row.style.setProperty('--day-color', tour.color);
    row.querySelector('.event-time').textContent = stop.walkFromPreviousMinutes ? `${stop.walkFromPreviousMinutes} Min.` : 'Start';
    row.querySelector('.event-title').textContent = `${index + 1}. ${stop.title}`;
    row.querySelector('.event-place').textContent = stop.address;
    const isStudio = stop.kind === 'studio';
    row.querySelector('.event-note').textContent = isStudio ? stop.walkInNote : stop.note;
    const walkInLabel = stop.walkInStatus === 'official' ? 'Studio-bestätigter Walk-in' : 'Aktuell gemeldeter Walk-in';
    row.querySelector('.event-meta').textContent = isStudio ? `${walkInLabel} · ${stop.styles}` : stop.category;
    const checkbox = row.querySelector('.event-check');
    checkbox.checked = state.completed.has(stop.id);
    checkbox.setAttribute('aria-label', `${stop.title} als ${isStudio ? 'geprüft' : 'besucht'} markieren`);
    row.classList.toggle('completed', checkbox.checked);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) state.completed.add(stop.id);
      else state.completed.delete(stop.id);
      localStorage.setItem(COMPLETED_KEY, JSON.stringify([...state.completed]));
      row.classList.toggle('completed', checkbox.checked);
    });
    const focus = row.querySelector('.event-focus');
    focus.setAttribute('aria-label', `${stop.title}, ${stop.address}`);
    focus.addEventListener('click', () => focusEvent(stop));
    section.append(row);
  });
  els.list.append(section);
}

function renderSchedule() {
  if (state.selected === TATTOO_FILTER) {
    renderTattooTour();
    return;
  }
  const days = selectedDays();
  els.list.replaceChildren();
  els.title.textContent = state.selected === 'all' ? 'Alle sechs Tage' : days[0].theme;
  const events = days.flatMap(day => day.events);
  const freeMinutes = events.filter(event => event.type === 'free').reduce((sum, event) => sum + event.durationMinutes, 0);
  els.summary.textContent = `${events.length} Zeitblöcke · ${(freeMinutes / 60).toLocaleString('de-DE')} h frei`;

  days.forEach(day => {
    const section = document.createElement('section');
    section.className = 'day-group';
    section.style.setProperty('--day-color', day.color);
    section.innerHTML = `<div class="day-group-head"><h3>${escapeHtml(day.label)}</h3><p>${escapeHtml(day.theme)}</p></div>`;

    day.events.forEach((event, index) => {
      const row = els.template.content.firstElementChild.cloneNode(true);
      row.dataset.eventId = event.id;
      row.dataset.type = event.type;
      row.style.setProperty('--day-color', day.color);
      row.querySelector('.event-time').textContent = `${event.start}–${event.end}`;
      row.querySelector('.event-title').textContent = `${index + 1}. ${event.title}`;
      row.querySelector('.event-place').textContent = event.place;
      row.querySelector('.event-note').textContent = event.note;
      row.querySelector('.event-meta').textContent = `${euro(event.cost)} · ${event.durationMinutes} Min.`;
      const checkbox = row.querySelector('.event-check');
      checkbox.checked = state.completed.has(event.id);
      checkbox.setAttribute('aria-label', `${event.title} als erledigt markieren`);
      row.classList.toggle('completed', checkbox.checked);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) state.completed.add(event.id);
        else state.completed.delete(event.id);
        localStorage.setItem(COMPLETED_KEY, JSON.stringify([...state.completed]));
        row.classList.toggle('completed', checkbox.checked);
      });
      const focus = row.querySelector('.event-focus');
      focus.setAttribute('aria-label', `${event.start}, ${event.title}, ${event.place}`);
      focus.addEventListener('click', () => focusEvent(event));
      section.append(row);
    });
    els.list.append(section);
  });
}

function focusEvent(event) {
  if (!state.markerByEvent.has(event.id)) return;
  if (state.selected === 'all' || state.layers.get(state.selected)?.hasLayer(state.markerByEvent.get(event.id))) {
    state.map.setView([event.lat, event.lon], Math.max(state.map.getZoom(), 14), { animate: true });
    state.markerByEvent.get(event.id).openPopup();
    if (window.innerWidth <= 900) document.querySelector('#map').scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

function renderTransport() {
  const t = state.data.transport;
  els.transport.innerHTML = `
    <p class="eyebrow">ÖPNV-EMPFEHLUNG PRO PERSON</p>
    <h2>${escapeHtml(t.recommendation.title)}</h2>
    <div class="transport-total"><strong>${t.plannedPaidJourneysPerPerson}</strong><span>bezahlte Fahrten · ca. ${Number(t.recommendation.estimatedPerPerson).toLocaleString('de-DE', { minimumFractionDigits: 2 })} €</span></div>
    <div class="transport-breakdown">${t.breakdown.map(item => `<p><strong>${item.journeys}× ${escapeHtml(item.mode)}</strong><br><small>${escapeHtml(item.note)}</small></p>`).join('')}</div>
    <p>${escapeHtml(t.recommendation.calculation)}</p>
    <p><strong>Zu zweit:</strong> ${escapeHtml(t.recommendation.groupNote)}</p>
    <div class="ticket-comparison">${t.comparisons.map(item => `<article><strong>${escapeHtml(item.title)}</strong><b>${escapeHtml(item.price)}</b><small>${escapeHtml(item.note)}</small></article>`).join('')}</div>
    <ul>${t.rules.map(rule => `<li>${escapeHtml(rule)}</li>`).join('')}</ul>
    <small>${t.freeAirportShuttleJourneys} kostenlose Terminalbus-Fahrten sind nicht in den ${t.plannedPaidJourneysPerPerson} bezahlten Fahrten enthalten. Optional kommen bis zu ${t.possibleExtraGuadalajaraBusJourneys} Stadtbusfahrten in Guadalajara hinzu.</small>`;
}

function renderSources() {
  els.sources.innerHTML = `<h2>Prüfen & live öffnen</h2><ul>${state.data.sources.map(source => `<li><a href="${source.url}" target="_blank" rel="noreferrer">${escapeHtml(source.label)} ↗</a></li>`).join('')}</ul>`;
}

function selectDay(day) {
  state.selected = day;
  localStorage.setItem('madrid-selected-day', day);
  renderFilters();
  renderEclipse();
  renderSchedule();
  renderMap();
  const tattooSelected = day === TATTOO_FILTER;
  els.transport.hidden = tattooSelected;
  els.sources.hidden = tattooSelected;
}

async function start() {
  try {
    const response = await fetch(`data/itinerary.json?v=${Date.now()}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.data = await response.json();
    if (state.selected !== 'all' && state.selected !== TATTOO_FILTER && !state.data.days.some(day => day.date === state.selected)) state.selected = 'all';
    initMap();
    buildMapLayers();
    renderTransport();
    renderSources();
    selectDay(state.selected);
    document.querySelector('.day-nav').addEventListener('click', event => {
      const filter = event.target.closest('[data-day-filter]');
      if (filter) selectDay(filter.dataset.dayFilter);
    });
    document.querySelector('#map-reset').addEventListener('click', fitVisible);
  } catch (error) {
    els.list.innerHTML = `<p class="error">Der Reiseplan konnte nicht geladen werden: ${escapeHtml(error.message)}</p>`;
    console.error(error);
  }
}

start();
