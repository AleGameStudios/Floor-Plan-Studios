# Architecture

Floorplan Studio is an Electron app written in plain JavaScript. One project object is the single source
of truth: the 2D plan, the illustrated render, the 3D view and the area stats are all derived from it.

```mermaid
flowchart LR
  subgraph Renderer["Renderer (sandboxed page)"]
    UI["panels.js / editor.js"] --> State["app.js state"]
    State --> Draw["draw.js (SVG plan + render)"]
    State --> View3D["view3d.js (Three.js)"]
    State --> Claude["claude.js (prompts, validation)"]
  end
  Renderer -- "preload.js API (IPC)" --> Main["main.js (Node)"]
  Main --> FS[("designs folder")]
  Main --> CLI["claude CLI (child process)"]
```

## 1. Two processes

| | Main process (`main.js`) | Renderer (`src/`) |
| --- | --- | --- |
| Runs | Node.js, full OS access | The UI, treated as untrusted |
| Does | Files, designs folder, settings, menus, runs `claude` | Editing, drawing, 3D, validation |

- The window is created with `contextIsolation: true`, `nodeIntegration: false` and `sandbox: true`, so page code cannot use Node or the file system.
- `preload.js` exposes a short list of named functions through `contextBridge`. That is the only way across.
- IPC styles:
  - `invoke` / `handle` (request and reply): `file:open`, `file:save`, `file:saveAs`, `file:exportPng`, `file:exportSvg`, `designs:list|load|save|delete`, `settings:get|set`, `claude:status|run|cancel`.
  - `send` / `on` (one-way notices): `app:dirty`, `app:title`, `app:theme`.
  - `prefs:bundled` is a single synchronous call when the preload starts.
- The Content Security Policy only allows scripts that ship with the app (`script-src 'self'`), which is why Three.js is vendored.
- Design ids must match `^[A-Za-z0-9_-]{1,64}$`, so an id cannot point outside the designs folder. Deleting a design moves it to the system Trash.

## 2. Data model (`src/model.js`)

- **Walls** are centre lines with a thickness: `{ id, x1, y1, x2, y2, t, kind }`, in metres.
- **Openings** (doors, windows) sit on a wall at a position along it, with width, height and sill height.
- **Rooms** are polygons (arrays of `{x, y}` on wall centre lines). Their clear size insets each edge by half its wall (`clearArea`).
- **Items** (furniture) and **plants** have a position, size and rotation. **Areas** are ground surfaces.
- **Irrigation:** the water well is an item (`kind: 'well'`) with `flow` (L/min) and `pressure` (bar). **Zones** have one valve each (`valve: {x, y}`), a kind (spray, rotor, drip) and a run time. **Sprinklers** (`x, y, r, arc, dir`, arc clockwise from east) and **drips** (polylines) belong to a zone. Pipes are not stored.
- `addWall` merges collinear stretches; `shiftLine` moves a whole straight run of wall; `classifyWall` tests points 0.3 m on each side to tell exterior from interior walls.
- `normalize()` repairs and migrates every loaded project, so older files open in newer versions.

## 3. State, undo and saving (`src/app.js`)

- One `state` object lives in a closure; `refresh()` redraws on the next animation frame.
- Undo stores JSON snapshots (limit 200). `beginChange()` / `endChange()` wrap a drag so it becomes one step.
- Autosave runs 1.2 s after the last change. Designs are written to a `.tmp` file and then renamed, so a crash cannot leave a half-written file.
- File formats: `.fpdesign` (`{ kind, version: 1, meta, project }`) in the app's designs folder, and `.fplan` for Save As.

### Design files for other computers (`.fpstudio`, `src/transfer.js`)

One JSON file that rebuilds a design exactly elsewhere, with no Claude involved:

```
{ "format": "floorplan-studio-design", "formatVersion": 1,
  "app": { "name": "Floorplan Studio", "version": "0.1.0" }, "exportedAt": "...", "name": "My house",
  "summary": { "walls": 18, "rooms": 14, ... },        informative only
  "view": { "fp.time": "14.75", "fp.detail": "2", ... }, 3D look: sun, detail, lens, FOV, size feel, eye height
  "checksum": "sha256-<hex>",                            over JSON.stringify(project)
  "project": { ... } }                                   the design exactly as stored
```

