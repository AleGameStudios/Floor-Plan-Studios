<p align="center">
  <img src="build/icon.png" width="96" alt="Floorplan Studio icon">
</p>

<h1 align="center">Floorplan Studio</h1>

<p align="center">
  Desktop app for designing a house and the whole plot of land together.<br>
  Draw it in 2D, walk through it in 3D, and get AI suggestions for layout, furniture and landscaping.
</p>

<p align="center">
  <img alt="Electron 33" src="https://img.shields.io/badge/Electron-33-47848F?logo=electron&logoColor=white">
  <img alt="Three.js r158" src="https://img.shields.io/badge/Three.js-r158-000000?logo=threedotjs&logoColor=white">
  <img alt="Vanilla JavaScript" src="https://img.shields.io/badge/JavaScript-vanilla-F7DF1E?logo=javascript&logoColor=black">
  <img alt="Windows, macOS and Linux" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue">
</p>

---

## Features

- **Plan editor** – walls, rooms, doors, windows, furniture, ground surfaces (23 materials, 15 of them path and road surfaces such as asphalt, concrete, gravel, crushed stone, decomposed granite, cobblestone, granite setts, brick, flagstone, sandstone, pavers, terracotta and grass pavers, plus lawn, beds, hedges, decks and pools), plants, fences (large boundary fences and low white picket fences, each with an adjustable height) and **gates** (ten kinds, from pedestrian and double drive gates to sliding, cantilever and picket gates, which sit in a fence and cut an opening in it), with snapping to corners, walls and grid.
- **Backyard builder** – swimming, oval, kidney, plunge pools, a hot tub, a quincho (BBQ pavilion), a built-in parrilla, a soccer field and full or half basketball courts. Pick one in the Backyard drawer (P), set its width and depth, place it on the lot, then select it to resize or rotate it any time.
- **Select many, group and move** – drag a box on empty ground to select several things (left to right takes what is fully inside, right to left takes anything it touches), Shift-click or Ctrl-click to add or remove one, Ctrl+A for everything. Drag any selected part to move the lot, type an exact position, rotate 90° (`[` `]`), duplicate or delete them together. **Group** (Ctrl+G) keeps them together, saved with the design, so one click selects and moves the whole group; Ungroup is Ctrl+Shift+G. "Select whole house" on a room picks up its walls, doors, windows, furniture and plants.
- **Irrigation** – place the water well, then lay out zones, pop-up sprays, rotors and drip lines (for hedges, beds and trees). While the Irrigation tool (I) is on, the rest of the plan fades so zones and pipes stand out. Pipes route themselves from the well to the valve box and on to every sprinkler, around the house and the pool. Each sprinkler's arc turns away from walls, paving and the pool by itself. The panel checks every zone against the well's flow and pressure, shows lawn coverage and dry spots, and lists the materials. **Design with Claude** lays out the whole system around your lawn, house, pool, paving and hedges.
- **Live area stats** – m² per room, usable and built totals, covered areas, lot coverage, lawn and surfaces by material. Room sizes are clear floor between wall faces.
- **Import a house** – bring a house you designed in another design onto this plot: tell Claude where it goes and which way it faces (or set the position and turn yourself), preview it, then apply.
- **Illustrated render** – a top-down render drawn to exact proportions (floors, lawn, pool, trees, furniture, shadows, dimension lines). Export as PNG or SVG.
- **3D view** – built from the plan. Each house gets its own roof. Orbit with the roof on or off, click to select, drag furniture across the floor and doors/windows along their wall.
- **First-person walk** – W A S D, mouse look, Shift to run, wall collision and walkable doorways. Mouse look uses raw input with spike filtering, and a **Mouse look speed** setting in the Walkthrough section tunes it. A Panini wide lens and upright-wall lens shift make rooms feel true to size.
- **House styles** – eight one-click styles (Modern, Mediterranean, Scandinavian, …) that set walls, roof, windows, doors, paint and floors.
- **Roofs, floors and paint** – six roof shapes, many roofing materials, 13 floor types and per-room wall paint.
- **Ask Claude** – describe a house in words, rebuild one from a photo of a floor plan, change a design in plain English, or furnish and landscape it. Every answer arrives as a suggestion to compare and apply or discard.
- **Autosave and undo** – designs save themselves as you work; up to 200 undo steps.
- **Light and dark themes**, or follow the system.

