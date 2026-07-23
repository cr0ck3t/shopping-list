# icons/

The manifest references `icon-192.png` and `icon-512.png`; browsers won't offer
"Add to Home Screen" until they exist. Any square PNG works to start — export two
sizes from one 512×512 source image, e.g.:

```bash
# from a 512x512 icon-512.png, with ImageMagick installed:
magick icon-512.png -resize 192x192 icon-192.png
```
