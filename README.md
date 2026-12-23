# Fog Vision

A React website that clears fog from a phone's rear camera view, live, and marks the vehicles,
people and animals ahead. Everything runs on the phone. Nothing is uploaded.

Based on [Fog Vision by Narendra Sisodiya](https://github.com/nsisodiya/fog-vision) (MIT License).

> **Safety:** For a passenger or a dashboard-mounted phone. The driver should not hold or watch the
> screen. It only enhances what the camera can already see. The boxes and warnings miss things and
> are sometimes wrong. It does not replace fog lights, low speed or a safe following distance.

## What is new compared with the original

| Feature | How it works |
|---|---|
| Object detection | YOLOX finds vehicles, people, animals, traffic lights and stop signs. In fog it searches the cleared picture, whatever mode is on screen |
| Closing warning | Beeps and shows a red banner when an object straight ahead would be reached in under 2.5 seconds. It uses how fast the object grows, so no distance or camera calibration is needed |
| Fog meter and Auto mode | Estimates how thick the fog is and picks Light fog, Dense fog, Night boost or Off |
| Pictures and video | Saves what is on screen, boxes included. Recordings stop after 10 minutes and have no sound |
| Video files | Test with a recorded drive, not only a photo |
| Colour control | Keeps colours such as brake lights, which the original mostly removes |
| Zoom and focus lock | On phones whose browser allows it |
| Offline and installable | Works without signal after the live view has been opened once |

The original modes, Compare and Tune are all here. **Off** now shows the untouched camera picture.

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
| `src/engine/tracker.ts` | Follows objects between frames, closing warning |
| `src/components/` | Home page, live view, Tune panel |
| `public/models/` | YOLOX-Nano ("Fast", 3.7 MB) and YOLOX-Tiny ("More accurate", 20 MB) |

If you change a file in `public/models` but keep its name, raise the version in `public/sw.js`, or
returning visitors keep the old file.

## Licenses

MIT, see [LICENSE](LICENSE). The YOLOX models are © Megvii Inc., Apache License 2.0, see
[public/models/LICENSE-YOLOX.txt](public/models/LICENSE-YOLOX.txt). `public/sample-road.jpg` is a
computer-generated scene made for this project.