## Set up and first run (start here)

No coding is needed. You do the setup once, and it takes about ten minutes.

### 1. Get the app

On this page, click the green **Code** button, then **Download ZIP**, and unzip it somewhere easy such as your Documents folder. If you use Git, `git clone https://github.com/AleGameStudios/Floor-Plan-Studios.git` does the same.

### 2. Install Node.js (once)

Download the **LTS** version from [nodejs.org](https://nodejs.org) and run the installer with the default options. Node.js is what builds and starts the app. If you had a terminal window open, close it so it picks up the new install.

### 3. Start the app

- **Windows:** double-click **`Run-App.bat`** in the app folder. The first time it downloads what it needs (a few minutes), then Floorplan Studio opens. Next time it opens straight away.
- **Mac / Linux:** open a terminal in the app folder and run `npm install`, then `npm start`.
- **Want a normal installed app with a Start-menu icon (Windows)?** Double-click **`Build-and-Install.bat`** instead. It builds the installer and runs it. Windows SmartScreen may warn that the installer is unsigned: choose **More info, then Run anyway**.
- **Want an installed app on Linux?** In a terminal in the app folder, run `npm install`, then `npm run dist:linux` (on a Mac, start Docker Desktop and run `npm run dist:linux:docker` instead). On Ubuntu, Debian, Mint or Pop!_OS, install the `.deb` from the `dist` folder with `sudo apt install ./dist/Floorplan-Studio-*-amd64.deb` (`arm64` on ARM computers); Floorplan Studio then appears in your app menu. On other distributions (x64 only), use the `.AppImage`: make it executable (`chmod +x`) and double-click it.

Everything except the Claude features works at this point. You can draw, walk through in 3D and export without signing in to anything.

### 4. Connect Claude (optional, for the AI features)

The Chat and Ask Claude buttons use the **Claude Code** program on your computer and your own **Claude subscription (Pro or Max)**. Floorplan Studio never asks for, stores or sends your password or an API key.

1. On the **home screen**, click **Set up Claude** (top right). If Claude Code is already installed, the button says **Sign in to Claude**.
2. If Claude Code is not installed yet, the app installs it for you with Anthropic's official installer (it asks first, and takes about a minute).
3. Your browser opens the Claude sign-in page. Choose your Claude account and approve. When the browser says you are done, switch back to the app.
4. The button turns into **Claude · your plan**. Describe it, floor-plan images, Chat and Ask Claude now all use it. Nothing else to set up.

You can also sign in from the **Chat** panel, or install Claude Code yourself from [claude.com/claude-code](https://claude.com/claude-code).

Good to know:

- Your sign-in is kept by Claude Code in its own folder in your user profile. It is not inside this project, and the repository's `.gitignore` keeps settings and credentials out of Git, so you cannot publish them by accident.
- Only a **Claude subscription** login is used. If Claude Code is signed in with an API key (billed per use), the app tells you and will not use it. Sign out of that and sign in with your Claude account instead.
- If the app says **Claude Code was not found**, use **Set up Claude** on the home screen, or check that it is installed (open a Command Prompt, type `claude --version`) and restart the app. If it says **not signed in**, use **Sign in to Claude**.
- Claude only ever **suggests** changes. You see a Current / Suggestion preview and choose to apply it or discard it. Applying is one undo step.

### 5. Use the app

1. **Home screen:** start a new design (**Start from scratch**, **Describe it** to Claude, or **From a floor-plan image**), open the sample house, or reopen a saved design. Your work saves itself as you go.
2. **Set the plot:** click the empty ground, then set the lot width and depth in the panel on the right.
3. **Draw the house:** the left rail has the tools. Walls (**W**), Rooms (**R**), Doors (**D**) and Windows (**N**). Click to place, drag to move, and the panel on the right shows the exact sizes you can type in.
4. **Furnish and landscape:** Furniture (**F**), Backyard (**P**: pools, quincho, soccer and basketball courts, water well), Ground surfaces (**A**: lawn, paths, roads), Plants (**T**), Fences (**G**) and Gates (**J**).
5. **Irrigation (I):** place the water well and set its flow and pressure, then click sprinklers onto the lawn and drip lines along hedges, or press **Design with Claude**. The rest of the plan fades while you work; the Plan slider sets how much shows. Export saves the irrigation plan as a picture. **Watch it run in 3D** or **Walk through it** shows the system working: each zone's heads pop up and throw water along their real arcs (rotors sweep), drip lines bead, and the lawn darkens where it has been watered. In the 3D bar pick every zone in turn, one zone, or all at once; while walking, R starts or stops the sprinklers and N skips to the next zone.
6. **Select, group and move:** drag a box on empty ground to select many things. Press **Ctrl+G** to group them, then drag to move a whole house. **Ctrl+Z** undoes anything.
7. **Measure:** Distance (**M**), Laser gap (**L**) and Area (**Z**) show real sizes. The **Areas** tab in the right panel shows each room's m², lot coverage and more.
8. **See it:** the **Plan**, **Render** and **3D** buttons at the top switch views. **Walk** puts you inside the house in first person: W A S D to move, the mouse to look, Shift to run, Esc to let go of the mouse, Esc again to leave.
9. **Ask Claude:** **Ask Claude** designs a layout, furnishes or landscapes, or changes the plan in plain English. **Chat** answers questions and makes edits as you talk. **Import house** brings a house from another saved design onto this plot, and Claude can place it where you describe.
10. **Export:** the **Export** button saves the plan as a PNG or SVG.
11. **Move a design to another computer:** on the home screen, hover a design and click its export icon (or **File → Export Design File…**, ⇧⌘E). That saves one `.fpstudio` file with everything in the design. On the other computer, click **Import design…** on the home screen and pick the file: the design is rebuilt exactly, without Claude, and added next to your other designs (nothing is replaced). The file also carries the 3D look (time of day, detail, lens, eye height).

### If something goes wrong

| Problem | What to do |
| --- | --- |
| `Run-App.bat` says Node.js is needed | Install Node.js LTS (step 2), close the window and run it again. |
| The first start fails while downloading | Check your internet connection and run `Run-App.bat` again. |
| The Chat button says Claude Code was not found | Click **Set up Claude** on the home screen (step 4). |
| The sign-in page does not open | Click **Open page** next to the spinner on the home screen (or **Open sign-in page** in the chat). |
| An imported design says it is damaged or edited | The file changed after it was exported (an incomplete download, or a hand edit). Export it again on the first computer. |
| An imported design says it is from a newer version | Update Floorplan Studio on this computer, then import again. |
| Linux: the AppImage does not open on Ubuntu 22.04 or later | Install FUSE 2 with `sudo apt install libfuse2t64` (`libfuse2` on 22.04). On Ubuntu 24.04 or later, use the `.deb` instead: it adds the AppArmor rule Electron's sandbox needs. |
| Linux: Google sign-in is forgotten every time the app closes | Your desktop has no keyring, so Floorplan Studio does not store the sign-in. Install and unlock GNOME Keyring or KWallet (most desktops include one). |
| The mouse feels too fast or too slow in Walk mode | Select nothing, open the Walkthrough section in the right panel and change **Mouse look speed**. |

## Tech stack

| Layer | Technology |
| --- | --- |
| Desktop shell | Electron 33 (main process + sandboxed renderer) |
| 2D plan and render | SVG, generated in plain JavaScript |
| 3D view and walk | Three.js r158 (vendored in `src/vendor/`) |
| AI | Local [Claude Code](https://claude.com/claude-code) CLI, run as a child process |
| Packaging | electron-builder (Windows NSIS installer, macOS DMG, Linux .deb and AppImage) |

No front-end framework and no bundler: the renderer is a set of plain scripts sharing a `window.FP` namespace.

## Getting started

### Requirements

- Node.js 18+ and npm
- Optional, for the Claude features: [Claude Code](https://claude.com/claude-code) installed and a Claude Pro or Max account. Sign in from the app's Chat panel (see [Set up and first run](#set-up-and-first-run-start-here)). Everything else works without it.

### Run from source

```bash
npm install
npm start
```

### Build installers

```bash
npm run dist:win   # Windows installer (NSIS, x64) in dist/ – also buildable from a Mac
npm run dist:mac   # macOS .dmg in dist/
npm run dist:linux # Linux .deb (x64 and arm64) and .AppImage (x64) in dist/ – run this on Linux
npm run dist:linux:docker # the same from a Mac, inside electron-builder's Linux image (needs Docker)
```

The installers are not code-signed, so Windows SmartScreen may warn on first run (**More info → Run anyway**).

On Linux the `.deb` is the full install: it adds an app-menu entry, the `floorplan-studio` command, and, on Ubuntu 24.04 and later, an AppArmor profile (`build/linux/`) that lets Electron's sandbox run. The AppImage needs no install but relies on FUSE 2, and on Ubuntu 24.04 and later it is blocked by the same AppArmor rule.

## Keyboard shortcuts

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| V | Select | F | Furniture |
| W | Walls | A | Ground surfaces |
| R | Rooms | T | Plants |
| G | Fences | L | Laser measure |
| Z | Measure area | J | Gates |
| Ctrl+A | Select all | Ctrl+G | Group |
| Shift+Ctrl+G | Ungroup | Drag on empty ground | Box select |
| P | Backyard (pools, quinchos, courts, well) | I | Irrigation |
| D | Doors and openings | M | Measure |
| N | Windows | ⌘3 / ⌘4 | 3D view / Walk |
| Alt (hold) | Turn snapping off | Space (hold) | Pan |

## How the Claude integration works

The app runs the local `claude` CLI in print mode with tools disabled and a JSON schema for the answer. It never calls the API directly:

- Before each request it checks `claude auth status` and only proceeds on a Claude subscription login, never per-token API billing.
- API-key, custom-endpoint and cloud-provider environment variables are stripped from the CLI's environment, and Claude Code settings files are skipped.
- Claude only proposes geometry and placement. The app validates every number (sizes, clamps, ids, wall references) before showing a Current / Suggestion preview. Applying it is a single undo step.

## Project structure

```
main.js              Main process: windows, menus, file dialogs, designs folder, Claude CLI bridge
preload.js           The narrow API the page is allowed to call (contextBridge)
src/
  index.html         App shell
  app.js             State, undo/redo, autosave, files, export, theme, keyboard
  model.js           Project data, migrations, walls/rooms helpers, area stats
  geom.js            Plane geometry (area, point-in-polygon, projection, intervals)
  editor.js          Canvas interaction and tools
  draw.js            Plan and render drawing (SVG)
  panels.js          Toolbar, library, inspector, stats, layers, Claude dialogs
  claude.js          Prompts, JSON schemas, validation and suggestion diffs
  view3d.js          3D scene, materials, roofs, lighting, orbit/walk controls, picking
  post3d.js          Panini wide lens and upright-walls lens shift
  furniture3d.js     Procedural furniture and plant models
  catalog.js         Everything placeable: room kinds, materials, plants, furniture (real-world sizes)
  home.js            Home screen: new design three ways, reopen, import/export, Claude set-up
  claude-account.js  Claude Code status, install and sign-in, shared by home screen and chat
  transfer.js        .fpstudio design files: exact export/import between computers
  sample.js          Starter project on a 30 × 40 m lot
  icons.js           Stroke icons (24×24, currentColor)
  vendor/three.min.js
build/               App icon; linux/ holds the .deb install scripts and AppArmor profile
test/                Automated tests (npm test)
my-data/             Optional data bundled into installers (git-ignored)
```

See **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for how the pieces fit together.

## Known limitations and roadmap

- Tests cover design-file export/import (`npm test`); no CI yet. Geometry (`geom.js`) and validation (`claude.js`) are the next candidates.
- Single storey only.
- Claude's furniture suggestions are clamped inside rooms but not checked for overlap.
- The 3D scene rebuilds fully on most edits; instancing and level-of-detail would help large plans.
- Hardening: validate paths and setting keys in the main process, and block new windows and navigation.

## Contributing

1. Create a branch from `main`.
2. Keep Node and file-system access in `main.js`; expose anything the page needs through `preload.js`.
3. Run `npm start` and check the plan, 3D and walk views before opening a pull request.

## License

[MIT](LICENSE)
