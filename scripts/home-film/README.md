# Home film

The loop behind the Home greeting.

- `home-{light,dark}.*` (`scene.html`) is Agram's film. Silk flows in the mark's cyan, blue and violet colours. The Agram A glows on the
  right with a light sweep once per loop. Two orbit rings like the mark's slowly turn, and comets lap them: one lap per
  loop on the inner ring, two laps the other way on the outer ring. Light motes drift on small orbits.
- `plain-{light,dark}.*` (`plain.html`, `render-plain.cjs`) is the same satin without the mark. It's shown to teams
  with their own logo or colours, tinted to their accent colour.

Both are fragment shaders. Time is an angle: the noise walks a circle in its third and
fourth dimensions and every other motion uses `cos`/`sin` of the same angle. So frame *N* equals frame 0 and
the loop has no seam. 24 seconds at 24 fps = 576 frames, 1440×450.

Re-render (from a folder where `require('playwright')` works):

```
node render.cjs out/light 0 576     # 0 = light, 1 = dark (reads client/public/logo.png)
node render.cjs out/dark 1 576
for m in light dark; do
  ffmpeg -framerate 24 -i out/$m/f%04d.png -c:v libvpx-vp9 -b:v 0 -crf 30 -row-mt 1 -cpu-used 1 -pix_fmt yuv420p -an home-$m.webm
  ffmpeg -framerate 24 -i out/$m/f%04d.png -c:v libx264 -preset slow -crf 22 -tune grain -pix_fmt yuv420p -movflags +faststart -an home-$m.mp4
done
```

`home-*.webp` is frame 0, shown when motion is reduced, data saver is on, or before the video starts.
A team with its own colours sees the same film tinted with their accent colour (CSS `mix-blend-mode: color`).
