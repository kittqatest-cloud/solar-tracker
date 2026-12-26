# Texture credits

| File | Source |
|---|---|
| mercury.jpg, jupiter.jpg, saturn.jpg, neptune.jpg | the maps in hd/ made smaller: Solar System Scope, CC BY 4.0 (see below) |
| venus_clouds.jpg | Solar System Scope, https://www.solarsystemscope.com/textures/, 4k_venus_atmosphere, CC BY 4.0, made smaller |
| orbs/*.webp | small pictures of the globes drawn from these maps by data/make_orbs.py |
| mars.jpg, venus.jpg | NASA 3D Resources, https://github.com/nasa/NASA-3D-Resources ("Images and Textures") |
| stars.jpg | NASA 3D Resources, "Tycho Star Map" (NASA SVS; equatorial J2000, RA 0h at the centre) |
| earth_day.jpg, earth_night.jpg, earth_clouds.png | three.js examples (examples/textures/planets), based on NASA Blue Marble and Black Marble |
| moon.jpg | NASA SVS CGI Moon Kit, lroc_color_poles_2k.tif (LRO), converted to JPEG |

Venus shows its clouds from afar and the Magellan radar surface map close up.
Uranus, the Sun and Saturn's rings are generated in code (src/visuals.ts, src/sun.ts);
the ring transmission follows the known C, B, A rings, Cassini Division, Encke Gap and F ring.

milkyway.jpg and public/data/sky_stars.json are derived from stars.jpg by data/make_sky.py:
the stars are detected as brightness peaks and drawn as points, the rest is the background glow.

moons/*.jpg: NASA 3D Resources ("Images and Textures", e.g. "Jupiter - Io (A)"). For Miranda, Ariel,
Umbriel, Titania, Oberon and Triton the never-imaged (black) parts are filled with terrain taken from the
imaged part (antipode, equator mirror, shifted copies) by data/fill_moon_maps.py; a reconstruction for the
look of the globe, not a map. The untouched maps are in moons/original/.

## Detailed maps (hd/)

The app loads these 4096 x 2048 maps only while a body is large on screen (src/visuals.ts,
`updateDetailedMaps`). They are made by data/fetch_hd_maps.py, which lines each one up with the light
map above and gives black-and-white mosaics the colour of the light map.

| File | Source |
|---|---|
| hd/mercury, venus, mars, jupiter, saturn, neptune, earth_clouds | Solar System Scope, https://www.solarsystemscope.com/textures/, CC BY 4.0 (based on NASA data) |
| hd/mars_n, moon_n, mercury_n (and _n2k) | relief baked by data/make_relief.py from altimetry: MGS MOLA (Mars), LRO LOLA (Moon), MESSENGER / USGS stereo model (Mercury); NASA and USGS, public domain |
| hd/moon | NASA SVS CGI Moon Kit, lroc_color_poles_4k.tif (LRO), public domain |
| hd/io, europa, ganymede, callisto | USGS Astrogeology, Voyager and Galileo SSI global mosaics, public domain |
| hd/titan | USGS Astrogeology, Cassini ISS global mosaic, public domain |
| hd/triton | USGS Astrogeology, Voyager 2 colour mosaic (gaps filled), public domain |
| hd/mimas, enceladus, tethys, dione, rhea, iapetus | NASA/JPL-Caltech/Space Science Institute/Lunar and Planetary Institute, Cassini colour maps (Wikimedia Commons), public domain |

pale_blue_dot.jpg: "Pale Blue Dot Revisited" (PIA23645), Voyager 1, 14 February 1990, reprocessed 2020,
NASA/JPL-Caltech, public domain (via Wikimedia Commons). The quote shown with it is from Carl Sagan,
"Pale Blue Dot" (1994).

../audio/pale_blue_dot_ru.mp3: the Russian translation of that line, read by a synthetic voice
(as are the tour texts in audio/tour/*.mp3; Microsoft Edge neural text-to-speech, ru-RU-DmitryNeural, recorded with the edge-tts tool). It is a
generic narrator voice, not an imitation of Carl Sagan.

## Earth close up

Map tiles streamed while the camera is near the Earth (src/earth.ts) come from NASA GIBS
(https://earthdata.nasa.gov/gibs), part of NASA's Earth Observing System Data and Information System:
BlueMarble_ShadedRelief_Bathymetry (500 m per pixel) and VIIRS_CityLights_2012. They are not stored here.
