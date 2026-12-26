# RastaDrishti

"Road vision" in Hindi.

A React website that clears fog from a phone's rear camera view, live, and marks the vehicles,
people and animals ahead. Everything runs on the phone. Nothing is uploaded.

Based on [Fog Vision by Narendra Sisodiya](https://github.com/nsisodiya/fog-vision) (MIT License).

> **Safety:** For a passenger or a dashboard-mounted phone. The driver should not hold or watch the
> screen. It only enhances what the camera can already see. The boxes, signs, distances and warnings miss things and
> are sometimes wrong. It does not replace fog lights, low speed or a safe following distance.

## What is new compared with the original

| Feature | How it works |
|---|---|
| Object detection | YOLOX finds vehicles, people and animals. Everything else is ignored on purpose. In fog it searches the cleared picture, whatever mode is on screen |
| Indian road signs | Finds and reads 71 signs from the Indian standard (IRC:67): 14 speed limits, 22 rules and 35 warnings. They stay in a panel at the side of the screen after you pass: 12 seconds, or 60 for a speed limit. Direction boards and signs in other shapes are ignored |
| Vehicle in front | Marks the vehicle in your path and shows its rough distance |
| Too close | Shows the gap in seconds and beeps when it stays under 2 seconds, above 20 km/h. Keeps beeping under 1 second, or when you roll up close in slow traffic |
| Lane drift | Finds the painted lines of your lane and beeps when you cross one, above 30 km/h |
| Vehicle ahead has moved | Tells you when the vehicle in front drives off while you stand still. The picture shows whether you stand still, so it works without location |
| Closing warning | Beeps and shows a red banner when an object straight ahead would be reached in under 2.5 seconds. It uses how fast the object grows, so no distance or camera calibration is needed |
| Fog meter and Auto mode | Estimates how thick the fog is and picks Light fog, Dense fog, Night boost or Off |
| Pictures and video | Saves what is on screen, boxes included. Recordings stop after 10 minutes and have no sound |
| Video files | Test with a recorded drive, not only a photo |
| Colour control | Keeps colours such as brake lights, which the original mostly removes |
| Zoom and focus lock | On phones whose browser allows it |
| Offline and installable | Works without signal after the live view has been opened once |

The original modes, Compare and Tune are all here. **Off** now shows the untouched camera picture.

## How well signs are read

Checked on 1,500 real street frames from Bengaluru that were not used for training. In single frames
it named 106 signs, and about 92 were right (counted by eye). Most mistakes were red shop boards read
as "Stop". The live view does better than single frames, because several looks must agree. Signs that
are small, dark, tilted or partly hidden are often missed.

## Driver assist

**Distance** comes from how wide a vehicle looks, using typical sizes (a car is about 1.7 m wide). It
is counted from the phone. In a daytime highway video from a camera with a known lens, compared with
the road's geometry (203 readings), it was typically within 10% up to 30 m, and 8 in 10 readings were
within 18%. On a phone it is less exact until you set the distance correction in Tune: park 10 metres
behind a car and move the slider until it reads 10. Auto-rickshaws are read as cars or trucks, so
they seem farther away than they are.

**Lane drift** needs clear painted lines. In about two minutes of ordinary highway video it gave no
false alarms, and in a minute of sharp mountain bends it gave one. It worked the same with artificial
fog. It cannot see your indicator, so a planned lane change can also trigger it.

**Speed** comes from the phone's location, so the browser asks for permission. It is used only while
the camera runs with Assist on, and is never stored or sent. Without it, distance and lane drift still
work, but not the gap in seconds.

## Run it

Needs Node.js 20.19 or later.

```sh
npm install
npm run dev      # http://localhost:5173
npm test
npm run build    # finished site in dist/
```

Browsers only allow the camera on `https://` or `localhost`.

## Put it on Hostinger

In hPanel, connect GitHub under **Websites > Manage > Advanced > Git**.

- **Business and Cloud plans** can build it: choose this repository, branch `main`, framework Vite,
  build command `npm run build`, output folder `dist`.
- **Other plans:** publish the `deploy` branch into `public_html`. The workflow in
  `.github/workflows` rebuilds that branch on every push to `main`.

The address in `index.html` (`og:url` and `og:image`) is used for the preview when the link is shared.
Change it when the site moves to its own domain.

Turn on SSL, or the camera will not start. The site must sit at the root of its domain or subdomain.

`public/.htaccess` sends two headers (`Cross-Origin-Opener-Policy` and
`Cross-Origin-Embedder-Policy`) that let the detector use several CPU cores. Without them it still
works, but slower. To check, type `crossOriginIsolated` in the browser console: it should say `true`.
Because of these headers, scripts, images and frames from other sites are blocked unless those sites
allow it. Keep that in mind before adding analytics or an embedded map.

## Code

| Path | Job |
|---|---|
| `src/engine/shaders/` | The filter, from the original project. Only the colour control was added |
| `src/engine/pipeline.ts` | Runs the shaders, and prepares the picture for the detector |
| `src/engine/engine.ts` | Camera, photos, videos, the frame loop, recording |
| `src/engine/fog.ts` | Fog meter and Auto mode |
| `src/engine/detector.ts`, `detector.worker.ts`, `yolox.ts` | Object detection, in the background |
| `src/engine/signreader.ts`, `signs.worker.ts`, `signnet.ts` | Finds and reads road signs, in the background |
| `src/engine/signs.ts`, `signs.json` | Which signs exist, and which are shown at the side |
| `src/engine/assist.ts` | Vehicle in front, distance and driver warnings |
| `src/engine/lanes.ts` | Finds the lane lines, without a neural network |
| `src/orientation.ts` | Turns the page and the picture when the phone lies sideways with its screen locked |
| `src/speed.ts` | Speed from the phone's location |
| `src/engine/tracker.ts` | Follows objects between frames, closing warning |
| `src/components/` | Home page, live view, Tune panel |
| `public/models/` | YOLOX-Nano ("Fast", 3.7 MB) and YOLOX-Tiny ("More accurate", 20 MB), and the two sign networks (2.6 MB) |
| `training/` | How the sign networks were made. Not needed to run or build the site |

If you change a file in `public/models` but keep its name, raise the version in `public/sw.js`, or
returning visitors keep the old file.

## Licenses

MIT, see [LICENSE](LICENSE). The YOLOX models are © Megvii Inc., Apache License 2.0, see
[public/models/LICENSE-YOLOX.txt](public/models/LICENSE-YOLOX.txt); their input size was made variable. The sign drawings, also used to train the sign networks,
are adapted from [Mapillary](https://github.com/mapillary/mapillary_sprite_source), © 2015 mapillary, MIT
License, see [src/assets/LICENSE-MAPILLARY.txt](src/assets/LICENSE-MAPILLARY.txt).
`public/sample-road.jpg` is a
computer-generated scene made for this project.
