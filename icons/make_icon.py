# 아이콘 만들기: 남색 바탕 + 민트 동전 더미 + 위로 크는 막대
from PIL import Image, ImageDraw
import os
def make(size, pad):
    s = size; im = Image.new('RGBA', (s, s), (20, 33, 61, 255)); d = ImageDraw.Draw(im)
    u = (s - 2 * pad) / 100.0
    X = lambda v: pad + v * u
    # 막대 3개 (커지는 배당)
    for i, h in enumerate([28, 46, 70]):
        x = 52 + i * 15
        d.rounded_rectangle([X(x), X(92 - h), X(x + 11), X(92)], radius=max(1, int(2 * u)), fill=(46, 196, 182))
    # 동전 더미
    for k in range(4):
        y = 80 - k * 11
        d.ellipse([X(6), X(y), X(46), X(y + 14)], fill=(244, 196, 48), outline=(20, 33, 61), width=max(1, int(1.6 * u)))
    return im
here = os.path.dirname(os.path.abspath(__file__))
make(192, 18).save(os.path.join(here, 'icon-192.png'))
make(512, 48).save(os.path.join(here, 'icon-512.png'))
make(512, 100).save(os.path.join(here, 'icon-maskable-512.png'))
print('ok')
