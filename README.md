# Robot Simulator for LEGO® Education SPIKE™ Prime (work in progress)

> **Live site:** https://accocagvasci.github.io/robot-simulator/ — or download
> `dist/Robot-Simulator.html` and open it by double-click (works offline).


A browser simulator where students choose parts from **one LEGO Education SPIKE Prime set (45678)**, build their robot, code it with SPIKE word blocks or Python, and test it in missions before building it for real. The Expansion Set (45681) will be an optional switch for when kits are available.

Static site: no logins. Progress is saved as files that students upload to Compass.

## Status

| Stage | What | Status |
|---|---|---|
| 1a | Parts library: every part in set 45678 as an accurate 3D model, with its real connection points | ✅ [`parts/`](parts/) |
| 1b | Builder: snap parts together, plug motors and sensors into ports A–F, kit quantity limits | ✅ first version [`builder/`](builder/) |
| 1c | Coding: SPIKE word blocks + SPIKE Python (core set first) | planned |
| 1d | Missions: movement, distance, colour, force and gyro, each with an auto-marked checklist | ✅ first version [`missions/`](missions/) |
| 2 | Full block set and Python API, all sensors, build-instruction export | planned |
| 3 | Final mission: 3D game world with race track, climbs, tunnels, lifting, following | ✅ first version (Mission 6; pushing the crate, lifting not yet) |
| Later | Teacher dashboard | future |

## Folders

- `parts/` — the parts library page (open `parts/index.html` through a web server, e.g. GitHub Pages).
  - `parts.json` — every part type in the set: quantity, colour, BrickLink and LDraw numbers, size, gear teeth and connection points (pin holes, axle holes, pins, axles, studs) in millimetres, Y up.
  - `models/<ldraw>_<colour>.json` — the part's 3D model (GLB, base64-encoded so any static host can serve it).
  - `src/gallery.js` — page source (bundled into `gallery.bundle.js` with esbuild + three.js).
- `builder/` — the builder page (`builder/index.html`, loads `../parts/`).
  - Parts bin with how many of each part are left in one set. Everything works with the mouse:
    - pick a part, move it over the robot: orange dots show usable holes/pins/axles and it snaps to a real matching connection (pin ↔ pin hole, axle ↔ axle or round hole, stud ↔ socket); **scroll** for the other ways it fits (clean fits first); **click** to place; **right-click** cancels;
    - a placed part shows three **rotation rings** — drag one to turn the part a quarter-turn at a time; it re-seats on the same connection;
    - **scroll over** a selected part for other fits, **drag** it to move it, floating bar for Another way / Add another / Remove;
    - **building underneath:** drag the yellow arrow on a selected part to lift it and everything connected to it (one stud at a time, never through the floor), or press **Lift robot ↑**; **Below** shows the underside; **Put on floor ↓** lowers each group onto the floor. Turning a part carries the parts attached to it;
    - **Mirror ⇄** (or M) copies the selected part and everything attached to it to the matching spot on the other side of the hub, snapped onto real connections; if it sits on a pin, the pin is copied too. Uses parts left in the set and gives a copied motor/sensor the next free port;
    - Front / Side / Top / 3D / Below view buttons. Keyboard shortcuts still work (arrows turn, Tab next way, Delete, Esc, Ctrl+Z/Y).
  - Records which connections are engaged (for the physics stage), assigns motors and sensors to ports A–F, warns about loose pieces, port clashes and overlaps (cables and plugs ignored), keeps the build on the floor.
  - Save/Open a `.spikebuild.json` file, autosave in the browser, undo/redo.
  - `src/snap.js` — connection matching and seating maths; `src/builder.js` — the page (bundled into `builder.bundle.js`).
- `data/` — the set inventory (`45678_bricklink.txt` from BrickLink, `45678.json` mapped to LDraw part numbers and colour codes).
To rebuild the page bundles: `npx esbuild builder/src/builder.js --bundle --format=esm --target=es2022 --minify --outfile=builder/builder.bundle.js` (needs `three` and `three-mesh-bvh` from npm; same for `parts/src/gallery.js`).

- `tools/` — the converter:
  - `build_parts.py` rebuilds `parts/` from scratch (downloads the LDraw and LDCad libraries into `.cache/`).
  - `ldraw2glb.py` turns LDraw parts into GLB models.
  - `snaps.py` reads connection points from the LDCad Shadow Library.

## Accuracy notes

