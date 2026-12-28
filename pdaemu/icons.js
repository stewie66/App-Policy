// Line icons drawn for this app, each on a 24 by 24 grid.
const shapes = {
  escape: '<circle cx="12" cy="12" r="8.5"/><path d="M15 15 9 9m0 5V9h5"/>',
  files: '<path d="M3.5 7.5v10a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2H12L10 4.5H5.5a2 2 0 0 0-2 2z"/><path d="M12 10.5v5.5m-2.75-2.75h5.5"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 9.5h.01M9 9.5h.01M12 9.5h.01M15 9.5h.01M18 9.5h.01M6 12.2h.01M9 12.2h.01M12 12.2h.01M15 12.2h.01M18 12.2h.01M8.5 15h7"/>',
  paste: '<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 5h2a2 2 0 0 1 2 2v2"/><path d="M9 6.5V5a3 3 0 0 1 6 0v1.5z"/><rect x="12" y="11.5" width="8.5" height="9.5" rx="1.5"/><path d="M14.5 14.8h3.5M14.5 17.6h3.5"/>',
  psiwin: '<path d="M4 9.5v5a3 3 0 0 0 3 3h2.5M20 14.5v-5a3 3 0 0 0-3-3h-2.5"/><rect x="2.5" y="4" width="3" height="5.5" rx="1"/><rect x="18.5" y="14.5" width="3" height="5.5" rx="1"/><path d="m8.5 15 3 2.5-3 2.5M15.5 4l-3 2.5 3 2.5"/>',
  settings: '<path d="M4 7h9m5 0h2M4 17h2m5 0h9"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/>',
  menu: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 8.5h16M7.5 12h6M7.5 15.5h4"/>',
  clipboard: '<rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 5a3 3 0 0 1 6 0v1.5H9zM8.5 11.5h7M8.5 15.5h5"/>',
  infrared: '<circle cx="5" cy="12" r="1.3"/><path d="M9 8.5a5.5 5.5 0 0 1 0 7M12.5 6a9.5 9.5 0 0 1 0 12M16 3.5a13.5 13.5 0 0 1 0 17"/>',
  word: '<path d="M6 3.5h8l4.5 4.5v12.5H6z"/><path d="M14 3.5V8h4.5M9 12h6.5M9 15h6.5M9 18h4"/>',
  calc: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 7.5h7M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16.5h.01M12 16.5h.01M15.5 16.5h.01"/>',
  zoomIn: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M10.5 7.75v5.5M7.75 10.5h5.5"/>',
  zoomOut: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M7.75 10.5h5.5"/>',
  system: '<path d="M3.5 6.5v11a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2H12L10 4.5H5.5a2 2 0 0 0-2 2z"/>',
  email: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m3.5 7 8.5 6.5L20.5 7"/>',
  web: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c5 5 5 12 0 17-5-5-5-12 0-17z"/>',
  data: '<rect x="3.5" y="9" width="17" height="11" rx="2"/><path d="M5.5 6h13M7.5 3.5h9M7.5 13h9M7.5 16.5h5"/>',
  world: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="3.8" ry="8.5"/><path d="M3.5 12h17M5 7.7h14M5 16.3h14"/>',
  sheet: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 9.7h17M3.5 14.3h17M9.2 5v14M14.8 5v14"/>',
  contacts: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="10.5" r="2.5"/><path d="M7.5 19c0-5 9-5 9 0"/>',
  agenda: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 9.5h16M8.5 3v3.5M15.5 3v3.5M8 13h.01M12 13h.01M16 13h.01M8 16.5h.01M12 16.5h.01"/>',
  time: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  jotter: '<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 3v3M12 3v3M15 3v3M8.5 11h7M8.5 14.5h7"/>',
  extras: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
};

export function icon(name) {
  const template = document.createElement('template');
  template.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${shapes[name]}</svg>`;
  return template.content.firstChild;
}
