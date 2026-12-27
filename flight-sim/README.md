# Altitude

A WebGL 2 flight simulator for computers, tablets and phones. Launch it from this repository's root directory with Python 3.10 or newer.

```powershell
python flight-sim/launch.py
```

The launcher serves only the simulator on the loopback interface, opens your browser and prints its URL. Keep the console open while flying. Press Ctrl+C to stop it. If you already serve this directory over HTTP, open `flight_simulator.html` on that server instead. Browser module and worker restrictions prevent direct file access.

## Renderer maintenance

The bundled Three.js r170 in `vendor/three.module.min.js` has five small local changes, listed with their reasons in `tools/patch-three.mjs`:

- A render target with `deferResolve` set keeps its samples at the end of `WebGLRenderer.render`. `Atmosphere.draw` sets it between consecutive writes to the land target, so that only the last draw publishes its colour and depth. Keep the flag off for any draw followed by a texture read.
- Three changes let `gate.js` put off making or using a shader program. The object is then left out of that draw.
- A multisampled target whose depth is never read back gets no second depth buffer.

To install them again, or on a new version, run `node flight-sim/tools/patch-three.mjs` with the path of the stock file. The checks confirm that the bundled file is the stock release with these changes and nothing else.

The canvas, cockpit and instruments always have the selected resolution. The world is drawn at the share of it given by `render` in `graphics.js`, times the scale of the frame-rate guard, and `temporal.js` rebuilds the rest from earlier frames. Shaders drawn over the finished picture read the smaller depth through `landRange()` in `depth.js`. The performance harness records both sizes and the active depth mode.

**Automatic** quality times a short shader benchmark at start. The limits in `graphics.js` are estimates and have not been calibrated on a range of real cards. Where the browser offers timer queries (`gpu-timer.js`), the guard in `pace.js` first trims whichever of clouds, reflections or shadows takes more than its share, then the resolution. A minute with much time to spare, or far too little, moves the next visit one profile up or down.

Ground pictures are compressed to BC1 in the scenery workers when the card reads that format (`geo/compress.js`). Terrain meshes also come from the workers. Far trees are single cards and small far buildings are boxes (`simplify` in `geo/buildings.js`). `near-trees.js` replaces up to 420 crowns within 350 m by detailed trees. `ground-maps.js` holds the close-up ground patterns. The terrain material uses all 16 texture units that WebGL2 guarantees, so another one needs a texture array.

`ocean.js` adds up a JONSWAP wave spectrum with a Fourier transform on the graphics card. The displaced surface near the camera uses the terrain material, and only tiles close to it compile the test that leaves their own sea out.

What one can see through on an aircraft leaves no depth behind, so haze and cloud beyond it would cover it. Glass, a spinning propeller, the afterburner's flame and the glow of lamps are therefore marked with `veil()` in `airframe.js`, and `atmosphere.js` draws them by themselves once haze and cloud are in the picture.

### Finding what is slow

**Settings → Test the speed of this device** is offered during a flight. The flight stands still for about 25 seconds while `benchmark.js` draws the same view in six ways: outside and cockpit, each also with fewer pixels, and once with simpler clouds. It then says whether the graphics card, the processor or something else sets the pace, offers a lower quality where that would help, and gives a text to copy with the time of every part. That text includes the graphics card, browser and screen size, and stays in the browser until somebody copies it.

What is saved where nobody sees it:

- Seen from a flight deck, the world is drawn only in the windows. `window-strips.js` cuts the picture into 24 upright strips and finds the glass in each. The rest is marked as near, so the card skips terrain behind the panel, and the sky, cloud and filter passes leave it out. That is about a third of the picture looking ahead.
- The wide shadow maps wait longer for new scenery the higher the aircraft is, and carry no buildings above 3,000 m. The aircraft's own shadow is drawn at most 25 times a second.
- The sky tables are redrawn once the sun, height or weather has really changed, not on every frame.
- Below 60 % world scale the guard in `pace.js` also makes the finished picture smaller, down to 70 %, but keeps that only if frames get at least 8 % shorter.

`tests/perf.cjs` gives a finer breakdown on a computer with Playwright and a real graphics card.