- Part shapes come from the LDraw library, which models real LEGO parts to the millimetre (1 LDU = 0.4 mm).
- The battery comes fitted inside the hub, so the hub model includes it and it isn't listed separately.
- Two 1×1 round eye tiles use the closest eye print in LDraw; the tile shape is exact.
- The rubber belt and flexible hose are shown in their resting shape.


### Build along (model library)

**Build a model** opens our own robot designs (all from one set 45678, all real connections, made in
`tools/design/`): Driving Base, Line Follower (colour sensor), Wall Explorer (distance sensor),
Bumper Bot (force sensor) and Sensor Rover (all three). Students follow step by step: the part to
find glows blue in the bin, a blue outline shows where it goes and the camera turns to it; bringing
the right part near the outline snaps it in, the wrong part or spot gets a hint. Back, Show me and
Place it for me (counted) are there for help. When finished: Test it (missions stage), Change it,
Save. "Change it" on the Driving Base or Rover opens the **Sumobot challenge** card with rules and a
"Check my sumobot" button (25 × 25 cm, colour sensor down, distance sensor forward, all connected).
Ball joints (caster ball in its socket) now snap as real connections.


### Cables and ports

Every motor and sensor has a cable drawn to its port on the hub, and the hub shows the port letters
(A, C, E down the left side, B, D, F down the right, USB end at the top, as on the real hub). A new
device is plugged into the nearest free port; click the device, then a letter on the hub (or the A–F
buttons in the panel) to move it. Taking a port that's in use unplugs the other device, with a
message. A red plug means not plugged in. In Build along each device is followed by a cable step
("click port E"); a wrong port gets a hint. Our models use: left motor E, right motor F, colour
sensor C, force sensor D, distance sensor A (E and F are the hub's high-speed ports).

The saved robot file and the missions hand-off (`Use in missions`, or `Test it` after a guided
build) include a `ports` map, e.g. `{"E": {"device": "medium motor", ...}}`, so missions and code
blocks can offer the right ports. Use in missions refuses until there is a hub, every cable is
plugged in and nothing is loose.


### Coding + test field (`code/`)

**Code it ▶** in the builder (or Test it / Use in missions) opens `code/index.html` with the student's own
robot; built-in models and saved robot files can be picked there too.

- **Word blocks** (Blockly, Apache-2.0) with the SPIKE App 3 groups, colours and wording: Motors, Movement,
  Light, Sound, Events, Control, Sensors, Operators, Variables. Port menus list the robot's real ports
  first (e.g. movement motors E+F, colour sensor C).
- **Python tab**: the same program as SPIKE App 3 Python (`motor_pair`, `color_sensor`, `runloop` …),
  read-only with Copy. (Running typed Python in the simulator is a later step.)
- **Test field**: 2.4 × 1.2 m mat with a black line loop, red/green stop marks, colour squares, a
  distance lane, walls and a box. The robot drives from its real geometry: which motor turns which wheel,
  wheel size, motor direction; movement blocks use SPIKE's rules (left motor counter-clockwise for
  forward, steering −100…100, 1 rotation = 17.5 cm by default). Sensors are read from where they sit on
  the robot: colour sensor samples the mat under its lens (colour + reflected light, fades with height),
  distance sensor ray-casts at the walls/box, force sensor presses when its button touches. Hub: 5×5
  light matrix, centre light, beeps, timer, yaw. Bumping a wall stops the robot like a real one.
- Save/Open programs as `.spikecode.json` (blocks + the Python + the ports used).
- **Help for students**: each colour group opens with a line saying what it's for; hovering any block
  (in the menu or the program) shows what it does in the help bar; right-click → "What does this block
  do?" or the help bar's Example button opens a pop-up with the explanation, a tip, a small example
  program (and its Python) and "Add this example to my program". **📘 Block guide** lists every group
  and block with an Example button. All 65 blocks have an example (tested).
- **Draggable divider** between the blocks and the field (remembered; double-click resets), plus
  "Field only".

Checked: "move forward 20 cm" on the Driving Base travels 200 mm straight; Line Follower finds the line
and follows the whole loop (mean 2.6 cm from the line); Wall Explorer stops 9.5 cm from the box with
"closer than 10 cm"; Bumper Bot stops when its force sensor touches the box.


### Missions (`missions/`)

The field menu at the top of the field (next to Top / 3D / Follow) switches between the test field and six
mission fields, built in Blender by `tools/arenas/build_arenas.py`:

