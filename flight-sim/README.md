# Altitude

A desktop WebGL 2 flight simulator. Launch it from the GTJ directory with Python 3.10 or newer.

```powershell
python flight-sim/launch.py
```

The launcher serves only the simulator on the loopback interface, opens your browser and prints its URL. Keep the console open while flying. Press Ctrl+C to stop it. If you already serve GTJ over HTTP, open `flight_simulator.html` on that server instead. Browser module and worker restrictions prevent direct file access.

## First flight

1. Pick the Airbus A380-800 or Cessna 172S with the arrows. Drag the preview to inspect it. The sliders beside Flight setup open fuel, payload and weather options.
2. Leave **Runway 09R** and **Beginner guide** selected. Click **Start flight**.
3. Press **B** to release the parking brake and hold **W** to advance power. Steer on the ground with **A** and **D**. The guide prompts you when to pull back with **↓**.
4. Press **C** to switch cameras or **1** to enter the cockpit. Use **G** to raise the A380 gear and **V** to retract flaps. **S** reduces power. Look around by dragging and use the wheel to zoom.
5. Open **N** for the flight computer. Engage AP in flight, set speed and altitude, and add cities, custom coordinates or supported airport codes. Use NAV for route tracking or HDG for a selected heading. An altitude or speed constraint of zero leaves that target unchanged. Select a destination before flying beyond your last waypoint. The default return destination is Heathrow.
6. To practise an approach, use **Esc → Main menu**, then select **Final approach · 27L**. Try **Assist landing** or fly manually. Use **Space** for wheel brakes when down. For a longer session choose a gate start, follow the electrical and engine checklist, then follow the blue arrows or use **Assist taxi**.

**I** opens aircraft systems and fault injection. Clear the cause of an engine failure before restarting. **M** shows the moving map. **H** toggles guide prompts. The stabilisation assist is independent. **U** hides the HUD. **Esc** closes a panel or pauses. The Controls panel contains all bindings, mouse steering and controller axis calibration. Browser-recognised devices may need a button press before they appear. Axis preferences are local to that browser origin.

## Scenery and simulation limits

- Fuel burns by default. Turn on **Unlimited fuel** in settings to keep exploring. The aircraft position wraps at the date line. World tiles stream as you fly, subject to internet speed, source availability and coverage. The simulator requests map tiles for the simulated location. No account is needed.
- Heathrow is the only selectable departure airport. Other airports use basic runway strips where end coordinates are known. Sloped terrain, obstacles and incomplete mapping can affect the fit. Collision is based on terrain and runway height. Scenery objects do not have full physical collision models.
- Cockpits, aircraft systems, autopilot, weather, landmark models and airport structures are interactive approximations for entertainment. They do not replicate all manufacturer procedures. The approach mode uses runway geometry and a synthetic glide path. Never use this game for navigation or real-world flight instruction.
- The included London and Heathrow height grids come from the [Environment Agency surface](https://environment.data.gov.uk/dataset/9ba4d5ac-d596-445a-9056-dae3ddec0178) and [terrain](https://environment.data.gov.uk/dataset/13787b9a-26a4-4775-8523-806d13af58fc) composites. © Environment Agency copyright and/or database right 2022. All rights reserved. [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Elsewhere, mapped and estimated building heights vary in accuracy.
- See [scenery sources](geo/README.md) for OpenStreetMap, OpenFreeMap, OpenMapTiles and terrain credits. The airport layout is derived from OpenStreetMap via OpenFreeMap and is available under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). The local runway index uses [OurAirports public-domain data](https://ourairports.com/data/). Three.js, Earcut and Manrope licences are included beside those assets.

## Checks

Run the aircraft tests from the GTJ directory using Node 20 or newer.

```powershell
node --experimental-default-type=module flight-sim/tests/physics.mjs
```

For browser tests, use a separate terminal with the server running, Playwright Core on the Node search path, and Chrome or Edge installed. Supply the launcher's actual URL. The tests use an isolated headless profile and put screenshots in the system temporary folder.

```powershell
node flight-sim/tests/browser.cjs http://127.0.0.1:8876/flight_simulator.html chrome
node flight-sim/tests/browser.cjs http://127.0.0.1:8876/flight_simulator.html msedge
```

