# Solar Tracker

Live 3D view of the Solar System: planets, the Moon, all ~43,000 near-Earth asteroids,
space telescopes and upcoming close approaches to Earth. UI language: Russian.

Live site: https://kittqatest-cloud.github.io/solar-tracker/ (rebuilt daily with fresh data by GitHub Actions).

## Run

```
npm install        # also copies the Draco decoder into public/draco
npm run data       # downloads fresh data into public/data (MPC, JPL, CNEOS, Horizons)
npm run sky        # builds the star points and Milky Way glow from the NASA star map
python data/fetch_far.py   # main belt and outer Solar System from the full MPC catalog (~95 MB download)
npm run dev        # http://localhost:5173
```

`npm test` checks the orbit math against JPL Horizons reference positions
(`python data/make_fixtures.py` refreshes them after `npm run data`).

## How it works

- `data/fetch_data.py` builds static files: MPC NEA orbits (all at one recent epoch),
  JPL SBDB physical data and PHA flags, CNEOS close approaches and Sentry risk list,
  JPL Horizons positions of space telescopes. No server is needed at run time.
- `src/asteroids.ts` propagates every asteroid orbit on the GPU (Kepler's equation in
  the vertex shader), so the cloud moves smoothly at any time speed.
- `src/planets.ts` uses the JPL approximate planetary elements (valid 1800-2050).
- `src/bodies.ts` has the Moon model, telescope interpolation and UI texts.
- `src/modelViewer.ts` shows NASA glTF models (`public/models`, see CREDITS.md).

Accuracy: two-body propagation from the MPC epoch; good for display near today,
drifting slowly for dates years away. Official distances come from CNEOS.
