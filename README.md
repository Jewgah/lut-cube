# LUT Cube

See what a color grade really does. Every pixel of a picture becomes a dot in the RGB cube, placed by its red, green and blue. Apply a look and the whole cloud moves to where the LUT sends it, while a before/after preview shows the same change on the picture.

Live: https://jewgah.github.io/lut-cube/

## What you can do

- Slide between the original and the graded colors, or let it play on its own.
- Switch to "The LUT itself": a 17 x 17 x 17 grid of colors, showing how the LUT bends the whole cube, not only the colors your picture uses.
- Drop your own image and your own `.cube` 3D LUT (the format DaVinci Resolve, Premiere and Final Cut read, and the one LUTMatch writes). Nothing is uploaded: files stay in the browser.

## How it works

- `src/lut.js` parses `.cube` text (size, optional `DOMAIN_MIN` / `DOMAIN_MAX`, red-fastest rows) and applies a LUT with trilinear interpolation. The five built-in looks are plain color math sampled into 33-point LUTs, so they go through the same path as a loaded file.
- The picture is sampled down to about 45,000 pixels. Each one is a sprite with two instanced attributes, its original and its graded color. A single uniform slides every dot between the two on the GPU, in TSL, and the dot's color is the same value as its position.
- Colors are exact: pixel values are decoded from sRGB in the shader so the renderer's own encode returns them unchanged.
- The demo picture is drawn in code, so there is no photo to license.

## Stack

three.js r187 `WebGPURenderer` (WebGL2 fallback is automatic), TSL node materials, Canvas 2D, Vite, GitHub Pages.

## Run

```bash
npm install
npm run dev
npm test      # self-check of the .cube parser and the trilinear lookup
```