### Keeping the graphics

A browser takes WebGL away from a page when the graphics card runs out of memory, or when it is kept busy for too long at a stretch. In Chrome, Edge and Safari one failed request for memory is enough. Windows resets a card that spends two seconds on one task, and Chrome ends its own graphics process when that hangs for 15 to 30 seconds. After a second loss within two minutes Chrome and Edge refuse graphics to the site until the two minutes are over. The browser's own reload button lifts that; `location.reload()` does not. The rules that follow from this:

- **A little per frame.** `gate.js` lets at most three new shader programs and about 24 MB of new pictures into a frame, and a program only once the browser reports it ready. `Atmosphere.prepare` compiles the full-screen passes and fills the cloud noise in small steps before the first picture. After a change of view, aircraft or place the last picture stays up until the new one is whole (`View.settle` and `View.hold`), and the flight waits.
- **Bounded memory.** `gpu-memory.js` counts what the page asks for, since browsers do not say how much there is. `memory` in `graphics.js` is the share of aircraft and scenery. When it is used up, `geo/keep.js` first drops ground tiles that are out of sight, then draws detailed scenery nearer. Painted pictures are compressed to BC7 where the card reads that (`pictures.js`). Targets that only one view needs are given back.
- **Relief.** Six frames in a row over 250 ms lower the resolution and all effects at once, and then the quality profile (`pace.js`).
- **Recovery.** `recovery.js` asks for the graphics back until they return, and says how long a refusal can last. Everything drawn on the card is drawn again, and the flight waits until the picture is whole. Each loss lowers quality by one level: the first for that visit, another within two weeks for good. A loss in the background or just after the computer has slept changes nothing (`losses.js`).

Do not ask WebGL for errors or link states while drawing, and do not let lights start or stop casting shadows in flight: that compiles every lit material again. Fade `shadow.intensity` instead.

**When it still happens**, choose **Copy report** in the message, or later under **Settings → Graphics details**. The report lists the last six losses with the graphics card, memory, frame times and view. It stays in the browser until somebody copies it. Adding `?debug` to the address shows the memory in use. In Chrome and Edge, `chrome://gpu` lists the driver's own messages at the end.

### Cloud rendering

