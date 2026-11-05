# Components

VLabs Simulator is a breadboard you build in the browser. Parts sit in real holes, wires join those holes, and the solver produces the voltages and currents you read back in the properties panel and on the scope.

## The board

A solderless breadboard has two terminal blocks and four power rails.

| Rows | What they are |
|---|---|
| a–e | Top terminal block. Five holes in one column are one node. |
| f–j | Bottom terminal block. Same rule, separate from a–e. |
| `top+` `top-` `bot+` `bot-` | Power rails. Every hole on one rail is the same node. |

The center channel splits a–e from f–j. A DIP package straddles that channel. A jumper wire is what connects the two halves.

Three board sizes:

| Size | Columns | Rail holes | Tie points |
|---|---|---|---|
| Half | 30 | 25 | 400 |
| Standard | 63 | 50 | 830 |
| Lab XL | 126 | 100 | 1660 |

Identical boards can sit side by side (up to 6) and front to back (up to 4). Column numbers continue across a row, and each power rail stays one bus along that row. A rigid package cannot sit across the gap between two modules. Wires and loose leads can.

Hole names look like `c12` (row c, column 12) or `top+3` (positive top rail, index 3).

## How a circuit is saved

A layout is JSON:

- `version` is `1`
- `components` is the parts list. Each part has an `id`, a `type`, and either `holes` (one hole per lead) or `at` (the anchor hole of a package)
- `wires` joins two endpoints. An endpoint is a hole, or an off-board terminal such as `PS1:+`
- `board` is `half`, `standard`, or `labxl`

A lead and a wire cannot share one hole. Use another hole on the same strip.

## Power

Every circuit needs one DC supply. Its `−` pin is circuit ground. The `+` pin is the positive rail. Voltage is adjustable from 0 to 15 V while the simulation runs.

The function generator is a second source: sine, square, or triangle, with frequency, peak amplitude, and DC offset. Tie its ground to the supply ground.

## Passives

| Part | Leads | What it does |
|---|---|---|
| Resistor | p1, p2 | Ohmic. Default 1 kΩ. Put 220 Ω–1 kΩ in series with every LED. |
| Capacitor | p1, p2 | Default 10 µF. If polarized, p1 is +, p2 is −. |
| Inductor | p1, p2 | Coil. Default 10 mH. |
| Potentiometer | ccw, wiper, cw | Three-lead pot. Turn the wiper while the sim runs. The body covers the holes beside the leads. |
| Photoresistor | p1, p2 | About 200 kΩ in the dark, about 200 Ω in bright light. The light slider is live. |
| NTC thermistor | p1, p2 | 10 kΩ at 25 °C, Beta 3950. Drag temperature while the sim runs. |

## Semiconductors

| Part | Leads | What it does |
|---|---|---|
| Diode (1N4148) | anode, cathode | Conducts anode to cathode with about a 0.7 V drop. |
| Zener | anode, cathode | Same forward drop. Reverse-biased, it holds near vz (default 5.1 V). Cathode toward the higher potential, with a series resistor. |
| LED | anode, cathode | Red, green, yellow, blue, or white. Series resistor required. Current held above 30 mA burns it out. |
| RGB LED | R, G, B, cathode | Common cathode. Each color is its own junction. One resistor per anode. |
| NPN (2N3904) | emitter, base, collector | Drive the base through 1 kΩ–10 kΩ. |
| PNP (2N3906) | emitter, base, collector | Complementary to the NPN. |
| N-MOSFET (2N7000) | source, gate, drain | Turns on around 2 V gate-to-source. |

## Switches

| Part | Leads | What it does |
|---|---|---|
| Pushbutton | A1, A2, B1, B2 | Momentary. Straddles the channel. A side and B side meet while it is held. |
| Slide switch | a, common, b | SPDT. Common connects to a or b. |
| DIP switch ×8 | 1A–8A, 1B–8B | Eight switches in a DIP-16. Each switch joins its A pin to its B pin when on. |
| Relay | coilA, coilB, COM, NO, NC | 5 V coil, 70 Ω. Pulls in above 40 mA, drops out below 15 mA. COM goes to NO when energized, otherwise to NC. |

## Sources and motion

| Part | Leads | What it does |
|---|---|---|
| DC supply | +, − | Off the board. `−` is ground. |
| Function generator | out, gnd | Off the board. `out = offset + amplitude · wave`. |
| DC motor | p1, p2 | Armature resistance, back-EMF, and inertia. Swap the leads to reverse the shaft. |
| Servo | vcc, gnd, sig | Needs about 5 V. A 50 Hz pulse of 1.0 / 1.5 / 2.0 ms sets the horn to 0° / 90° / 180°. |

## Displays

| Part | Notes |
|---|---|
| 7-segment | Common cathode, DIP-10 across the channel. A–G and DP are anodes. COM goes to ground. Use series resistors, or drive it from a CD4511 or CD4026. |
| Buzzer | Sounds when more than about 1 V is applied, p1 positive. |

## Logic and analog ICs

Packages straddle the channel. Pin 1 is the anchor hole in row f. VCC and GND (or VDD and VSS) must be wired or the chip does nothing useful.

| Part | Package | Behavior |
|---|---|---|
| NE555 | DIP-8 | Timer. Astable frequency is about `1.44 / ((RA + 2·RB) · C)`. |
| LM358 | DIP-8 | Dual op-amp. Output swings from 0 V to about VCC − 1.2 V. |
| 7400 | DIP-14 | Four NAND gates. |
| 7404 | DIP-14 | Six inverters. |
| 7408 | DIP-14 | Four AND gates. |
| 7432 | DIP-14 | Four OR gates. |
| 7486 | DIP-14 | Four XOR gates. |
| 7474 | DIP-14 | Two D flip-flops, rising-edge clock. Clear and preset are active-low; tie them high when unused. |
| CD4017 | DIP-16 | Decade counter. One of Q0–Q9 is high. Advances on rising clock. |
| CD4026 | DIP-16 | Decade counter with A–G outputs for a common-cathode display. Carry chains to the next digit. |
| CD4511 | DIP-16 | BCD latch and 7-segment decoder for a common-cathode display. |
| 74193 | DIP-16 | 4-bit up/down counter with parallel load. |
| CD4040 | DIP-16 | 12-bit ripple counter. Advances on the falling clock edge. |

Logic outputs are push-pull. Unconnected inputs are not a valid logic level.

## Boards with a program

These are not instruction-set emulators. A named sketch runs against real pins: outputs drive the net, inputs read the net.

**Arduino Nano.** DIP across the channel, anchor is D2 in row f. Power 5V and GND from the supply. The 3V3 pin is a regulator output. Sketches: blink, fade, button, traffic, chase, meter, servo, servo-sweep. The onboard LED follows D13. PWM on a pin is 490 Hz. Servo pulses on D9 are 1.0–2.0 ms at 50 Hz.

**ESP32 devkit.** Anchor is the 3V3 pin in row a; the other header is row j. Power the 3V3 pin and GND, not 5V. GPIO is 3.3 V. GPIO34 and GPIO35 are inputs only. The onboard LED is GPIO2. The same sketches map onto different pins (button on GPIO4, traffic on GPIO25–27, chase on GPIO12–19, meter from GPIO34 to PWM on GPIO18). There is no radio.

Changing the sketch rebuilds the circuit. It is not a live knob.

## Scope

The oscilloscope probe has one tip. Drop it on any hole and that net is plotted on the scope, channels 1–4.
