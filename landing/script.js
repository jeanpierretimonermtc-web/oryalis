const lang = document.documentElement.lang === 'en' ? 'en' : 'fr';
const assets = document.body.dataset.assets || 'assets';
const texts = {
  fr: {
    screen: label => `Écran ${label} de l’application ORYALIS, compte de démonstration`,
    zoom: label => `Agrandir l’écran ${label}`,
    lightbox: title => `${title} — capture ORYALIS, compte de démonstration`,
    screens: {
      dashboard: { title: 'Votre quotidien, en un regard' },
      contacts: { label: 'Contacts', title: 'Chaque relation mérite son espace.', description: 'Retrouvez vos contacts, leurs statuts et leurs prochaines actions, avec des filtres par marque et par priorité.' },
      calendar: { label: 'Calendrier', title: 'Une place pour chaque rendez-vous.', description: 'Visualisez votre semaine, préparez vos échanges et retrouvez les informations de vos rendez-vous.' },
      followups: { label: 'Relances', title: 'Le suivi ne s’arrête pas au rendez-vous.', description: 'Repérez les relances en retard, celles du jour et celles à venir pour garder le fil de vos échanges.' },
      network: { label: 'Réseau', title: 'Les liens qui font grandir votre activité.', description: 'Explorez votre réseau en arbre ou en liste, avec une vue sur vos clients et vos partenaires.' }
    }
  },
  en: {
    screen: label => `ORYALIS ${label} screen, demo account`,
    zoom: label => `Enlarge the ${label} screen`,
    lightbox: title => `${title} — ORYALIS screenshot, demo account`,
    screens: {
      dashboard: { title: 'Your day at a glance' },
      contacts: { label: 'Contacts', title: 'Every relationship gets its own space.', description: 'Find your contacts, their status and their next action, with filters by brand and by priority.' },
      calendar: { label: 'Calendar', title: 'A place for every appointment.', description: 'See your week, prepare your conversations and keep every appointment’s details at hand.' },
      followups: { label: 'Follow-ups', title: 'The follow-up doesn’t stop at the appointment.', description: 'Spot overdue follow-ups, today’s and upcoming ones, so no conversation goes cold.' },
      network: { label: 'Network', title: 'The connections that grow your business.', description: 'Explore your network as a tree or a list, with your customers and your partners in view.' }
    }
  }
}[lang];
const screens = texts.screens;
const tabs = [...document.querySelectorAll('[data-screen]')];
function selectScreen(tab) {
  const name = tab.dataset.screen;
  const screen = screens[name];
  tabs.forEach(item => {
    const selected = item === tab;
    item.setAttribute('aria-selected', String(selected));
    item.tabIndex = selected ? 0 : -1;
  });
  document.getElementById('screen-panel').setAttribute('aria-labelledby', tab.id);
  document.getElementById('screen-title').textContent = screen.title;
  document.getElementById('screen-description').textContent = screen.description;
  const image = document.getElementById('showcase-image');
  image.src = `${assets}/${name}.jpg`;
  image.alt = texts.screen(screen.label);
  const button = document.getElementById('showcase-button');
  button.dataset.image = name;
  button.setAttribute('aria-label', texts.zoom(screen.label));
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectScreen(tab));
  tab.addEventListener('keydown', event => {
    let next;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    selectScreen(tabs[next]);
    tabs[next].focus();
  });
});
document.querySelectorAll('[data-jump-screen]').forEach(link => {
  link.addEventListener('click', () => {
    const tab = tabs.find(item => item.dataset.screen === link.dataset.jumpScreen);
    if (tab) selectScreen(tab);
  });
});
const dialog = document.getElementById('lightbox');
const lightboxImage = document.getElementById('lightbox-image');
document.querySelectorAll('[data-image]').forEach(button => button.addEventListener('click', () => {
  lightboxImage.src = `${assets}/${button.dataset.image}.jpg`;
  lightboxImage.alt = texts.lightbox(screens[button.dataset.image].title);
  dialog.showModal();
}));
document.getElementById('close-lightbox').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const bounds = dialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
});
