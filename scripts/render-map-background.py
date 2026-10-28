"""Render original mist-and-mountain artwork from seeded noise, without image inputs."""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter


WIDTH, HEIGHT = 2400, 1600
rng = np.random.default_rng(230923)
x = np.linspace(0, 1, WIDTH, dtype=np.float32)[None, :]
y = np.linspace(0, 1, HEIGHT, dtype=np.float32)[:, None]


def noise(columns, rows):
    values = rng.random((rows, columns)).astype(np.float32)
    return np.asarray(Image.fromarray(values).resize((WIDTH, HEIGHT), Image.Resampling.BICUBIC))


def blend(canvas, color, opacity):
    alpha = np.clip(opacity, 0, 1)[..., None]
    return canvas * (1 - alpha) + np.asarray(color, dtype=np.float32) * alpha


# Pale sky, with a broad luminous space reserved for the interactive map.
light = np.exp(-(((x - .50) / .46) ** 2 + ((y - .37) / .60) ** 2))
canvas = np.empty((HEIGHT, WIDTH, 3), dtype=np.float32)
canvas[:] = [221, 238, 250]
canvas = blend(canvas, [248, 252, 255], light * .88)
clouds = .6 * noise(9, 7) + .28 * noise(22, 15) + .12 * noise(58, 36)
canvas = blend(canvas, [252, 254, 255], np.clip(clouds - .40, 0, .45) * .35)

# Unequal mountain ranges frame the valley; every contour is newly constructed.
palette = [[183, 212, 231], [161, 197, 220], [140, 184, 209],
           [124, 174, 202], [106, 157, 187], [92, 143, 171]]
for layer, color in enumerate(palette):
    left = np.exp(-((x - (-.02 + layer * .004)) / (.27 - layer * .018)) ** 2)
    right = np.exp(-((x - (1.08 - layer * .016)) / (.27 - layer * .014)) ** 2)
    edges = np.maximum(left, right)
    ridge_noise = np.zeros((1, WIDTH), dtype=np.float32)
    for points, strength in [(13, .037), (35, .017), (90, .006), (240, .002)]:
        samples = rng.uniform(-1, 1, points)
        ridge_noise += np.interp(x[0], np.linspace(0, 1, points), samples)[None, :] * strength
    ridge = .85 + layer * .034 - (.28 - layer * .015) * edges
    ridge += ridge_noise * (.20 + .80 * edges)
    depth = y - ridge
    silhouette = np.clip(depth * HEIGHT, 0, 1)
    # Soft facet lighting creates volume, followed by atmospheric fading at the foot.
    slope = np.gradient(ridge[0]) * WIDTH
    facets = np.clip(slope, -1.5, 1.5)[None, :] * (2.5 + layer)
    surface = np.broadcast_to(np.array(color), canvas.shape).astype(np.float32).copy()
    surface += facets[..., None]
    surface += (noise(100, 10) - .5)[..., None] * 5
    surface += np.clip(depth, 0, .2)[..., None] * 115
    haze = np.exp(-np.maximum(depth, 0) / (.068 + layer * .006))
    opacity = silhouette * haze * (.40 + edges * .35)
    canvas = blend(canvas, surface, opacity)

# Broad horizontal mist softens the valley and leaves controls readable.
wisps = .6 * noise(6, 30) + .28 * noise(18, 65) + .12 * noise(50, 120)
mist = np.exp(-((y - .91) / .10) ** 2) * np.clip(wisps - .16, 0, .7)
canvas = blend(canvas, [241, 249, 253], mist * .65)
center = np.exp(-(((x - .51) / .30) ** 4 + ((y - .53) / .37) ** 4))
canvas = blend(canvas, [241, 248, 253], center * .42)
canvas = blend(canvas, [233, 245, 252], np.clip((y - .96) / .04, 0, 1) * .48)

# Subtle dither avoids visible bands in the pale gradients.
canvas += rng.normal(0, .22, (HEIGHT, WIDTH, 1)).astype(np.float32)
artwork = Image.fromarray(np.uint8(np.clip(canvas, 0, 255)))
artwork = artwork.filter(ImageFilter.GaussianBlur(.35))
destination = Path(__file__).resolve().parents[1] / 'public' / 'scene'
artwork.save(destination / 'cloud-mountain-original.png', optimize=True)
artwork.save(destination / 'cloud-mountain-original.webp', quality=93, method=6)
print(f'Created original {WIDTH}x{HEIGHT} PNG and WebP in {destination}')
