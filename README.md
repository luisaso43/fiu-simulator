# FIU Simulator

A browser game set on FIU's Modesto A. Maidique Campus, built from real OpenStreetMap data with Three.js and Vite.

## Run it

Open this folder in VS Code, open the terminal (Terminal > New Terminal), and run:

```
npm install
npm run fetch-map
npm run dev
```

Then Ctrl+click the `http://localhost:5173` link.

- `npm install` downloads Three.js and Vite (only needed once).
- `npm run fetch-map` saves FIU's buildings and roads to `public/fiu-map.json` (run again to refresh the map).
- `npm run dev` starts the game. Press Ctrl+C in the terminal to stop it.

## Files

- `src/main.js` - the 3D scene: buildings, roads, water, labels, camera controls
- `src/config.js` - the map area (change `BBOX` to load more or less of campus)
- `scripts/fetch-map.mjs` - downloads the map data
- `index.html` / `src/style.css` - loading screen, HUD, colors (FIU blue and gold)

## Next steps

1. Player character with WASD movement and a follow camera
2. Collisions with buildings
3. A golf cart to drive, or a timed "get to class" mission

Map data © OpenStreetMap contributors (ODbL).