| Mission | Field | Checklist |
|---|---|---|
| 1 · Drive a square (motors) | 1.6 × 1.6 m | red square → blue square → park inside the yellow box |
| 2 · Stop at the wall (distance) | 0.8 × 2.2 m | stop 10–20 cm from the wall; never touch it |
| 3 · Line follow (colour) | 2.2 × 1.6 m | follow the loop past red, green, blue, yellow (read by the colour sensor's lens); back to start |
| 4 · Press the buttons (force) | 1.6 × 1.6 m | press red, green, blue in order with the force sensor |
| 5 · Gyro maze (yaw) | 2 × 2 m | pass the three turn marks; park in the yellow box; never bump a wall |
| 6 · Grand Challenge | 6 × 4 m | race a lap (kerbs, entry gap); line follow; climb the 14° ramp and go through the tunnel; distance stop; push the crate into the square |

- A mission card on the field shows what to do and ticks tasks off as the robot does them (auto-marking).
  Ticks stay across runs until **Start again**; "never bump" tasks must be done in the same run. A warning
  shows if the robot lacks a sensor the mission needs.
- **💾 Save result** asks for the student's name and downloads `<name>_<mission>.spikemission.json`
  (ticks with run and time, robot, ports, and the program as blocks and Python) to upload to Compass.
- Simulator additions for the arenas: walls at any angle and height, ramps and plateaus (the robot climbs
  and tilts; a step over 12 mm, like the side of the ramp, stops it), a tunnel roof (only stops robots
  taller than 26 cm), a crate the robot can push, and a bump counter. The colour sensor reads a top-down
  picture painted from the same Blender geometry.
- `missions/<id>.json` holds the 3D model (GLB, base64) and the data: paint layers, walls, ramp surfaces,
  zones, start, intro and tasks. Rebuild with `pip install bpy` then `python3 tools/arenas/build_arenas.py`
  (`--blend` also saves editable `.blend` files, `--no-render` skips the previews in `tools/arenas/previews/`).

Checked with the built-in models and block programs: every mission's checklist completes, and wrong
programs (driving into the wall, stopping short of the goal, driving at the side of the ramp) don't tick.

### Welcome page, single file, credits

- `index.html` is the welcome page: title, the four steps (Build → Plug in → Code & test → Build it for
  real), mouse tips, how to save work for Compass, and buttons to follow a model, build your own, or code.
  Builder and coding pages have a ⌂ Home button.
- **Offline single file**: `dist/Robot-Simulator.html` (~18 MB) holds the welcome page, builder,
  coding page, every part, the robot models, the mission fields and the editor images; it opens by double-click in Edge or
  Chrome with no server. Rebuild with `python3 tools/build_single.py [--author "…"]` after changing the
  bundles. Linked from the welcome page.
- **About / credits** panel on every page (LDraw CC BY, LDCad shadow library CC BY-SA, Blockly
  Apache-2.0, three.js MIT, LEGO trademark note), from `tools/about.html` via `tools/apply_about.py`.
  The author line is set with `window.SPIKE_AUTHOR` in that file (empty = no line).

## Credits

- Blockly (Apache-2.0) for the word-block editor. and licences

- **3D part models:** [LDraw.org Parts Library](https://www.ldraw.org), CC BY 2.0 / CC BY 4.0 (see each part's LDraw header). Mirror used: [gkjohnson/ldraw-parts-library](https://github.com/gkjohnson/ldraw-parts-library).
- **Connection points:** [LDCad Shadow Library](https://github.com/RolandMelkert/LDCadShadowLibrary) by Roland Melkert, CC BY-SA 4.0. The connection data in `parts/parts.json` is derived from it and is shared under CC BY-SA 4.0.
- **Set inventory:** BrickLink catalogue entry for set 45678.
- **Rendering:** [three.js](https://threejs.org), MIT.
- The physics and mission stages are planned to build on [GEARS](https://github.com/QuirkyCort/gears) by Cort Wee (GPL-3.0), like the Robot Lab.

LEGO®, SPIKE™ and the LEGO Education logo are trademarks of the LEGO Group, which does not sponsor, authorise or endorse this project.

## Licences and trademarks

See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for the parts library (CC BY), the connection data
(CC BY-SA 4.0 — shared on the same terms), Blockly (Apache 2.0) and three.js / three-mesh-bvh (MIT).
LEGO®, the LEGO logo, SPIKE™ and the SPIKE logo are trademarks of the LEGO Group, which does not
sponsor, authorize or endorse this site. The simulator's own code and robot designs are not yet
licensed for reuse; please ask before copying them.