The cloud pass uses a 16 KiB rank texture generated once at startup by `cloud-sampling.js`. Each 32 × 32 slice distributes the starting distances of the rays. Sixteen slices stagger samples across frames. The sequence changes phase after each cycle. The generator borrows the spatial and temporal separation idea from [Wolfe et al.](https://arxiv.org/abs/2112.09629) and uses a simpler progressive placement algorithm. Each frame marches one cloud pixel in four, in a rotating pattern, and the history fills in the rest. Run `node flight-sim/tests/cloud-sampling.mjs` from the repository root to check repeatability, the distribution in each slice and separation across tile boundaries.

In `sky-shaders.js` the weather texture stores variation in coverage, height, banks and smaller crowns in RGBA order. The sky, shadows and reflections share the broad density field. `cloud-light.js` keeps two pictures of it: the cloud between the sun and the ground, read by the ground, aircraft, haze and light shafts, and the more distant part of the sunlight inside the clouds. They are redrawn in strips when the aircraft, sun or weather moves on. Only the view march adds fine erosion. The extra octave fades with pixel footprint and the first six occupied samples can use shorter intervals at translucent edges. The maximum occupied step counts remain 32, 56 and 96. These limits do not bound shader time by themselves.

The low and middle banks vary inside the reported altitude ranges. Where they overlap, extinction adds and the lighting height follows the optical contribution of each layer. The light model approximates successive scattering orders, then uses an overhead density probe on Medium and High to shade crevices. The cloud pass outputs opacity-weighted distance in kilometres to a second half-float channel. The history filter uses that distance, camera translation and wind to track nearby clouds. High also restores contrast after accumulation without sharpening the stored history.

Regional weather packs each 4 km map cell’s vertical run of potentially occupied 250 m voxels into the spare channels of the middle weather texture. The bounds include all four interpolation corners. The march skips only to the next cell boundary or possible cloud interval and protects the independent storm and middle layers. During map transitions the optimization stays off. Run `node flight-sim/tests/cloud-columns.mjs` to check the bounds.

To check for diagonal streaks, use the A380 wing view over London at 5,200 m, heading 150° at 17:15 UTC on day 265. Try stratocumulus and overcast on High. Compare the first four frames after a camera cut with frame 16, then check for trails during a turn. Keep resolution and adaptive scaling fixed between runs. See also [Yang et al. on temporal reconstruction](https://diglib.eg.org/handle/10.1111/cgf14018) and [Schneider on cloud lighting and acceleration](https://www.guerrilla-games.com/read/nubis-cubed).

## Hosting

Altitude is a set of static files with no build step and no server code. Serve the committed files over HTTPS from any file host, at the root of a site or in a subfolder. `index.html` opens the simulator. Players' browsers fetch weather, maps, terrain and imagery directly from the public services listed in `geo/README.md` and above, so the host carries only the game files.

- Publish from a clean clone. `flight-sim/models/src/` holds raw downloads, is not committed and is not needed.
- Keep it free and without ads or subscriptions: the 2025 satellite imagery and the free Open-Meteo service are for non-commercial use only.
- Keep the credits line and `flight-sim/models/CREDITS.md`, which the licences require.

## Time warp

While the autopilot flies, **Time** at the bottom of the picture (keys `.` and `,`, also in **Autopilot and route**) runs the flight 2, 4, 8 or 16 times as fast. `warp.js` takes more of the same fixed physics steps per frame, so the path and the fuel used are those of a flight at normal speed. The clock, sun and weather keep up.

Normal speed returns by itself for a warning, a failure, a storm ahead, heavy turbulence, low height, the start of the descent and the approach. Turns at waypoints are flown at normal speed, and time then runs on as before.

## Missions

**Missions** in the main menu offers landing challenges and emergencies for the chosen aircraft. `missions.js` holds both lists and the judging.

- **Landing challenges** give points for the hardest touch, the distance from the centreline and the aiming point, the speed, and staying on the runway. A landing by autopilot is judged but not kept.
- **Emergencies** make something fail and then follow what the pilot does. With **Beginner guide** on, the guide shows the steps of the checklist one by one, each with a button for its switch. With it off, only the aircraft's own warnings appear. The verdict lists every step with the time it took, and the outcome counts for 60 of 100 points.
- The best result for each mission and aircraft stays in this browser. Repairing the fault by hand or changing the weather leaves a flight without a result.
- A mission brings its own weather, time and load. The player's own choices, and a flight kept for **Continue flight**, come back untouched.

To add one, write an entry with a runway, conditions, `when` it strikes, what must `fail`, and `steps` that each say when they are `done`. `tests/missions.mjs` must then fly it to a good end.

## Weather

Select **Stratus**, **Stratocumulus**, **Altocumulus**, **Towering cumulus** or **Cirrus** at setup or during flight. Scattered conditions use fair-weather cumulus, rain and snow use nimbostratus, and thunderstorms use deep cumulonimbus with a spreading top. High cirrus cover is adjustable separately. The main cloud volume and upper ice layer approximate the forms on the [National Weather Service cloud chart](https://www.weather.gov/media/sgf/Education/cloud_chart.pdf).

Thunderstorms produce bright flashes. Cloud-to-ground bolts and discharges within clouds share a position with their light and thunder. Multiple strokes can illuminate the same path. Thunder follows with a distance-based delay of about three seconds per kilometre. See [NWS flash types](https://www.weather.gov/safety/lightning-science-types-flashes) and [NOAA lightning basics](https://www.nssl.noaa.gov/education/svrwx101/lightning/). Live mode estimates the main cloud family from low, middle and high cloud fractions and precipitation. Individual lightning strikes are simulated.

Choose a preset at setup or open **Weather** while flying. Manual presets work offline. Adjust cloud fraction, base above ground, layer depth, visibility, precipitation and storm intensity. Surface wind blends into the selected wind aloft with altitude. **Changing fronts** moves simulated weather across your route. Wetness builds and dries gradually, affecting braking. Cold, cloudy air can cause icing.

**Weather radar** is available in the Weather panel for every aircraft when the avionics are powered. Select a range from 10 to 80 NM, adjust gain, and tilt the beam down to look below cruise altitude. The display looks forward with heading up. Green, yellow, red and magenta indicate increasing precipitation intensity. On the A380, enable **Show on A380 navigation displays** to replace the navigation maps with radar. Turn it off to restore the maps. The low-altitude windshear warning estimates storm outflow ahead during flight and the takeoff roll.

**Regional weather** uses geographic storm cells that drift, grow and decay. Changing fronts generates showers along the route. The manual storm preset starts with a cell ahead of the aircraft. The nearest 12 cells can form visible towers, rain curtains and shadows. Radar can show more distant cells. The main and middle cloud decks have separate controls, with a minimum separation of 150 m when the main deck is present. Vertical wind includes daytime thermals, terrain lift and storm updrafts and downdrafts. The Weather panel shows vertical wind in feet per minute.

**Weather map** covers 384 km around the aircraft and is fixed to the ground, so a front can be seen ahead, flown into or avoided. The clouds, their shadows, the storm cells, the radar and the conditions at the aircraft all read it. In live weather it holds Open-Meteo values on a world grid about 55 km apart, out to 230 km. The first request covers about 54 points; after that only new edge points and points older than 15 minutes are requested. Each point fades to new values over three minutes. Banks, gaps and rain lines smaller than the grid are simulated and drift with the wind at cloud height. The sky shows two cloud types at a time, chosen from those nearest. Visibility, temperature and the middle cloud height are still those at the aircraft. The **Changing fronts** preset uses the same map with fronts about 160 km apart. Other presets keep one uniform sky.

**Live weather** requests a three-by-three grid centred on the simulated aircraft from [Open-Meteo](https://open-meteo.com/en/docs). Samples are 48 km apart. The simulator blends conditions between grid points, interpolates wind, humidity and temperature across pressure levels, and samples the surrounding precipitation field when generating storms. Dew point helps estimate the cloud base. The Weather panel shows the freezing level, report time, age and available sample count. No device geolocation or account is required. The report updates after ten minutes or 25 km, at most once per minute. A failed request keeps the last nearby report for up to 30 minutes or 120 km, then falls back to scattered conditions. The panel identifies the source and report time in UTC. Each update fades in over three minutes of flight, and the first report over 20 seconds. Clouds change height, amount and type where they are, and distant showers grow or fade instead of switching. The Weather panel names the new cloud type straight away, and its other figures follow the fade. Climbing into different winds still takes effect at once.

Live weather also requests the nearest eligible airport's METAR by station code from the [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/) at Iowa State University, straight from the browser. Airport observations adjust surface conditions and reported cloud layers within 32 km. A station is asked again after five minutes at the earliest. Reports older than 90 minutes are discarded. If no report is available, the Open-Meteo grid is used alone.

**Atmospheric optics** in Weather ranges from 0 (disabled) to 1 (full). Look towards the sun through broken clouds for light shafts, thin cloud for diffraction rings, or high cirrus for a halo and sundogs. Look away from a low sun into illuminated rain for a double rainbow. From above a cloud deck, look down opposite the sun for a glory. The effects depend on viewing angle, intervening cloud and sunlight.

Live weather selects **Real time** for the sun position. You can override the clock independently. The storm locations, radar returns, windshear alerts and lightning are simulated even in live mode. Cloud base and depth, turbulence, icing, precipitation phase and runway grip are estimated. This is an entertainment simulation and must not be used for real flight planning.

## Light and weather on the aircraft

- Beacons, strobes, navigation, logo and wing scan lights illuminate the airframe, and the belly beacon lights the ground.
- A380 cabin lights and blinds follow the flight: bright at the gate, dark for night cruise, raised near a city and on approach, dimmed for landing. Each passenger has their own habits.
- Seen from outside, the people in the A380 move (`cabin-people.js`). Most lie back, sleep, read or watch a film. Some look out, more of them near the ground, on the side of a turn or above a city. Now and then someone walks to the toilet and comes back, crew serve from trolleys, and belts keep everyone seated for take-off and landing. The pilots scan, reach, talk and drink, and follow your controls. In cruise the first officer sometimes leaves, and cabin crew come in until they are back.
- The A380's panel joints, bare metal, wear and tyres are drawn by `a380-skin.js`, and small fittings such as pistons and hoses by `a380-parts.js`. The contact shade in `models/a380-shade.webp` comes from `models/build-shade.mjs`; make it again if the A380 model changes.
- The Cessna has the same treatment: paint, livery, rivets, panels, wear and tyres in `c172-skin.js`, fittings outside in `c172-parts.js`, and the cabin's trim, latches and placards in `c172-cabin.js`. After a change to its model, make `models/c172-shade.webp` again with `node build-shade.mjs c172`.
- Two people sit in the Cessna when you look from outside (`c172-people.js`). The pilot's hands follow your yoke and throttle and the pilot looks into turns; the friend looks around, points and takes pictures. From the cockpit camera both seats are empty.
- Soft light in both cockpits is worked out in advance and stored in `models/a380-deck.light` and `models/c172-deck.light` (see `deck-light.js`). After changing the shape or colours of the cockpit, start `launch.py` and run `node flight-sim/tools/bake-deck.cjs http://127.0.0.1:<port> a380` (or `c172`), which takes a minute or two. It needs Playwright.
- Rain, snow and ice collect on both aircraft and their windscreens. A380 wipers run automatically; **J** selects off, slow, fast or automatic. The Cessna has none, and relies on the airflow.
- Drops on the windscreen are simulated one by one (`glass-water.js`). Each sticks until gravity, the aircraft's acceleration or the airflow overcomes its grip, then runs, merges and leaves a trail. They run down when parked, up and outwards in the take-off run, aft along the side windows, and sideways in a slip. Rain strikes the windward panes and misses those in the lee. The flight model supplies the airflow and the accelerations as `s.sense`. `windscreen.js` draws the drops into a map of the panes and bends the view through them.
- The A380 displays are drawn in `deck-displays.js`. The lower display picks its system page by phase of flight. The side terminals turn dark at dusk.
- **O** switches the A380 window heat or the Cessna defroster, which clears ice and mist. The defroster needs a running engine and works upwards from the base of the windscreen. Both have cockpit switches.
- **Mouse in the cockpit:** rest the pointer on a control to see its name and state. Click switches. Scroll or drag dials (hold Shift for bigger steps). Drag levers up and down, hold the trim, and drag the yoke or sidestick to fly. Drag anywhere else, or with the right button, to look around.
- **Guide in the cockpit:** the control for the current step is ringed and labelled, and while parked the view turns to it. **Show me** on the guide card does the same at any time, from any camera.
- `node flight-sim/tests/mouse.cjs <url> chrome a380` works every cockpit control with a real pointer and follows the guide from a cold aircraft to take-off. Use `c172` for the Cessna and `f16` for the fighter.
- The A380 flight deck follows the real layout: standby displays left of the engine display, gear and autobrake to its right, three lower screens, and a three-column overhead. Logo lights, wing scan lights, seat belt signs and panel lighting have working switches there and in Systems. Buttons without a simulated system are plain black caps.
- The Cessna panel pairs its gauges as the 172S does: left and right fuel in gallons, oil temperature and pressure. A magnetic compass hangs at the windscreen. NAV 2 shows its red flag because no second station is simulated.
- Strong storms bring short bursts of hail. Wheels, jet blast and reverse thrust throw spray from wet or snowy runways.
- Facing the sun shows up smudges and scratches in the glass. At night the instruments reflect in it.
- The aircraft's shadow falls on runways, terrain and buildings, and softens with height.
- The wings bend and twist with the load on each side: gusts, turbulence, roll, buffet and touchdown all move them, port and starboard apart.
- The airframe can break, and never in quite the same place. Each wing is worked out as a beam that carries its lift less the weight of its structure, fuel and engines. It parts where the load first passes the strength, so fuel, speed, aileron and earlier damage all move the break, and every aircraft differs a little. An A380 wing fails near 1.5 times the 2.5 g limit and a Cessna's near 1.5 times 3.8 g. Beyond about 1.25 times the design speed the surfaces flutter off.
- A building cuts a wing where its edge crosses it, if the blow has the energy. What is left flies on, lighter, lopsided and with more drag on one side. Nose first, the fuselage folds up from the front and slows as it goes.
- Landing gear takes about 3 m/s without harm on the A380. Harder than that bursts tyres, then folds legs. Landing without wheels is a slide that you can survive. Sideways speed scrubs off through the tyres.
- An engine fire spreads if you leave it: first the hydraulics, then the engine, while the wing weakens. Pull the engine's fire handle in **Systems**, or close the Cessna's fuel valve. Fire and smoke need fuel and a cause; they stop when either runs out.
- Near the ground the wind makes its own turbulence, and buildings and ridges upwind make it worse. Hail dents the skin. Lightning strikes do no damage: real airframes conduct them away.
- **Systems → Repair and clear failures** restores the aircraft. The strengths and energies that tear parts off are estimates that fit published limits, not manufacturer data.
- Rain, snow and hail fall through the air around the camera at their real speed past the aircraft, so they slant in the wind when parked and fade into murk at flying speed.

## The fighter

- **Shape:** the F-16 is drawn from code. `f16-shape.js` holds sections and outlines in inches, as on the maker's drawings; `f16-model.js` holds the paint, joints, markings and flame. No model file is loaded. It shows an F-16C Block 30 of the Alabama Air National Guard and was checked against NASA drawings and photographs, which `models/CREDITS.md` lists. After a change to its shape, run `node --experimental-detect-module build-hull.mjs` in `models/` so that collisions match.
- **Moving parts:** the leading edge drops as the angle of attack rises and sits two degrees up on the ground, the tailplanes turn as a whole, the nozzle opens at idle and with the afterburner, and each leg folds the way the real one does, with its brace and door.
- **Flight controls** (`flight-control.js`): the stick asks for a load and a roll rate, and the computer moves the surfaces. It holds back at the angle of attack where the wing would let go. With **stabilisation assist** on, it also stops at 6.5 g, which a pilot can stand. With assist off you get 9 g, and the pilot greys out, loses sight and passes out if you hold it.
- **Afterburner:** the last fifth of the throttle. It takes the aircraft to about Mach 1.9 at height and burns fuel several times faster. Bystanders hear the boom once you are supersonic.
- **Head-up display** (`f16-hud.js`): speed left, height right, heading, load, Mach and power. The small circle with wings is where the aircraft is really going. Put it on the runway to land there. The bracket beside it shows the approach angle with the gear down. The runway, the next waypoint and the ILS needles are drawn where they are in the world.
- **One engine:** if it stops, the emergency power unit starts by itself and runs the controls for about ten minutes. Glide at 210–280 kt, which takes you about 10 km for each kilometre of height, or half as far with the gear down.
- The flaps follow the gear. **X** works the speedbrake. The cockpit (`cockpit-f16.js`) has two screens, a keypad for the autopilot, and switches that all work. The keypad and the landing autopilot are aids that a real F-16 does not have in this form.
- Performance figures are fitted to published ones. Handling between them is estimated.

## First flight

1. Pick the Airbus A380-800, the Cessna 172S or the F-16. Drag the preview to inspect it. The sliders beside Flight setup open fuel, payload and weather options.
2. Choose a continent and airport, then **Runway** or **Airborne**. Search by city or name within a continent, or enter an exact airport code to jump across continents. The preview follows the weather and local time. Start flight becomes available when the full aircraft model loads. For a first flight leave **London Heathrow**, **Runway 09R** and **Beginner guide** selected and click **Start flight**.
3. Press **B** to release the parking brake and hold **W** to advance power. Steer on the ground with **A** and **D**. The guide prompts you when to pull back with **↓**.
4. Press **C** to switch cameras or **1** to enter the cockpit. Use **G** to raise the gear of the A380 or F-16 and **V** to retract flaps. **S** reduces power. Look around by dragging and use the wheel to zoom.
5. Open **N** for **Autopilot and route**. Search for any airport by name, city or code and choose **Land here**, then switch on **Autopilot** and **Follow route**. The autopilot flies the route, descends, sets flaps and gear, lands and brakes to a stop. **Land** does the same from wherever you are. **Hold heading** and **Hold altitude** keep the values you enter, and **Choose speed for me** leaves speed to the autothrottle. A firm stick input or a throttle key takes control back.
6. To practise an approach, use **Esc → Main menu**, select an airport, choose **Airborne → Approaches** and pick the runway. For a flyover, choose **Airborne → Sightseeing**. Browse by continent or search all 56 routes by name or landscape. The menu shows the planned start altitude and heading. Terrain clearance can raise the starting altitude. Switching back to **Approaches** restores your airport and runway. Try **Assist landing** or fly manually. Use **Space** for wheel brakes when down. For a longer session pick Heathrow and set its runway to **Gate · Cold and dark**, follow the electrical and engine checklist, then follow the blue arrows or use **Assist taxi**.

**I** opens aircraft systems and fault injection. Clear the cause of an engine failure before restarting. **M** shows the moving map. **H** toggles guide prompts. The stabilisation assist is independent. **U** hides the flight data. **Esc** closes a panel or pauses. The Controls panel contains all bindings, mouse steering and controller axis calibration. Browser-recognised devices may need a button press before they appear. Axis preferences are local to that browser origin.

## Phones and tablets

Open the simulator on a phone from an HTTPS address, because browsers give motion sensors only to secure pages. The launcher serves your own computer alone. It works upright, but there is more room with the phone on its side.

- **Tilt** steers by default. Tilt left or right to turn. Tip the top edge towards you to climb and away to descend. The grip you hold when the flight starts or resumes counts as level, and a tap on the circle sets it again. On the ground, tilting steers the nosewheel.
- iPhones ask for motion access when you start a flight. If you refuse, or there is no sensor, an on-screen stick takes its place. **Settings** has the same choice under **Steer by**.
- While the autopilot flies, tilting does nothing. Switch the autopilot off to take over. With the stick, a firm movement takes over.
- **Power** is under your right thumb and **Rudder** in the middle. Hold **Wheel brake** to slow down. Drag the picture to look around and pinch to zoom.
- Where the browser allows it, the flight fills the screen, keeps the phone awake and does not turn with it when you bank. Pause to turn the phone.

The code is in `touch.js`. `node flight-sim/tests/touch.mjs` checks the tilt sums, and `smoke.cjs` flies with emulated touches and sensor readings.

## Scenery and simulation limits

- Fuel burns by default. Turn on **Unlimited fuel** in settings to keep exploring. The aircraft position wraps at the date line. World tiles stream as you fly, subject to internet speed, source availability and coverage. The simulator requests map tiles for the simulated location. No account is needed.
- You can take off from and land at 29,500 airports, in either direction. Heathrow is modelled by hand. Every other airport is built from OpenStreetMap: taxiways, aprons, gates, parked aircraft, signs, fences and a tower where the map has enough detail. Away from Heathrow the flight waits a few seconds for the terrain to load. About half have surveyed runway ends. The rest are moved to the mapped runway when the simulator finds one that fits. Without a match they are placed from the published length and heading, and may not line up with the imagery. Another 18,000 small fields have no published runway and are left out. Where hills block a straight approach the simulator tries a steeper path or the opposite end, and says so if neither is safe. Sloped terrain, obstacles and incomplete mapping can affect the fit. Collision is based on terrain and runway height. Scenery objects do not have full physical collision models.
- Choose a **Gate** or **Parking** start at most airports. The A380 starts pushed back on the taxi line, the Cessna at its parking place, and **Assist taxi** follows the arrows to the runway. If the map has no usable route, the flight starts on the runway. Lighting follows airport size, because the data only says whether a runway is lit. Parked airliners are light copies of the A380 model: full size where the stand has room, otherwise twin-engined versions in the size of an A330, A320 or regional jet. Parked aircraft, vehicles and unmapped towers are invented, do not move and have no collision.
- Rivers and lakes have calmer ripples than the open ocean. Waves on the open sea grow with the wind and have real height near the camera, at Balanced quality and above. They do not move or damage an aircraft. Coastal colour and breaking waves use distance from the mapped shore as an estimate of depth. With reflections enabled, high quality also reflects nearby bridges, buildings and cliffs where they are visible on screen. The water test needs online map tiles for Dover and London.
- Buildings, trees and hedgerows are placed from map data and tree colour in the satellite photo, so individual ones are approximate. 29 landmarks are modelled at their real size and position. World shadows follow the sun out to the hills and are off at low quality.
- Roads carry street lamps and moving cars, vans and lorries on the correct side for the country. After dark, headlights and tail lights also light the road nearby. Traffic follows the simulator clock and stops when paused. It does not react to junctions, signals or other vehicles.
- Mapped road, rail and foot bridges have decks, piers or arches. The map has no deck heights, so these are estimated from bridge length and what lies below. The busiest stacked interchanges can be wrong.
- If frames run long, the simulator lowers the detail of whatever takes longest, then its drawing resolution in steps, and tries to go back later. If fewer pixels do not shorten the frames, as on a 50 Hz display, it goes back to the earlier resolution.
- The flight in progress is kept in the browser every 15 seconds and when you pause or leave. **Continue flight** in the main menu resumes it. Weather is not stored with it, so conditions can differ. Damaged aircraft are not kept. Settings are kept too.
- With stabilisation assist off, the A380 and the Cessna fly by hand with adverse yaw, propeller effects, a slow pitch cycle and stalls that can drop a wing. All engine, wind and warning sounds are synthesised. The A380 callouts use your browser's speech voice and stay silent if it has none.
- Cockpits, aircraft systems, autopilot, weather, landmark models and airport structures are interactive approximations for entertainment. They do not replicate all manufacturer procedures. The approach mode uses runway geometry and a synthetic glide path. Never use this game for navigation or real-world flight instruction.
- The included London and Heathrow height grids come from the [Environment Agency surface](https://environment.data.gov.uk/dataset/9ba4d5ac-d596-445a-9056-dae3ddec0178) and [terrain](https://environment.data.gov.uk/dataset/13787b9a-26a4-4775-8523-806d13af58fc) composites. © Environment Agency copyright and/or database right 2022. All rights reserved. [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Elsewhere, mapped and estimated building heights vary in accuracy.
- See [scenery sources](geo/README.md) for OpenStreetMap, OpenFreeMap, OpenMapTiles and terrain credits. The airport layout is derived from OpenStreetMap via OpenFreeMap and is available under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). The local runway index uses [OurAirports public-domain data](https://ourairports.com/data/). Three.js, Earcut and Barlow licences are included beside those assets.

## Checks

Run every headless check from the repository root using Node 20 or newer. No packages are needed.

```powershell
npm test
```

It runs all of `tests/*.mjs` side by side, including 126 full automatic landings, and checks the module list and the Three.js patch. Add names to run a few, such as `npm test -- weather starts`.

The browser check starts its own server, blocks the internet and takes about two minutes. It covers a failed airport download, frame errors, lost graphics, a genuine crash of the browser's graphics process, failed scenery workers, flying by touch, and settings and flights surviving a reload.

```powershell
npm install
npx playwright install chromium
npm run test:browser
```

GitHub runs both on every push and pull request.

`flight_simulator.html` lists every module so that browsers fetch them together. Each address ends in a mark made from the file's contents, so that a browser never mixes files from before and after an update. After any change to a module or to `ui.css`, run `node flight-sim/tools/preload.mjs`; the checks fail if this was forgotten. Rebuild the airport files from the OurAirports CSV files with `geo/build-airports.py`.

The remaining browser tests need the internet and a graphics card. Use a separate terminal with the server running, Playwright Core on the Node search path, and Chrome or Edge installed. Supply the launcher's actual URL. The tests use an isolated headless profile and put screenshots in the system temporary folder.

```powershell
node flight-sim/tests/browser.cjs http://127.0.0.1:8876/flight_simulator.html chrome
node flight-sim/tests/browser.cjs http://127.0.0.1:8876/flight_simulator.html msedge
node flight-sim/tests/water.cjs http://127.0.0.1:8876/flight_simulator.html msedge
```