- Everything a design has lives in `project` (lot shape, walls, openings, rooms, surfaces, plants, fences, gates, furniture, irrigation, framing, electrical, plumbing, groups, style, roof, settings), so the file is the whole design.
- Import refuses a file whose checksum does not match (damaged or edited) or whose `formatVersion` is newer than the app.
- The importing app runs the same `normalize()` it runs on every load and compares the result with the file (key order ignored). Equal means an exact rebuild; otherwise the person is told the design came from a different version.
- Imports are always added as a new design; nothing existing is replaced. `.fplan` and `.fpdesign` files import the same way (without a checksum).
- Main-process handlers (`file:exportDesign`, `file:importDesign`) only read or write paths picked in a system dialog, and refuse files over 64 MB.
- `test/transfer.test.js` covers the round trip, damaged and newer files, and older formats.

### Claude set-up from the home screen (`src/claude-account.js`)

- One shared state for the home screen and the chat: last `claude:status`, sign-in and install progress.
- **Set up Claude** installs Claude Code if it is missing (`claude:install`: Anthropic's official installer, `install.sh` or `install.ps1` from claude.ai, a fixed command the page cannot change), then runs `claude auth login --claudeai` (`claude:login`), then re-checks the status. After that every Claude feature uses it.

## 4. Geometry (`src/geom.js`)

Small, pure functions in metres:

| Function | What it does | Used for |
| --- | --- | --- |
| `area` | Shoelace formula | Room and surface m² |
| `pointInPoly` | Ray casting (odd crossings = inside) | Hit testing, label placement |
| `labelPoint` | Centroid, or middle of the widest horizontal span if the centroid falls outside (L-shapes) | Room labels |
| `project` | Closest point on a segment, `t` clamped to 0–1, plus distance | Snapping to walls, walk collision |
| `simplify` | Drops repeated and collinear corners | Clean room outlines |
| `rotatedExtents` | Axis-aligned footprint of a rotated box | Keeping furniture inside rooms |
| `subtract` | Removes an interval from a list of intervals | Cutting door and window gaps from walls |

Snapping order in the editor: a corner within 10 px, then the nearest wall, then the grid. Alt turns snapping off; Shift frees the orthogonal lock.

## 5. Irrigation (`src/irrigation.js`, `src/irrigation-panel.js`)

- **Site map:** the lot as a grid (0.5 m cells on most lots) of lawn, bed, hedge, paving, building and water, from rooms, walls, site items and surfaces. Undrawn ground is lawn; soccer fields are turf.
- **Arcs:** a sprinkler with `fit` on gets the longest run of directions whose throw lands on planting, so it never waters walls, paving, the pool or the neighbours.
- **Pipes** are routed whenever the design changes and cached per zone: a grid Steiner tree (Dijkstra from the pipe laid so far to the nearest unreached target, with a cost for turns, paving and, as a last resort, buildings and pools). The main line runs from the well to the valves; each zone runs from its valve to its heads and drip lines.
- **Checks:** zone flow against 85% of the well's flow, mixed head types, pipes under buildings, pressure, coverage. Zones the well cannot supply can be split (k-means with a capacity balance).
- **While the Irrigation tool is on** the plan is washed out with a translucent layer, only irrigation parts and the well can be picked, and the irrigation layer is drawn on top. Export includes it.
- **In 3D** (`src/irrigation3d.js`), `view3d.js` adds the heads, valve lids and drip tubing to the scene and calls `tick()` every frame. A running zone pops its heads up and throws water: a translucent sheet along each head's trajectory envelope (a fan for sprays, a sweeping jet for rotors) plus ballistic droplets aimed to land within the throw, and wet-ground overlays whose darkness builds while the zone runs and fades slowly after. Every zone in turn runs 12 s each; the orbit camera glides to the running zone.
- **Design with Claude** sends an ASCII map of the plot plus the buildings, pools, paving, hedges, beds and plants; Claude returns zones, valves, heads and drip lines. `irrigationProposal()` moves heads onto the lawn or drops them, fits arcs, gives each zone a valve and colour, and splits overloaded zones before the preview.

## 6. 3D view (`src/view3d.js`, `src/post3d.js`, `src/furniture3d.js`)

- The scene is built from the same project data; nothing 3D is saved.
- Most edits rebuild the scene. Sliding an opening and dragging furniture only move that object. Materials and textures are cached until the detail level changes.
- Lighting: hemisphere sky light plus a directional sun with soft shadows (shadow map 1024 / 2048 / 4096 by detail level). The environment map is cached per time of day and detail level. ACES tone mapping at Medium and High.
- Furniture is procedural and merged per material, which reduces draw calls.
- `post3d.js` renders to a target and applies a Panini projection for wide angles, plus a lens shift that keeps walls vertical when looking up or down.

### Walk mode

- Pointer lock for mouse look; Shift runs at 2.2×.
- Eye height comes from a 1.72 m person, scaled by the **Size feel** setting.
- Collision: a step is blocked if it comes closer to a wall than half its thickness plus the body radius. X and Z are tried separately, so you slide along walls.
- Doorways are walkable when the sill is below 0.3 m and the opening is taller than 1.8 m.

## 7. Claude bridge (`main.js` + `src/claude.js`)

```
claude -p --output-format json --tools '' --no-session-persistence --strict-mcp-config \
       --setting-sources '' --system-prompt <prompt> --json-schema <schema> --model <model>
```

- The prompt is sent on stdin. Images (floor-plan photos) are sent as stream-json, resized to a maximum of 1800 px JPEG.
- The process is spawned without a shell. On Windows, a `claude.cmd` install is run through its `cli.js` with `ELECTRON_RUN_AS_NODE`. On macOS, `PATH` is read from the login shell.
- API-key, custom-endpoint and cloud-provider environment variables are removed, and `claude auth status` must report a subscription login before any request runs.
- Requests time out after 900 s and can be cancelled.

### Validating Claude's answer

`proposal()` in `src/claude.js` never trusts the model's numbers:

- Lot 5–500 m; walls at least 0.05 m long, 0.05–0.6 m thick.
- Openings at least 0.3 m wide, clamped to their wall, and dropped if the wall does not exist.
- Rooms need 3+ points and more than 0.1 m²; colours must be valid hex; duplicate ids are regenerated.
- Furniture is clamped inside its room with an 8 cm margin, sized 0.15–8 m, rotation snapped to 90°.
- The result goes through `normalize()`, is diffed by id against the current design and shown as Current / Suggestion. Apply is a single undo step.

## 8. Packaging (`package.json` → `build`)

- electron-builder makes a Windows NSIS installer (x64), a macOS `.dmg`, Linux `.deb` packages (x64 and arm64) and an x64 AppImage.
- Build the Linux packages on Linux (`npm run dist:linux`), or from a Mac with `npm run dist:linux:docker`, which runs electron-builder's `electronuserland/builder` image. electron-builder 25's bundled `fpm` writes empty `.deb` files when run on macOS.
- There is no arm64 AppImage: electron-builder 25's arm64 AppImage runtime links the unversioned `libz.so`, which only the zlib development package installs.
- `my-data/` is copied into every installer as `resources/my-data`, so a build made on your computer carries your designs. Do not publish those builds.
- Linux specifics:
  - The `.deb` depends on `libasound2t64 | libasound2`, in that order. On Ubuntu 24.04 the bare `libasound2` is a virtual package that apt may satisfy with an OSS emulation library missing ALSA symbols, and the app then fails at start-up. It also depends on `curl`, for the Claude Code installer.
  - The `.deb` runs `build/linux/after-install.sh` and `after-remove.sh`. They link `/usr/bin/floorplan-studio`, set up Chromium's sandbox helper, and on Ubuntu 24.04+ install `build/linux/apparmor-profile` to `/etc/apparmor.d/floorplan-studio`. Those releases block user namespaces for apps without such a profile, and the app would stop at start-up. electron-builder 26 ships the same profile; these scripts are a backport for 25.
  - The window icon comes from `build/icon.png`, which is packaged for that reason.
  - Apps started from a Linux app menu get a short `PATH`, so the Claude bridge reads the login shell's `PATH` as on macOS (falling back to `/bin/bash` when `$SHELL` is unset).
  - `claude:install` uses `curl` or, failing that, `wget`.
  - Cloud sign-in is stored only when `safeStorage` has a real keyring. Electron's `basic_text` fallback uses a fixed, public key, so `cloud.js` treats it as no encryption and keeps the session in memory.

## 9. Known gaps

- Only design files have automated tests; no linting or CI.
- `file:save` accepts a path from the page, and `settings:set` accepts any key; both should be validated in the main process.
- No `setWindowOpenHandler` or `will-navigate` guard.
- No overlap check for suggested furniture; single storey only.
