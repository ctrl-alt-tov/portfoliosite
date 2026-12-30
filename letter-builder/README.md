# Block letter builder

Plain HTML, CSS and JavaScript. There is no build step and nothing to install on the server, so PHP or Java is not needed. Drawings stay in the visitor's own browser.

## Put it on your site

1. Upload this whole folder, for example to `/letter-builder/`.
2. Link to `/letter-builder/`, or show it inside another page:

       <iframe src="/letter-builder/" title="Block letter builder" style="width:100%;height:900px;border:0"></iframe>

You can also double-click `index.html` to use it offline.

## What to change

- Colours: the variables at the top of `css/style.css` (taken from tovfrencken.com). Each step has its own colour field there.
- Typeface of the interface: loaded from Google Fonts in `index.html`. Remove that line to use the system font.
- Letters a visitor starts with: `js/samples.js`. It has the same format as a saved project, so you can paste a new one in. For an empty start, change `project = starter()` to `project = fresh()` in `js/app.js`.
- Default sizes (3 mm incision, 5 and 20 mm radius, 3 mm gap): the `fresh` line at the top of `js/app.js`.

## Files

- `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png`: the letter O in white on red
- `js/geometry.js`: outline minus incisions, corner radii and how they are made to fit
- `js/export.js`: SVG, PNG, OpenType font, package
- `js/app.js`: the interface
- `vendor/`: Clipper 6.4.2 (Boost licence) and opentype.js 1.3.4 (MIT licence)
