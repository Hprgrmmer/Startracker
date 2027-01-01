# Startracker

An interactive planetarium for the browser, with a guided tour of what's up tonight. Pick a city and a date, and it works out which planets, constellations, clusters, galaxies and meteor showers are worth seeing, when each one is well placed, and where to look.

No build step and no dependencies to install.

To start it, double-click `Startracker.cmd` on Windows or `Startracker.command` on a Mac. Your browser opens by itself. Keep the small window open while you use it. The first time, a Mac may block the file: allow it under System Settings, Privacy & Security, with "Open Anyway".

From a terminal, this does the same without opening the browser:

```bash
npm start
```

Then open http://localhost:8080. Run the tests with:

```bash
npm test
```

You need [Node](https://nodejs.org) 20.11 or later. The site itself is static: any web server can host the folder.

## What it does

- **Guided tour.** About ten stops, planned for your place and night, in the order you'd see them from dusk to dawn. It can play by itself and read aloud. If you open it mid-night, it starts from now.
- **Night ribbon.** The strip along the bottom is the night from sunset to sunrise in the sky's own colours. Drag it to change the time. The curve is how high the selected object climbs.
- **Free exploring.** Drag to look around, scroll or pinch to zoom, click anything for its name, height, and rise and set times.
- **Telescope views** of the Moon, Venus, Mercury, Jupiter with its four big moons, and Saturn's ring tilt, all computed for the time shown.
- **Zoom from the naked eye to Hubble.** Steps for eye, binoculars, telescope, big telescope and space telescope, or scroll freely down to half an arcminute.
- **Real photographs.** 29 wide survey photographs and 28 close-ups from Hubble and Webb, each at its true place, size and angle. Up close the sky is shown dark even by day, so the picture is visible. On your own server, zooming in anywhere else fetches that patch from a sky survey, and the Sun's page shows NASA's latest picture of it.
- **Planets with faces.** Zoomed in, planets show their surface, phase, tilt and rings, turned to the right hour. Jupiter's moons are where they are now. Jupiter's clouds drift, so the Great Red Spot won't be exact.
- **The live sky behind the map.** On your own server, Live puts the StarCam video from Maunakea behind the map. Line it up once by dragging and scrolling, and it remembers.
- **Live clouds.** On your own server, View can draw the cloud over your place, hour by hour. This sends your position to Open-Meteo, rounded to a tenth of a degree.
- **Realistic darkness.** Twilight, moonlight and your own sky (city, suburb or dark site) decide which stars show.
- **Point your phone at the sky.** On a phone, tap Point and the view follows where you hold it, with an arrow toward the current tour stop. Compass readings are corrected from magnetic to true north.
- **Follows your location.** It asks for your location on the first visit, then keeps up as you move. The position stays in your browser, unless you turn on live clouds.
- **Red light mode** for using it outdoors.

Keys: `/` finds something, arrows look around, `+` and `-` zoom, `Esc` closes the panel. With the ribbon focused, arrows move time by five minutes.

Location and motion need HTTPS or `localhost`, and permission from you. Inside another site's frame, location is never available. Laptops and desktops have no compass, so they get location only.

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
| `js/compass.js` | Phone sensors to viewing direction, magnetic correction (`js/wmm.js` holds the model) |
| `js/photos.js` | Telescope photographs and live survey requests |
| `js/eyepiece.js` | Telescope views |
| `js/ribbon.js` | The night ribbon |

To add a sight to the tour, add an entry to `SIGHTS` in `js/stories.js`.

## Accuracy

Photographs are long exposures, brighter and more colourful than anything the eye sees through a telescope, and bright cores are overexposed. Positions come from [Astronomy Engine](https://github.com/cosinekitty/astronomy), which is good to about an arcminute. Stars are drawn without proper motion or refraction. The ground is invented, the Moon is drawn larger than life in wide views, and shower meteors are sped up.

## Data and licences

- Stars, constellation figures, Messier objects and Milky Way outlines: [d3-celestial](https://github.com/ofrohn/d3-celestial), BSD 3-Clause (`data/LICENSE-d3-celestial.txt`)
- Cities: [city-timezones](https://github.com/kevinroberts/city-timezones), MIT
- Ephemeris: Astronomy Engine by Don Cross, MIT (notice in `vendor/astronomy.js`)
- Magnetic field: World Magnetic Model 2025, NOAA/NCEI and the British Geological Survey, public domain
- Telescope photographs: Digitized Sky Survey, STScI/NASA, coloured and served by CDS Strasbourg ([terms](http://archive.stsci.edu/dss/copyright.html)). Free for non-commercial use with credit, so check the terms before using this commercially. The Digitized Sky Surveys were produced at the Space Telescope Science Institute under U.S. Government grant NAG W-2166, from plates taken with the Oschin Schmidt Telescope on Palomar Mountain and the UK Schmidt Telescope.
- Close-ups: Hubble (NASA, ESA, STScI) and Webb (NASA, ESA, CSA, STScI) outreach images, placed on the sky by CDS Strasbourg
- Sharper live survey: Pan-STARRS DR1, PS1 Science Consortium, via CDS
- StarCam video: Canada-France-Hawaii Telescope and Asahi Shimbun, played by YouTube. YouTube's embedding rules don't allow drawing over its player on a public site, so keep that mode for personal use.
- Cloud cover: [Open-Meteo.com](https://open-meteo.com/), CC BY 4.0, free for non-commercial use
- Moon and planet maps: [Solar System Scope](https://www.solarsystemscope.com/textures/), CC BY 4.0, resized and recompressed, the Moon made grey
- Sun: NASA/SDO and the AIA, EVE, and HMI science teams, loaded live
- Typeface: Ysabeau Office, SIL Open Font License (`fonts/OFL.txt`)

The files in `data/` are built from those packages by the scripts in `tools/`, and `tools/fetch-photos.mjs` and `tools/fetch-closeups.py` download the photographs.
