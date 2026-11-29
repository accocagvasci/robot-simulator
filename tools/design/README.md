# Model designs

The robots in `../../robots/` are designed in code with the builder's own snapping engine, so every
connection is a real one (pin in hole, ball in socket) and only parts from one SPIKE Prime set are used.

- `models.js` places each part with `designAttach(part, parent, parentHole, partHole, score)`:
  the builder lists every way the part can sit on that hole and the score picks the right one.
  Variants: `base`, `line`, `explorer`, `bumper`, `rover`.
- `run.cjs` runs it in headless Chrome against the local builder and saves the steps:

```
python3 -m http.server 8766   # from spike-sim/
VARIANT=rover SAVE=steps_rover.json node run.cjs models.js out/rover
```

Each step stores the part, its exact position and turn, its port, the part it is fixed to,
and the sub-assembly name shown in Build along.
