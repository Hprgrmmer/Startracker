# Startracker

An interactive planetarium with a guided tour of what's up tonight, and a 3D universe you can fly through, from a crater floor to the oldest light there is. Pick a city and a date, and it works out which planets, constellations, clusters, galaxies and meteor showers are worth seeing, when each one is well placed, and where to look.

No build step and no dependencies to install.

To start it, double-click `Startracker.cmd` on Windows or `Startracker.command` on a Mac. Your browser opens by itself. Keep the small window open while you use it. The first time, a Mac may block the file: allow it under System Settings, Privacy & Security, with "Open Anyway".

On Windows there is also an installer: [Startracker-Setup.exe](https://github.com/Hprgrmmer/Startracker/releases/latest/download/Startracker-Setup.exe). It isn't signed, so Windows may warn about an unknown publisher: choose More info, then Run anyway. The program shows the published site, so it updates with every push, and opens offline after the first start. Its code is in `desktop/`. To release a new installer, raise the version in `desktop/package.json`.

The View panel offers the same download on Windows. Elsewhere, to give it its own window and icon, open it in Chrome or Edge and choose View, Install as an app. If the browser doesn't offer to install it, the button says where to find that in the browser's own menu. In Safari on a Mac, use File, Add to Dock. Once installed it opens without the small window, even offline. Sky and planet photographs you've already looked at stay available.

To get an app that updates itself from GitHub, host this repository with GitHub Pages: Settings, Pages, Deploy from a branch, root folder. On a free GitHub account the repository has to be public. Then open the Pages address and install it from there, as above. Nothing else is needed on the computer, not even Node. Every push goes live within a few minutes, and the app uses the newest version the next time it opens with a connection.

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
- **A 3D universe.** Universe opens one continuous zoom through nine levels: the Moon, Mars, Earth, the Solar System, nearby stars, the Milky Way, local galaxies, the cosmic web, and the edge of what anyone can see. Click any name to fly there, or use Find.
- **The Moon and Mars up close.** Real orbiter photographs over laser-measured relief, with about 4,000 official names, who each is named after, and landing sites. Steeper hills exaggerates the relief four times. Light it all removes the night.
- **Zoom from the naked eye to Hubble.** Steps for eye, binoculars, telescope, big telescope and space telescope, or scroll freely down to half an arcminute.
- **Real photographs.** 29 wide survey photographs and 28 close-ups from Hubble and Webb, each at its true place, size and angle. Up close the sky is shown dark even by day, so the picture is visible. Everywhere else the whole sky is covered by a survey: a soft version comes with the page, and on your own server the sharp one loads as you zoom. Right beside bright stars the survey is burnt out, so a glow stands in. On your own server the Sun's page shows NASA's latest picture of it.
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
| `js/sky.js` | WebGL 2: air, Milky Way, survey photographs, stars, ground |
| `js/overlay.js` | Lines, names, the Moon, meteors, click targets |
| `js/compass.js` | Phone sensors to viewing direction, magnetic correction (`js/wmm.js` holds the model) |
| `js/photos.js` | Telescope photographs |
| `js/tiles.js` | Tiled photographs of the sky and planets (HEALPix, HiPS) |
| `js/universe.js` | The 3D universe: camera, drawing, names, controls |
| `js/cosmos.js` | What's in it: worlds, distances, the Milky Way model |
| `sw.js`, `app-files.js` | The installed app's offline copy |
| `js/eyepiece.js` | Telescope views |
| `js/ribbon.js` | The night ribbon |

After changing any file, run `node tools/make-app.mjs` so the installed app keeps the right copy. A test checks it.

To add a sight to the tour, add an entry to `SIGHTS` in `js/stories.js`.

## Accuracy

Photographs are long exposures, brighter and more colourful than anything the eye sees through a telescope, and bright cores are overexposed. Positions come from [Astronomy Engine](https://github.com/cosinekitty/astronomy), which is good to about an arcminute. Stars are drawn without proper motion or refraction. The ground is invented, the Moon is drawn larger than life in wide views, and shower meteors are sped up.

In the 3D universe, planets, moons, stars and galaxies sit at their real or measured positions. Some things are not measured:

- The Milky Way seen from outside is a model. Its arms follow radio measurements (Reid and others, 2019), and the rest is filled in.
- Photographs of nebulae and galaxies are flat and turn to face you. In the local galaxies view they're drawn larger than life.
- Galaxy distances come from redshifts, so clusters look stretched towards us, and the catalogue thins out with distance.
- Relief is measured about every 8 km on the Moon and 15 km on Mars at the equator. Finer shapes come from shadows in the photographs.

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
- Tiled maps and sky surveys, served by CDS Strasbourg: the Moon (NASA/GSFC/Arizona State University, LRO), Mars (CNSA, Tianwen-1), Mercury (NASA/JHUAPL/Carnegie, MESSENGER), Earth (NASA, Blue Marble), Jupiter's moons (NASA/JPL/USGS, Voyager and Galileo), Pluto (NASA/JHUAPL/SwRI, New Horizons), the cosmic microwave background (ESA, Planck Collaboration)
- Relief: LOLA on LRO (NASA/GSFC) for the Moon, MOLA and HRSC (NASA, ESA/DLR/FU Berlin) for Mars
- Names of craters and other features: IAU Gazetteer of Planetary Nomenclature, USGS
- Stars in 3D: [HYG database](https://github.com/astronexus/HYG-Database), CC BY-SA
- Stars with planets: [Open Exoplanet Catalogue](https://github.com/OpenExoplanetCatalogue/open_exoplanet_catalogue), MIT
- Galaxies in 3D: [OpenNGC](https://github.com/mattiaverga/OpenNGC), CC BY-SA 4.0
- Galaxy distances: [2MASS Redshift Survey](https://doi.org/10.1088/0067-0049/199/2/26) (Huchra and others, 2012), and quasars from the [SDSS DR16 catalogue](https://doi.org/10.3847/1538-4365/aba623) (Lyke and others, 2020, a sample), via VizieR, CDS Strasbourg
- Typeface: Ysabeau Office, SIL Open Font License (`fonts/OFL.txt`)

The files in `data/` are built from those packages by the scripts in `tools/`, `tools/build-universe.py` makes `worlds/` and `data/universe/`, and `tools/fetch-photos.mjs` and `tools/fetch-closeups.py` download the photographs.
