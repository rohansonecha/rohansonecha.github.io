// Keyboard / screen-reader path to the places: one button per location that opens
// the same lightbox as clicking its pin on the globe. Separate from globe.js so it
// still works if WebGL fails or the map data does not load.
import { locations } from './locations.js';
import { openPlace } from './travel-route.js';

const list = document.querySelector('#places .places-list');
const sorted = [...locations].sort((a, b) => a.name.localeCompare(b.name));

for (const loc of sorted) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'places-button';
  button.textContent = loc.name;
  button.addEventListener('click', () => openPlace(loc));
  item.append(button);
  list.append(item);
}
