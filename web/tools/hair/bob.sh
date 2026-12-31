# Rebuild, then look at the bust from the reference camera and from the sides, and measure the outline.
cd "$(dirname "$0")" && python3 build_hair.py | tail -2 && cd ../.. || exit 1
flock /tmp/amanda-gl.lock node tools/hair/shoot.mjs '{"b_ref":{"ref":1,"w":940,"h":500},"b_front":{"w":390,"h":640},"b_left":{"yaw":25,"w":390,"h":640},"b_right":{"yaw":-35,"w":390,"h":640}}'
cd work/hair; python3 ../../tools/hair/sheet.py z.png b_front.png b_left.png b_right.png; python3 ../../tools/hair/sil.py b_ref.png
