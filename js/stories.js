// What the guide says. Fixed sights are written by hand; planets, the Moon and meteor
// showers are written from tonight's numbers.
import { dateText } from './math.js';
import { DAY, opposition, moonPhase, nextPhase } from './ephemeris.js';

const EYE = 'Visible to the naked eye', BINO = 'Best in binoculars';

// group limits how many of a kind one tour shows; faint sights need a properly dark sky.
export const SIGHTS = [
  { id: 'orion', con: 'Ori', group: 'figure', score: 10, title: 'Orion, the Hunter', gear: EYE,
    text: c => `Look for three stars in a short, straight row: Orion’s belt. The reddish star on one side of it is Betelgeuse, a swollen giant near the end of its life. The blue-white one on the other side is Rigel, which burns tens of thousands of times brighter than the Sun.${c.south ? ' From the southern hemisphere the Hunter stands on his head.' : ''}` },
  { id: 'orion-nebula', deep: 'M42', group: 'nebula', score: 9, fov: 11, title: 'The Orion Nebula', gear: BINO, faint: true,
    text: () => 'Below the belt hangs a short line of fainter stars, the sword. Its middle “star” looks soft because it isn’t a star: it’s a cloud of gas where new suns are forming right now. The light you’re seeing left it about 1,300 years ago.' },
  { id: 'pleiades', deep: 'M45', group: 'cluster', score: 10, fov: 12, title: 'The Pleiades', gear: EYE,
    text: () => 'A tiny, tight group of blue stars, easily mistaken for a small cloud. Count them: most people get six or seven, and binoculars show dozens. They were born together about 100 million years ago, when dinosaurs were already walking the Earth.' },
  { id: 'hyades', star: 'Aldebaran', group: 'cluster', score: 6, fov: 22, title: 'Aldebaran and the Hyades', gear: EYE,
    text: () => 'This orange star is the eye of Taurus, the Bull, and the V of fainter stars around it is his face. The V is the Hyades, the closest big star cluster to us at about 150 light-years. Aldebaran only looks like a member: it’s less than half as far away.' },
  { id: 'sirius', star: 'Sirius', group: 'star', score: 9, fov: 45, title: 'Sirius, the brightest star', gear: EYE,
    text: () => 'No star in the night sky outshines Sirius, mostly because it’s a neighbour, only 8.6 light-years away. When it’s low it flashes red, green and blue. That’s our own air bending the light, not the star.' },
  { id: 'gemini', con: 'Gem', group: 'figure', score: 6, title: 'Castor and Pollux', gear: EYE,
    text: () => 'Two bright stars side by side mark the heads of Gemini, the Twins. They aren’t twins at all. Pollux is a single orange giant, while Castor is six stars circling one another, blended into one point by distance.' },
  { id: 'capella', star: 'Capella', group: 'star', score: 6, fov: 45, title: 'Capella', gear: EYE,
    text: () => 'This yellow-white star looks single, but it’s two giant stars, each more than twice the Sun’s mass, whirling around each other every 104 days. Together they give off well over a hundred times the Sun’s light, from 43 light-years away.' },
  { id: 'beehive', deep: 'M44', group: 'cluster', score: 5, fov: 16, title: 'The Beehive', gear: BINO, faint: true,
    text: () => 'In the faint constellation Cancer is a misty patch that binoculars break into a swarm of stars. Galileo pointed his telescope here in 1609 and counted forty stars where others had seen a cloud. There are about a thousand.' },
  { id: 'dipper', stars: ['Dubhe', 'Merak', 'Phecda', 'Megrez', 'Alioth', 'Mizar', 'Alkaid'], con: 'UMa', group: 'north', score: 8, fov: 46, title: 'The Big Dipper', gear: EYE,
    text: () => 'Seven stars make a ladle, or a plough, or a saucepan. Follow the two stars at the front of the bowl and they point to the North Star. Then look hard at the middle star of the handle: it has a faint companion, Alcor, once used as a test of eyesight.' },
  { id: 'polaris', star: 'Polaris', group: 'north', score: 6, fov: 60, title: 'Polaris, the North Star', gear: EYE,
    text: c => `It isn’t especially bright, but it stays put. The whole sky turns around this point, so it marks true north all night. Its height also tells you where you are: ${Math.round(c.alt)}° up means you’re at about ${Math.round(c.alt)}° latitude.` },
  { id: 'cassiopeia', con: 'Cas', group: 'north', score: 7, title: 'Cassiopeia', gear: EYE,
    text: () => 'Five stars draw a crooked W, sometimes an M. Cassiopeia sits opposite the Big Dipper across the North Star, so when one is low the other is high. The Milky Way runs straight through it.' },
  { id: 'andromeda', deep: 'M31', group: 'galaxy', score: 9, fov: 22, title: 'The Andromeda Galaxy', gear: BINO, faint: true,
    text: () => 'This faint oval smudge is the most distant thing most people ever see with their own eyes: another galaxy, 2.5 million light-years away. Its light set out before there were humans. Look slightly to one side of it, since the edge of your eye sees faint things better.' },
  { id: 'double-cluster', deep: 'NGC 869', group: 'cluster', score: 5, fov: 14, title: 'The Double Cluster', gear: BINO, faint: true,
    text: () => 'Between Cassiopeia and Perseus, binoculars show two knots of stars lying side by side. They really are close together, and very young: about 14 million years old, at a distance of some 7,500 light-years.' },
  { id: 'pegasus', con: 'Peg', group: 'figure', score: 6, fov: 48, title: 'The Great Square of Pegasus', gear: EYE,
    text: () => 'Four stars of similar brightness mark out a huge, nearly empty square. Just outside it lies 51 Pegasi, where in 1995 astronomers found the first planet orbiting another Sun-like star.' },
  { id: 'leo', con: 'Leo', group: 'figure', score: 7, title: 'Leo, the Lion', gear: EYE,
    text: () => 'Find a backwards question mark: that’s the lion’s mane, and the bright dot at its foot is Regulus, his heart. Regulus spins so fast, about once every 16 hours, that it bulges out at the middle.' },
  { id: 'arcturus', star: 'Arcturus', group: 'star', score: 8, fov: 50, title: 'Arcturus', gear: EYE,
    text: () => 'Follow the curve of the Big Dipper’s handle and you arrive at this warm orange star. It’s a red giant 37 light-years away that has used up the hydrogen in its core, much as the Sun will in about five billion years.' },
  { id: 'spica', star: 'Spica', group: 'star', score: 6, fov: 45, title: 'Spica', gear: EYE,
    text: () => 'This blue-white star marks the ear of wheat held by Virgo. It’s really two hot stars so close together that they circle each other every four days, pulling one another into egg shapes.' },
  { id: 'hercules', deep: 'M13', group: 'cluster', score: 5, fov: 16, title: 'The Great Hercules Cluster', gear: 'Binoculars show a fuzzy dot, a telescope shows stars', faint: true,
    text: () => 'Several hundred thousand stars packed into one ball, more than 20,000 light-years away. In 1974 the Arecibo radio telescope sent a message in this direction. It will arrive in about 22,000 years.' },
  { id: 'triangle', stars: ['Vega', 'Deneb', 'Altair'], group: 'figure', score: 9, fov: 68, title: 'The Summer Triangle', gear: EYE,
    text: c => (!c.south && (c.season < 5 || c.season > 10) ? `Despite the name, you can still catch it in ${c.month}. ` : '') + 'These three bright stars belong to three constellations. Vega, the brightest, is 25 light-years away and Altair just 17. Deneb looks a little fainter but is well over a thousand light-years off, which makes it one of the most luminous stars you can see.' },
  { id: 'scorpius', con: 'Sco', group: 'figure', score: 9, title: 'Scorpius', gear: EYE,
    text: () => 'One of the few constellations that looks like its name: a curved body ending in a sting. The red heart is Antares, “rival of Mars”. Put it where the Sun is and it would swallow the orbits of Mercury, Venus, Earth and Mars.' },
  { id: 'galactic-centre', con: 'Sgr', group: 'galaxy', score: 9, fov: 52, title: 'The heart of the Milky Way', gear: EYE, faint: true,
    text: () => 'The brighter stars of Sagittarius form a teapot, and the Milky Way rises from its spout like steam. You’re looking toward the centre of our galaxy, about 27,000 light-years away, where a black hole as heavy as four million Suns sits behind the dust.' },
  { id: 'crux', con: 'Cru', group: 'south', score: 10, fov: 30, title: 'The Southern Cross', gear: EYE,
    text: () => 'The smallest constellation, and one of the best known. Extend the long arm of the cross about four and a half times its length to find the south celestial pole. The dark hole beside it, the Coalsack, is a cloud of dust blocking the stars behind.' },
  { id: 'alpha-centauri', star: 'Rigil Kentaurus', alt: '71683', group: 'south', score: 8, fov: 36, title: 'Alpha Centauri, next door', gear: EYE,
    text: () => 'The brighter of the two Pointers beside the Southern Cross is the nearest star system to our own, 4.4 light-years away. A small telescope splits it into two Sun-like stars. A third, Proxima, is closer still but too faint to see by eye.' },
  { id: 'omega-centauri', deep: 'NGC 5139', group: 'cluster', score: 8, fov: 16, title: 'Omega Centauri', gear: BINO, faint: true,
    text: () => 'It looks like a blurred star, but it’s the biggest globular cluster of our galaxy: about ten million stars in one ball, 17,000 light-years away. It may be the core of a small galaxy that the Milky Way took apart.' },
  { id: 'carina', deep: 'NGC 3372', group: 'nebula', score: 8, fov: 16, title: 'The Carina Nebula', gear: BINO, faint: true,
    text: () => 'This glowing patch is far larger and brighter than the Orion Nebula. Inside it is Eta Carinae, an unstable giant that flared up in the 1840s to become, for a while, the second-brightest star in the night sky.' },
  { id: 'canopus', star: 'Canopus', group: 'star', score: 7, fov: 45, title: 'Canopus', gear: EYE,
    text: () => 'Only Sirius looks brighter. But Sirius is close and Canopus is about 310 light-years away, so this one is truly brilliant. Spacecraft have long used it as a reference star to work out which way they’re facing.' },
  { id: 'lmc', deep: 'LMC', group: 'galaxy', score: 9, fov: 34, title: 'The Large Magellanic Cloud', gear: EYE, faint: true,
    text: () => 'Not a cloud but a small galaxy near our own, about 160,000 light-years away. In 1987 a star in it exploded, and for a few months people could see that supernova without a telescope.' },
  { id: 'smc', deep: 'SMC', group: 'galaxy', score: 6, fov: 30, title: 'The Small Magellanic Cloud', gear: EYE, faint: true,
    text: () => 'A dwarf galaxy about 200,000 light-years away. By studying its pulsing stars, Henrietta Leavitt found in the early 1900s how to read a star’s true brightness from its rhythm. That gave astronomers their first yardstick for the universe.' },
  { id: 'fomalhaut', star: 'Fomalhaut', group: 'star', score: 5, fov: 50, title: 'Fomalhaut', gear: EYE,
    text: () => 'The one bright star in an otherwise empty stretch of sky. It’s a young star 25 light-years away, still surrounded by rings of dust left over from its formation.' },
  { id: 'achernar', star: 'Achernar', group: 'star', score: 5, fov: 45, title: 'Achernar', gear: EYE,
    text: () => 'The bright star at the end of Eridanus, the River. It spins so fast that it’s squashed: about a third wider across its equator than from pole to pole.' },
];

