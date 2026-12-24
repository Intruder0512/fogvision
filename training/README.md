# Sign networks

How `public/models/signs_find.onnx` and `signs_read.onnx` were made. You only need this to add a
sign or to train again.

No photos of real signs were used for training. The scripts draw the signs from the Indian standard,
vary them (border, symbol size, wear, boards behind them), place them on road scenes, then add fog,
blur, noise, darkness and the site's own fog filter.

1. `pip install tensorflow-cpu tf2onnx onnxruntime opencv-python-headless cairosvg pillow`
2. Get the sign drawings: `npm pack @rapideditor/mapillary_sprite_source`, unpack it, rename its
   `package` folder to `sprites`.
3. Put road photos and videos you may use in `backgrounds/`. The originals were the Udacity CarND
   lane-line and vehicle-detection videos (MIT) and the OpenCV sample pictures (Apache-2.0).
4. Put bold `.ttf` fonts in `fonts/` for the speed limits.
5. ```sh
   python gen.py 1 90 64
   python train.py c 2600 1
   python train.py d 1700 1
   python export.py cd
   ```

About two hours on a two-core machine without a graphics card.

To add a sign, add it to the list in `templates.py` and to `src/engine/signs.json` in the same place,
and add its picture to `src/assets/signs.webp` (12 to a row, 96 px each). The order must match.
