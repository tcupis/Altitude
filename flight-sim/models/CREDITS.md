# Aircraft model credits

The exterior aircraft models are third-party works under the
[Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/)
licence. They are shown in the simulator's credits line, which links here.

| File | Work | Author | Source | Licence |
|---|---|---|---|---|
| `a380.glb` | "Airbus A380" | Brout ([davidbroutian](https://sketchfab.com/davidbroutian)) | https://sketchfab.com/3d-models/airbus-a380-98d21f9c8104445f814cef47ef992889 | CC BY 4.0 |
| `a380-parked.glb` | Adapted from "Airbus A380" above | Brout ([davidbroutian](https://sketchfab.com/davidbroutian)) | https://sketchfab.com/3d-models/airbus-a380-98d21f9c8104445f814cef47ef992889 | CC BY 4.0 |
| `c172.glb` | "Cessna172" | KOG_THORNS ([ioai25312](https://sketchfab.com/ioai25312)) | https://sketchfab.com/3d-models/cessna172-d1b15841c29c43d0862667300bad55a4 | CC BY 4.0 |

Required notices from the downloads:

- This work is based on "Airbus A380"
  (https://sketchfab.com/3d-models/airbus-a380-98d21f9c8104445f814cef47ef992889)
  by Brout (https://sketchfab.com/davidbroutian) licensed under CC-BY-4.0.
- This work is based on "Cessna172"
  (https://sketchfab.com/3d-models/cessna172-d1b15841c29c43d0862667300bad55a4)
  by KOG_THORNS (https://sketchfab.com/ioai25312) licensed under CC-BY-4.0.

The F-16 uses no outside model or picture. Its shape, paint and cockpit are drawn
by this project's own code, from the measurements listed below. It is not
affiliated with or endorsed by the manufacturer or the US Air Force.

## Changes made

- **Both:** recompressed with glTF-Transform 4 (meshopt geometry, WebP
  textures). In the simulator they are placed in its aircraft frame and given
  sky reflections, a clearcoat on the paint, light markers, and animated
  control surfaces and gear.
- **a380.glb:** converted from the specular-glossiness material to
  metallic-roughness. Textures are kept at 4096 px. When it loads, the
  simulator cuts the merged airframe and gear meshes along hinge planes, to
  make separate flaps, ailerons, spoilers, elevators, rudder and gear legs
  (see `RIGS` in `flight-sim/models.js`).
- **a380-shade.webp:** made from the shape of `a380.glb` by `build-shade.mjs`:
  how much of the sky each point of the aircraft sees. The simulator also adds
  panel joints, metal, wear and small fittings to the model when it draws it.
- **a380-parked.glb:** light copies of `a380.glb` for aircraft parked at
  airports, about 9,000 triangles near and 1,400 far instead of 67,580. Small
  parts are removed, the texture is 1024 px, and the livery is recoloured for
  each aircraft. The `twin` meshes also lose the outer engines and the upper
  deck windows, and are scaled to stand in for smaller airliners.
- **c172.glb:** textures were reduced to 2048 px, and those that are not paint
  or panel lettering to 1024 px. Seats, belts, pedals, knobs and switches have
  fewer triangles, and stored tangents are dropped. In the simulator the model
  is scaled by 0.875 to the real 11.0 m span. When it draws the model, the
  simulator adds a livery with the invented registration G-ALTD, rivets, panels,
  wear, small fittings and two people, and replaces the painted gauges.
- **c172-shade.webp**, **c172-deck.light:** made from the shape of `c172.glb`,
  by `build-shade.mjs c172` and `tools/bake-deck.cjs`: the light that reaches
  each point outside and in the cabin.

## What the F-16 was measured against

It shows an F-16C Block 30 of the Alabama Air National Guard, serial 87-0336.
None of these drawings or photographs is part of the simulator:

- **Drawings, sections and dimensions:** NASA TP-3355 (1993), NASA CR-3053 (1979),
  NASA CR-159640 (1980) for the air intake, NASA TM-100080 (1988), and the frame and
  spar layouts in Lockheed Martin's "Structural Certification of the F-16 Block 52+
  Aircraft" (2005) and J. W. Lincoln's "Aging Aircraft: USAF Experience and
  Actions" (1997).
- **Photographs, by NASA:** C-2007-1874 to C-2007-1877, ECN-22193, EC91-630-8,
  EC95-42960-4, ED09-0070-29, ED09-0290-08, ED09-0290-32 and KSC-07PD-0215 to 0218.
  The camera of each was worked out from known points, and the model drawn from the
  same place to compare outlines, joints, doors and markings.

Places on the drawings that none of these settles, such as most of the wheel bays,
are estimates.

## Rebuilding

The source downloads go in `flight-sim/models/src/`, which is not committed.
Rebuild with:

```sh
npx @gltf-transform/cli@4 metalrough src/a380/scene.gltf a380-mr.glb
npx @gltf-transform/cli@4 optimize a380-mr.glb a380.glb --compress meshopt --texture-compress webp --texture-size 4096 --flatten false --join false --instance false --simplify false --palette false
npx @gltf-transform/cli@4 optimize src/c172/scene.gltf c172-full.glb --compress meshopt --texture-compress webp --texture-size 2048 --flatten false --join false --instance false --simplify false --palette false
```

`a380-parked.glb` is made from `a380.glb`. Copy `build-parked.mjs` to a folder
where its packages are installed, then run it:

```sh
npm i @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 meshoptimizer sharp
node build-parked.mjs a380.glb a380-parked.glb
```

With the same packages, `shrink-cessna.mjs` halves the Cessna:

```sh
node shrink-cessna.mjs c172-full.glb c172.glb
```

`node flight-sim/models/inspect.mjs <file>` prints a file's node tree, bounds
and materials.

## Cockpit display typeface

`vendor/b612-mono.woff2` is B612 Mono (regular), the typeface family that Airbus commissioned for cockpit displays, by PolarSys / Intactile Design. Licensed under the SIL Open Font License 1.1 (`vendor/b612.LICENSE`). Packaged by Fontsource.

The A380 flight deck's shapes, panel layout and display formats were checked against the FlyByWire A380X documentation (https://docs.flybywiresim.com/pilots-corner/a380x/a380x-briefing/flight-deck/) and the Wikimedia Commons photograph "Airbus A380 cockpit.jpg". No artwork from either is included.