// Peak as J2000 solar longitude; radiant in degrees; rate under ideal skies.
export const SHOWERS = [
  { id: 'quadrantids', name: 'Quadrantids', lon: 283.15, ra: 230, dec: 49, rate: 80, before: 2, after: 2, parent: 'They come from 2003 EH1, probably the burnt-out remains of a comet. The peak is sharp, lasting only a few hours.' },
  { id: 'lyrids', name: 'Lyrids', lon: 32.32, ra: 271, dec: 34, rate: 18, before: 2, after: 2, parent: 'They’re dust from Comet Thatcher, which takes about 415 years to go around the Sun. People have recorded this shower for 2,700 years.' },
  { id: 'eta-aquariids', name: 'Eta Aquariids', lon: 45.5, ra: 338, dec: -1, rate: 50, before: 4, after: 4, parent: 'Each one is a grain shed by Halley’s Comet, hitting the air at about 66 kilometres a second.' },
  { id: 'delta-aquariids', name: 'Southern Delta Aquariids', lon: 127.6, ra: 340, dec: -16, rate: 25, before: 3, after: 3, parent: 'These are mostly faint meteors, so a dark place makes a real difference.' },
  { id: 'perseids', name: 'Perseids', lon: 140, ra: 48, dec: 58, rate: 100, before: 4, after: 2, parent: 'Each streak is a grain of dust from Comet Swift–Tuttle, hitting the air at about 59 kilometres a second.' },
  { id: 'orionids', name: 'Orionids', lon: 208, ra: 95, dec: 16, rate: 20, before: 3, after: 3, parent: 'Each one is a grain shed by Halley’s Comet, and they’re among the fastest meteors of the year.' },
  { id: 'leonids', name: 'Leonids', lon: 235.27, ra: 152, dec: 22, rate: 12, before: 2, after: 2, parent: 'The dust comes from Comet Tempel–Tuttle. Every 33 years or so the Leonids can turn into a storm.' },
  { id: 'geminids', name: 'Geminids', lon: 262.2, ra: 112, dec: 33, rate: 150, before: 3, after: 1, parent: 'They come from Phaethon, which looks more like an asteroid than a comet. They’re often slow, bright and yellowish.' },
  { id: 'ursids', name: 'Ursids', lon: 270.7, ra: 217, dec: 76, rate: 10, before: 1, after: 1, parent: 'They’re dust from Comet Tuttle, and a good reason to be out near the December solstice.' },
];

