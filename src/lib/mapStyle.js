// Basket's map colours, drawn over OpenFreeMap's free vector tiles (OpenMapTiles layer names).
// To recolour the map, edit C.
const C = {
  land: '#F4F7EC',
  town: '#ECEFE0',
  park: '#BEDFA4',
  wood: '#CDE5B6',
  water: '#8CC7C0',
  waterText: '#1F5E59',
  building: '#E0E4D2',
  road: '#FFFFFF',
  casing: '#CDD9C5',
  highway: '#F2C464',
  highwayCasing: '#D79F35',
  border: '#8FA786',
  ink: '#17432A',
  muted: '#5E5D57',
};

const area = (id, sourceLayer, color, filter) => ({
  id,
  type: 'fill',
  source: 'omt',
  'source-layer': sourceLayer,
  ...(filter && { filter }),
  paint: { 'fill-color': color },
});

const classIn = (...names) => ['match', ['get', 'class'], names, true, false];

const road = (id, classes, color, widths, minzoom = 0) => ({
  id,
  type: 'line',
  source: 'omt',
  'source-layer': 'transportation',
  minzoom,
  filter: classIn(...classes),
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: { 'line-color': color, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], ...widths] },
});

const label = (id, sourceLayer, { filter, size, color, font = 'Regular', minzoom = 0, layout }) => ({
  id,
  type: 'symbol',
  source: 'omt',
  'source-layer': sourceLayer,
  minzoom,
  ...(filter && { filter }),
  layout: {
    'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
    'text-font': [`Noto Sans ${font}`],
    'text-size': size,
    ...layout,
  },
  paint: { 'text-color': color, 'text-halo-color': C.land, 'text-halo-width': 1.4 },
});

// Markets sit near town centres, so town names ride above the point instead of under the pin.
const ABOVE = { 'text-anchor': 'bottom', 'text-offset': [0, -0.9] };

export default {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: { omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': C.land } },
    area('town', 'landuse', C.town, classIn('residential', 'commercial', 'industrial')),
    area('wood', 'landcover', C.wood, classIn('wood', 'grass')),
    area('park', 'park', C.park),
    area('water', 'water', C.water),
    { id: 'river', type: 'line', source: 'omt', 'source-layer': 'waterway', paint: { 'line-color': C.water, 'line-width': 1.2 } },
    area('building', 'building', C.building),
    road('minor-casing', ['minor', 'service'], C.casing, [13, 1.5, 18, 16], 13),
    road('main-casing', ['primary', 'secondary', 'tertiary'], C.casing, [8, 1.5, 18, 22], 8),
    road('highway-casing', ['motorway', 'trunk'], C.highwayCasing, [5, 1.4, 18, 26], 5),
    road('minor', ['minor', 'service'], C.road, [13, 0.8, 18, 13], 13),
    road('main', ['primary', 'secondary', 'tertiary'], C.road, [8, 0.8, 18, 18], 8),
    road('highway', ['motorway', 'trunk'], C.highway, [5, 0.8, 18, 21], 5),
    {
      id: 'border',
      type: 'line',
      source: 'omt',
      'source-layer': 'boundary',
      filter: ['all', ['<=', ['coalesce', ['get', 'admin_level'], 99], 4], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': C.border, 'line-width': 1, 'line-dasharray': [3, 2] },
    },
    label('road-name', 'transportation_name', { size: 12, color: C.muted, minzoom: 13, layout: { 'symbol-placement': 'line' } }),
    label('water-name', 'water_name', { size: 13, color: C.waterText, font: 'Italic' }),
    label('village', 'place', { filter: classIn('village', 'suburb', 'neighbourhood'), size: 12, color: C.muted, minzoom: 10 }),
    label('town-name', 'place', { filter: classIn('town'), size: 13, color: C.ink, minzoom: 7, layout: ABOVE }),
    label('city', 'place', { filter: classIn('city'), size: ['interpolate', ['linear'], ['zoom'], 4, 12, 12, 19], color: C.ink, font: 'Bold', layout: ABOVE }),
  ],
};
