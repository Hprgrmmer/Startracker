# Startracker

An interactive planetarium for the browser, with a guided tour of what's up tonight. Pick a city and a date, and it works out which planets, constellations, clusters, galaxies and meteor showers are worth seeing, when each one is well placed, and where to look.

No build step and no dependencies to install.

```bash
npm start
```

Then open http://localhost:8080. Run the tests with:

```bash
npm test
```

You need Node 20.11 or later for those two commands. The site itself is static: any web server can host the folder.

## What it does

- **Guided tour.** About ten stops, planned for your place and night, in the order you'd see them from dusk to dawn. It can play by itself and read aloud. If you open it mid-night, it starts from now.
- **Night ribbon.** The strip along the bottom is the night from sunset to sunrise in the sky's own colours. Drag it to change the time. The curve is how high the selected object climbs.
- **Free exploring.** Drag to look around, scroll or pinch to zoom, click anything for its name, height, and rise and set times.
- **Telescope views** of the Moon, Venus, Mercury, Jupiter with its four big moons, and Saturn's ring tilt, all computed for the time shown.
- **Realistic darkness.** Twilight, moonlight and your own sky (city, suburb or dark site) decide which stars show.
- **Red light mode** for using it outdoors.

Keys: `/` finds something, arrows look around, `+` and `-` zoom, `Esc` closes the panel. With the ribbon focused, arrows move time by five minutes.

## How it fits together

| File | Job |
| --- | --- |
| `js/main.js` | State, camera moves, panels, controls |
| `js/tour.js` | Chooses and schedules the stops |
| `js/stories.js` | Everything the guide says |
| `js/ephemeris.js` | Positions, night times, star visibility |
| `js/objects.js` | Loads the catalogues |
| `js/sky.js` | WebGL 2: air, Milky Way, stars, ground |
| `js/overlay.js` | Lines, names, the Moon, meteors, click targets |
| `js/eyepiece.js` | Telescope views |
| `js/ribbon.js` | The night ribbon |

To add a sight to the tour, add an entry to `SIGHTS` in `js/stories.js`.

## Accuracy

Positions come from [Astronomy Engine](https://github.com/cosinekitty/astronomy), which is good to about an arcminute. Stars are drawn without proper motion or refraction. The ground is invented, the Moon is drawn larger than life in wide views, and shower meteors are sped up.

## Data and licences

- Stars, constellation figures, Messier objects and Milky Way outlines: [d3-celestial](https://github.com/ofrohn/d3-celestial), BSD 3-Clause (`data/LICENSE-d3-celestial.txt`)
- Cities: [city-timezones](https://github.com/kevinroberts/city-timezones), MIT
- Ephemeris: Astronomy Engine by Don Cross, MIT (notice in `vendor/astronomy.js`)
- Typeface: Ysabeau Office, SIL Open Font License (`fonts/OFL.txt`)

The files in `data/` are built from those packages by the scripts in `tools/`.