const WINDS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const NUMBERS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'];
export const wind = az => WINDS[Math.round(az / 45) % 8];

/** Directions a person can follow outdoors: a fist at arm's length covers about ten degrees. */
export function whereToLook(az, alt) {
  if (alt < 0) return 'Below the horizon at this time.';
  if (alt >= 75) return 'Look almost straight up.';
  const fists = Math.round(alt / 10);
  const up = fists < 1 ? 'right down at the horizon' : `${NUMBERS[fists]} ${fists === 1 ? 'fist' : 'fists'} above the horizon`;
  return `Face ${wind(az)} and look ${up}.`;
}

const lightTime = au => { const m = Math.round(au * 8.317); return m < 100 ? `${m} minutes` : m < 180 ? `${Math.floor(m / 60)} hour ${m % 60} minutes` : `${Math.floor(m / 60)} hours ${m % 60} minutes`; };
const millionKm = au => `${Math.round(au * 149.6).toLocaleString('en')} million kilometres`;
const dayText = (ms, tz) => dateText(ms, tz, { day: 'numeric', month: 'long' });

function oppositionText(name, ms, tz) {
  const t = opposition(name, ms, 60);
  if (!t) return '';
  const days = (t - ms) / DAY;
  if (Math.abs(days) < 1.5) return ` ${name} is opposite the Sun tonight, so it’s at its brightest and up all night.`;
  return days > 0 ? ` It’s still getting brighter, and is at its best around ${dayText(t, tz)}, when it stands opposite the Sun.`
    : ` It was at its best around ${dayText(t, tz)}, and it’s still close and bright.`;
}

