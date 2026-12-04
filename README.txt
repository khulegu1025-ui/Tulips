MIDNIGHT BLOOMS

One violet tulip blooms in the dark. Swipe or drag and the meadow opens into
a full circle, with five memories waiting around it. Each photo is cut out of
its background and drawn as a living portrait made of glowing characters,
standing in the meadow. Each one arrives its own way: falling petals, raining
code, a 3D scan, a soft focus pull, and watercolour ink. Turn back to the
tulip once all five are open and the night turns into morning.

THE FINISHED SITE
dist/index.html is the whole experience in one file: code, styles and photos
are all inside it. Double-click it to open it, send it as an attachment, or
upload it alone to any static host. It needs no internet connection.

Phone: swipe left or right. Computer: drag, scroll, or use the arrow keys.
Moving a finger or mouse over a portrait scatters its characters.
Sound is off until you turn it on.

CHANGING IT
You need Node.js 20.19 or newer.

1. Put the photos in the photos folder as 1.webp to 5.webp
   (the photos folder is not saved to git; the repository is public).
2. Cut out the people (needs Python 3):
     pip install onnxruntime numpy pillow
     python scripts/cutout.py
   This writes photos/cut/1.webp to 5.webp. It runs a background-removal
   model on this computer, so the photos are never uploaded; the model
   (about 220 MB) downloads once into ~/.cache/midnight-blooms.
3. npm install
4. npm run dev      opens a live preview that reloads as you edit
5. npm run build    writes the new dist/index.html
6. npm run deploy   builds, then publishes it to the live GitHub Pages site
                    (the gh-pages branch; the photos in it are public)

All the words on screen, and which photo gets which effect, are in
src/config.js. The effects are: petals, code, scan, focus, ink.
"seed" is the point in each cut-out that forms first (0..1 across, 0..1 up).
"colour" sets how much of each photo's own colour shows in the characters:
0 is pure moonlight, 1 is full colour.

WHERE THINGS LIVE
src/config.js    words, photos, effect per photo
src/main.js      the story: opening, wandering, reveals, ending, replay
src/tulip.js     the hero tulip, built and bloomed from code
src/world.js     sky, ground, grass, meadow tulips, fireflies
src/memory.js    the character portraits and their five reveal effects
scripts/cutout.py  removes the photos' backgrounds
src/rig.js       swipe, drag, wheel, keys and phone tilt
src/fx.js        pollen bursts, light streams, falling blossoms
src/sound.js     the optional soft music and chimes
src/styles.css   on-screen text and buttons
