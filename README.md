<div align="center">

<img src="public/vlabs-logo.svg" width="160" alt="VLabs Logo" />

<h1>VLabs — Simulator</h1>

<p><strong>A 3D breadboard you can wire and run. In your browser.</strong>
<strong>Place a part, drop its leads in the holes, draw the wires, and press play.</strong></p>

<p>
  <img src="https://img.shields.io/badge/License-MIT-feffb7?style=for-the-badge" />
</p>

<p>
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" />
  <img src="https://img.shields.io/badge/TypeScript-7-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img src="https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=white" />
  <img src="https://img.shields.io/badge/Three.js-r187-000000?style=for-the-badge&logo=threedotjs&logoColor=white" />
  <img src="https://img.shields.io/badge/Zustand-5-443E38?style=for-the-badge&logo=zustand&logoColor=white" />
  <img src="https://img.shields.io/badge/Vitest-5-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" />
</p>

</div>

---

## What is VLabs — Simulator?

VLabs Simulator is the breadboard for virtual labs. Parts sit in real holes, wires join those holes, and one running circuit drives the clock, the pin voltages, and the scope.

The board, the resistors, the LEDs, the DIP packages, and the wires are built from **raw Three.js geometry**. Every pin, copper strip, and colour band is code you can read.

Play, pause, and reset sit at the top left, next to the simulation clock. Parts, wire, scope, and more sit in the dock along the bottom. Selecting one part frames it. Scrolling back out returns to the whole board.

The catalog covers the usual bench:

- Passives — resistor, capacitor, inductor, potentiometer, photoresistor, NTC
- Semiconductors — 1N4148, zener, LED, RGB LED, 2N3904, 2N3906, 2N7000
- Switches, a relay, a DC motor, and a servo
- 555, LM358, 74-series gates, flip-flops, and CMOS counters
- Arduino Nano and ESP32 boards that run a named sketch against real pins
- A DC supply, a function generator, and a four-channel scope probe

Pin names, board sizes, and the saved-circuit format are in [`components.md`](./components.md).

The More sheet opens the bench labs: Ohm's law, Thevenin, Norton, Kirchhoff, the PN diode, a 5.1 V zener regulator, the RC step, series RLC, a half-wave rectifier with and without a filter capacitor, a transistor switch, a NAND gate, and an op-amp follower. `?lab=thevenin` loads one directly.

---

## How a circuit is saved

A layout is JSON. A part names the holes its leads occupy. A wire joins two of those holes, or an off-board terminal such as `PS1:+`.

```
{
  "version": 1,
  "board": "standard",
  "components": [
    { "id": "r1", "type": "resistor", "holes": ["c5", "c8"], "params": { "resistance": 1000 } }
  ],
  "wires": [
    { "from": "PS1:+", "to": "a5" }
  ]
}
```

Rows `a–e` are one node per column. Rows `f–j` are the other. `top+`, `top-`, `bot+`, and `bot-` are the power rails. The supply's `−` pin is circuit ground.

[`components.md`](./components.md) is the full pin reference and the rules for what can share a hole.

---

## Tech stack

| Layer           | Technology                                              |
| --------------- | ------------------------------------------------------- |
| UI              | React 19                                                |
| Language        | TypeScript 7                                            |
| App shell       | Vite 8                                                  |
| State           | Zustand 5                                               |
| 3D rendering    | **Raw Three.js** r187 — procedural geometry             |
| Studio render   | three-gpu-pathtracer                                    |
| Circuit solver  | Modified nodal analysis, stepped with the parts         |
| Tests           | Vitest 5                                                |
| Deployment      | Vercel (Vite, output `dist`)                            |
| Package manager | npm                                                     |

---

## Development

```bash
# Install dependencies
npm install

# Start dev server
npm run dev
# → http://localhost:5173

# Production build
npm run build

# Preview the production build
npm run preview

# Run tests
npm test

# Typecheck
npm run typecheck
```

Vercel can build this as a Vite app. The project root is the app, the build command is `npm run build`, and the output directory is `dist`. Node 22.12 or newer is required. Nothing here has been deployed.

---

## Attribution

The initial module was taken from [ohmlet](https://github.com/JENW1N/ohmlet).

ohmlet is licensed under the MIT License. That license requires the copyright notice to stay with the code:

```
Copyright (c) 2026 JENW1N
```

Source: [github.com/JENW1N/ohmlet](https://github.com/JENW1N/ohmlet)

---

## License

VLabs Simulator is open source under the **MIT License**.

```
Copyright (c) 2026 Shubham Singh
Copyright (c) 2026 JENW1N
```

See the [`LICENSE`](LICENSE) file for the full text.

**Third-party attribution:**

The initial module was taken from [ohmlet](https://github.com/JENW1N/ohmlet) by JENW1N, also licensed under the MIT License. Copyright © 2026 JENW1N.

---

<div align="center">

Built with care at **IIIT Sonepat**

</div>