export function planetText(target, ms, { tz, evening, conName }) {
  const l = target.light(ms), au = l.geo_dist, lit = Math.round(l.phase_fraction * 100);
  const inCon = conName ? ` in ${conName}` : '';
  switch (target.id) {
    case 'Venus': return { title: evening ? 'Venus, the evening star' : 'Venus, the morning star', gear: 'Visible to the naked eye, phases in a small telescope',
      text: `Apart from the Moon, nothing in the night sky is brighter. Venus is wrapped in white cloud that reflects most of the sunlight falling on it. Through a small telescope it has phases like the Moon, and right now it’s ${lit}% lit.` };
    case 'Mercury': return { title: 'Mercury, if you’re quick', gear: 'Naked eye with a clear horizon',
      text: `The smallest planet never strays far from the Sun, so you only catch it low in twilight. It’s ${millionKm(au)} away tonight. Many keen skywatchers have never knowingly seen it.` };
    case 'Mars': return { title: 'Mars', gear: EYE,
      text: `That steady, rust-coloured light${inCon} is Mars, tinted by iron oxide in its dust. It’s ${millionKm(au)} away tonight, so its light takes ${lightTime(au)} to get here.${oppositionText('Mars', ms, tz)}` };
    case 'Jupiter': return { title: 'Jupiter and its moons', gear: 'Visible to the naked eye, moons in steady binoculars',
      text: `The bright, calm light${inCon} is the largest planet. Steady binoculars show up to four of its moons, the ones Galileo saw in 1610. They change places from night to night, and the circle shows where they are right now.${oppositionText('Jupiter', ms, tz)}` };
    case 'Saturn': { const tilt = Math.abs(l.ring_tilt), r = Math.round(tilt);
      const rings = tilt < 3 ? 'Its rings are almost edge-on at the moment, so a telescope shows little more than a thin line.'
        : `A small telescope shows the rings, tipped ${r}° toward us tonight${tilt < 12 ? ', so they look narrow' : tilt > 22 ? ', close to as wide as they get' : ''}.`;
      return { title: 'Saturn', gear: 'Visible to the naked eye, rings in a small telescope',
        text: `A steady, cream-coloured light${inCon}. Stars twinkle, planets mostly don’t, and that’s how you can tell. ${rings} The light reaching you left Saturn ${lightTime(au)} ago.${oppositionText('Saturn', ms, tz)}` }; }
  }
}

