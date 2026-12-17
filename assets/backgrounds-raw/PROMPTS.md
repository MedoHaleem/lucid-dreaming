# Stage backdrop prompts (gflow)

Generated on 2026-12-17 with the local `gflow` CLI:

```bash
gflow image t2i --model nano2 --aspect 16:9 \
  --out-file assets/backgrounds-raw/bg_<mood>_v2.png "<prompt>"
```

The CLI wrote 1376×768 JPEGs (`bg_<mood>_v2.jpg`). Those raw files are kept here for provenance. The shipping assets in `src/assets/backgrounds/` are centre-cropped to 16:9, resized to 1280×720 and saved as WebP.

## Shared base prompt

> Oil painting background plate for a dark dreamlike card-game stage, inspired by Vincent van Gogh's The Starry Night but an original composition. Wide 16:9 cinematic canvas, edge to edge, no text, no letters, no logos, no UI, no cards, no people. A large calm low-contrast pool of deep Prussian blue, ultramarine and indigo occupies the entire central horizontal band and the central 60 percent of the canvas, smooth and quiet like still water so foreground UI cards stay legible. Every expressive turbulent swirl of thick impasto brushwork, rolling cloud eddy, glowing cadmium-yellow and warm ochre star halo, and dark umber-violet cypress silhouette is concentrated around the outer perimeter: upper corners, far left and right edges and the lower border. Stars are layered soft, slightly irregular concentric circles and dashed radial brushstrokes, never sharp polygons. Rich nocturnal blues and violet shadows, warm candlelight glow directed softly from the upper left, no flat black anywhere. Painterly museum-quality oil on canvas, rich colour, soft edges, luminous atmosphere, uncluttered center.

## Mood suffixes

- **bg_neutral_v2** — “Mood: hushed midnight blue, balanced, mysterious, moonlit.”
- **bg_bright_v2** — “Mood: hopeful and luminous, with warmer turquoise and golden ochre cloud swirls around the edges, while the central clearing stays a calm muted slate-blue. Brighter stars in clusters at the corners and a warm halo rising from the lower right.”
- **bg_dark_v2** — “Mood: profoundly nocturnal and stormy, with deeper indigo and violet shadows, heavier cypress silhouettes at the right edge and lower edge, and only a few embers of gold starlight in the outer swirls. The central clearing stays a very dark smooth indigo-violet.”
