import sys, os
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]; os.makedirs(dst, exist_ok=True)
for f in sorted(os.listdir(src)):
    im = Image.open(os.path.join(src, f)).convert('RGBA'); im = im.crop(im.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox())
    s = int(max(im.size) * 1.03); c = Image.new('RGBA', (s, s), (0, 0, 0, 0)); c.alpha_composite(im, ((s - im.width) // 2, (s - im.height) // 2))
    c = c.resize((192, 192), Image.LANCZOS); n = f.rsplit('.', 1)[0]
    c.save(os.path.join(dst, n + '.webp'), quality=88, method=6)
    print(n, os.path.getsize(os.path.join(dst, n + '.webp')))
