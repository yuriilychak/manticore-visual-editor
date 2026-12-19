# Composit font format

With **Composit** enabled, export writes one `.composit.json` file and one or more PNG atlas pages. Every size level refers to the same atlas pages.

Each glyph has its usual advance, trim, adjustment, and kerning values, plus an ordered `layers` array. A layer's `page`, `x`, `y`, `width`, and `height` select its sprite. Its `xOffset` and `yOffset` are relative to the glyph's trimmed origin. Draw the layers in array order. Apply `color` as a tint, including its alpha, when present. An `image` layer without `color` keeps the PNG's RGB values.

`normal` uses source-over blending. `additive` adds premultiplied color and alpha, allowing the white masks of a gradient to be tinted by separate stops. `overlay` applies the tinted fill to an image glyph. A shadow without blur can refer to the same sprite as the fill or stroke with a different tint and offset.

Outline sprites include the glyph's interior. Draw the outline before the character fill or image. This keeps antialiased edges covered and lets an unblurred outline shadow reuse the same sprite.

The atlas coordinates refer to the sprite itself without padding. The `sprite` index identifies shared sprites within the exported font; two layers with the same index use the same atlas rectangle.
