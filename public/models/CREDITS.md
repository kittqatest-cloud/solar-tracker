# 3D model credits

All models come from NASA 3D Resources (https://science.nasa.gov/3d-resources/,
mirror: https://github.com/nasa/NASA-3D-Resources). NASA states these assets are
free to download and use under the NASA Images and Media Usage Guidelines.

| File | Source model |
|---|---|
| jwst.glb | James Webb Space Telescope (A) |
| hubble.glb | Hubble Space Telescope (A) |
| chandra.glb | Chandra X-ray Observatory |
| tess.glb | Transiting Exoplanet Survey Satellite (TESS) (B) |
| spitzer.glb | Spitzer Space Telescope |
| kepler.glb | Kepler (A) |
| roman.glb | Nancy Grace Roman Space Telescope (A) |
| juno.glb | Juno (B) |
| mro.glb | Mars Reconnaissance Orbiter (MRO) (C) |
| odyssey.glb | Mars Odyssey |
| lro.glb | Lunar Reconnaissance Orbiter (A) |
| parker.glb | Parker Solar Probe |
| iss.glb | International Space Station (ISS) (B) |
| voyager.glb | Voyager 3D Model, https://science.nasa.gov/resource/voyager-3d-model/ |
| newhorizons.glb | New Horizons 3D Model, https://science.nasa.gov/resource/new-horizons-3d-model/ |
| clipper.glb | Europa Clipper 3D Model, https://science.nasa.gov/resource/europa-clipper-3d-model/ |

The last three are compressed for the web (Draco geometry, WebP textures up to 1024 px).

Euclid, Gaia, Tiangong, Mars Express, TGO, Hope, Chandrayaan-2, Danuri, BepiColombo, JUICE, Lucy, Psyche,
Hera, Solar Orbiter and GuaraniSat-2 are built in code (src/procModels.ts, src/modelKit.ts) after published
images and drawings.

## Milky Way map (start screen)

`public/textures/galaxy_light.webp`, `public/textures/galaxy_dust.webp`: "The best Milky Way map by Gaia", ESA/Gaia/DPAC, Stefan Payne-Wardenaar, CC BY-SA 3.0 IGO
(https://www.esa.int/ESA_Multimedia/Images/2025/01/The_best_Milky_Way_map_by_Gaia).
Split into starlight and dust by `data/prepare_galaxy.py` for the volumetric galaxy of the start screen; the derived files keep the same licence. Names of the spiral arms and the scale come from ESA's labelled copy of the map.
- lm.glb (Apollo Lunar Module), astronaut.glb, osirisrex.glb: NASA 3D Resources, public domain, compressed
- perseverance.glb (Mars 2020 Perseverance Rover), rosetta.glb (Rosetta): NASA 3D Resources, simplified and compressed