export const phaseName = p => p < 4 || p > 356 ? 'new Moon' : p < 84 ? 'waxing crescent' : p < 96 ? 'first quarter' : p < 174 ? 'waxing gibbous'
  : p < 186 ? 'full Moon' : p < 264 ? 'waning gibbous' : p < 276 ? 'last quarter' : 'waning crescent';

export function moonText(target, ms, { tz }) {
  const p = moonPhase(ms), lit = Math.round(target.light(ms).phase_fraction * 100), name = phaseName(p);
  const next = p < 180 ? `The next full Moon is on ${dayText(nextPhase(180, ms), tz)}.` : `The next new Moon is on ${dayText(nextPhase(0, ms), tz)}.`;
  const look = lit > 92 ? 'The Sun is shining straight onto it, so there are few shadows, but the dark lava plains and the bright rays around the crater Tycho stand out well.'
    : lit < 30 ? 'Look for a faint glow on the dark part. That’s earthshine: sunlight that bounced off the Earth, lit up the Moon and came back to you.'
      : 'Aim binoculars at the line between light and dark. The Sun is low there, so mountains and crater walls throw long shadows.';
  return { title: `The Moon, ${lit}% lit`, gear: 'Visible to the naked eye, craters in binoculars',
    text: `Tonight it’s a ${name.replace('first quarter', 'first-quarter Moon').replace('last quarter', 'last-quarter Moon')}. ${look} ${next}` };
}

export function showerText(shower, peak, ms, { tz, moonBright }) {
  const days = (peak - ms) / DAY;
  const when = Math.abs(days) < .5 ? 'They peak tonight.' : days > 0 ? `They peak around ${dayText(peak, tz)}.` : `They peaked around ${dayText(peak, tz)}, and some are still coming.`;
  return { title: `The ${shower.name}`, gear: 'No equipment, just patience',
    text: `The ${shower.name} are active. ${when} At best, a perfectly dark sky gives about ${shower.rate} meteors an hour; expect fewer. ${shower.parent} Lie back and take in as much sky as you can.${moonBright ? ' Moonlight will hide the fainter ones.' : ''} (The meteors here are sped up.)` };
}
