/* ==================================================================
   bodymap.js — a front + back body outline as inline SVG, with each
   muscle group shaded by how much it was trained.

   BodyMap.svg({ counts, colors, selected }) → SVG string
     counts:   { Chest: 9, Back: 12, ... }  sets per muscle group
     colors:   { Chest: '#ff6b6b', ... }     the app's muscle colors
     selected: muscle name to outline, or null

   Each figure is drawn in a 100×200 box; the back view is shifted right.
   Shapes are simple ellipses/paths: stylised, not anatomical.
================================================================== */
const BodyMap = (() => {
  // Shapes per muscle group. Each entry: [svg element markup without fill].
  const FRONT = {
    Shoulders: [
      '<ellipse cx="30" cy="43" rx="9" ry="8"/>',
      '<ellipse cx="70" cy="43" rx="9" ry="8"/>',
    ],
    Chest: [
      '<path d="M49 37 L39 37 Q33 40 34 49 Q40 57 49 55 Z"/>',
      '<path d="M51 37 L61 37 Q67 40 66 49 Q60 57 51 55 Z"/>',
    ],
    Arms: [
      '<ellipse cx="26" cy="63" rx="6" ry="12" transform="rotate(8 26 63)"/>',
      '<ellipse cx="74" cy="63" rx="6" ry="12" transform="rotate(-8 74 63)"/>',
      '<ellipse cx="22" cy="89" rx="5" ry="12" transform="rotate(10 22 89)"/>',
      '<ellipse cx="78" cy="89" rx="5" ry="12" transform="rotate(-10 78 89)"/>',
    ],
    Core: [
      '<rect x="42" y="58" width="16" height="34" rx="6"/>',
      '<path d="M36 58 Q34 75 38 90 L41 90 L41 59 Z"/>',
      '<path d="M64 58 Q66 75 62 90 L59 90 L59 59 Z"/>',
    ],
    Legs: [
      '<ellipse cx="42" cy="123" rx="8.5" ry="22"/>',
      '<ellipse cx="58" cy="123" rx="8.5" ry="22"/>',
      '<ellipse cx="42" cy="166" rx="5.5" ry="15"/>',
      '<ellipse cx="58" cy="166" rx="5.5" ry="15"/>',
    ],
  };
  const BACK = {
    Shoulders: FRONT.Shoulders,
    Back: [
      '<path d="M42 31 L58 31 L66 40 L34 40 Z"/>',                       // traps
      '<path d="M49 42 L37 42 Q33 56 41 76 L49 79 Z"/>',                 // lats
      '<path d="M51 42 L63 42 Q67 56 59 76 L51 79 Z"/>',
      '<rect x="44" y="80" width="12" height="11" rx="4"/>',             // lower back
    ],
    Arms: FRONT.Arms,
    Legs: [
      '<ellipse cx="44" cy="100" rx="7.5" ry="8"/>',                    // glutes
      '<ellipse cx="56" cy="100" rx="7.5" ry="8"/>',
      '<ellipse cx="42" cy="128" rx="7.5" ry="18"/>',                   // hamstrings
      '<ellipse cx="58" cy="128" rx="7.5" ry="18"/>',
      '<ellipse cx="42" cy="165" rx="6" ry="14"/>',                     // calves
      '<ellipse cx="58" cy="165" rx="6" ry="14"/>',
    ],
  };
  // Neutral body parts (not a muscle group): head, neck, hips, hands, feet.
  const BASE = `
    <circle cx="50" cy="17" r="11"/>
    <rect x="45" y="27" width="10" height="7" rx="3"/>
    <path d="M37 92 L63 92 L62 101 L38 101 Z"/>
    <circle cx="19" cy="104" r="4"/><circle cx="81" cy="104" r="4"/>
    <ellipse cx="42" cy="186" rx="6" ry="4"/><ellipse cx="58" cy="186" rx="6" ry="4"/>`;

  function figure(shapes, counts, colors, selected, max, dx, label) {
    const groups = Object.entries(shapes).map(([muscle, parts]) => {
      const n = counts[muscle] || 0;
      const fillOpacity = n ? (0.28 + 0.72 * Math.min(1, n / max)).toFixed(2) : 0;
      return `<g class="bm-muscle ${selected === muscle ? 'sel' : ''} ${n ? 'hit' : ''}"
                 data-action="body-muscle" data-muscle="${muscle}"
                 style="--mc:${colors[muscle]}; --fo:${fillOpacity}">${parts.join('')}</g>`;
    }).join('');
    return `<g transform="translate(${dx} 0)">
      <g class="bm-base">${BASE}</g>${groups}
      <text x="50" y="200" class="bm-label" text-anchor="middle">${label}</text>
    </g>`;
  }

  function svg({ counts = {}, colors = {}, selected = null } = {}) {
    // Full colour at 12+ sets, or at the busiest muscle if that's higher.
    const max = Math.max(12, ...Object.values(counts));
    return `<svg class="bodymap" viewBox="0 0 220 206" role="img" aria-label="Muscles trained">
      ${figure(FRONT, counts, colors, selected, max, 5, 'Front')}
      ${figure(BACK, counts, colors, selected, max, 115, 'Back')}
    </svg>`;
  }

  return { svg };
})();
