# pixelfx, vendored

From https://github.com/patch-gg/pixelfx at commit 5294518ce7c72e48b6100a744596e0acf57f2826 (2026-11-12), MIT
(LICENSE, NOTICE.md). `src/core` and 240 of its 244 effects in `src/fx` are here (the world uses all of them); the gallery, its font and
the tools are not. `registry.js` (generated) loads each effect by id on first use.

Changed here (marked "ramen-agents:" in the code):
- `src/fx/weather/clouds.js`: `moon: false` leaves the moon and its light out (a day sky); `layers` keeps only the
  far layers. `count` (0..1) thins each layer; `round: true` gives each cloud a rounded belly from its puffs' lower arcs
  instead of the flat base; `drop` (px) lowers every cloud, so a sky band that shows only the frame's foot holds whole clouds.
- `src/fx/weather/fireflies.js`: `meadow: false` leaves the night haze and the grass out.
- `src/fx/weather/falling-leaves.js`, `snow.js`, `cherry-blossoms.js`: `density` (0..1) thins the particles; `small` draws them 1 to 2 px (snow: the drifting flakes, not the crystals).
  `snow.js` also takes `crystals` (0..1): with `small`, the near crystals fall among the flakes at that share.
- The options above are declared with their defaults in each effect's `meta.options`, with `speed` (the
  playback rate the world plays it at) on snow, cherry-blossoms and falling-leaves and `density` on rain, so the scenes
  file may set them and the check knows what each effect offers.

Removed here (2026-11-17):
- `src/fx/index.js` and `src/fx/categories.js` (the upstream gallery's every-effect index and its categories): nothing
  imports them; `registry.js` loads each effect by id.
- `src/fx/arcane/rune-circle.js`, `src/fx/scifi/force-field.js`, `src/fx/scifi/hologram.js`, `src/fx/scifi/jetpack.js`, and
  their lines in `registry.js` and `registry.d.ts`: left out of the world.

To update: copy the same files from a newer commit, re-apply the changes, and change the commit above.
