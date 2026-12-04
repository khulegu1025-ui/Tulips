"""Cut the people out of the photos, so each memory floats in the meadow with no background.

    python scripts/cutout.py            # photos/1.webp .. 5.webp  ->  photos/cut/1.webp .. 5.webp

It runs BiRefNet, a background-removal model, entirely on this computer: the photos are
never uploaded anywhere. The model (about 220 MB) is downloaded once, from the rembg
project's GitHub releases, into ~/.cache/midnight-blooms.

Needs: pip install onnxruntime numpy pillow
"""

import sys
import urllib.request
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'photos'
OUT = SRC / 'cut'
MODEL_URL = 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx'
MODEL = Path.home() / '.cache' / 'midnight-blooms' / 'birefnet-lite.onnx'
SIZE = 1024          # the model's input size
MAX_SIDE = 760       # the site draws each photo with ~150 rows of glyphs, so this is plenty
PAD = 0.035          # breathing room around the cut-out, as a share of its longer side


def model():
    if not MODEL.exists():
        MODEL.parent.mkdir(parents=True, exist_ok=True)
        print(f'downloading the model once to {MODEL} ...')
        tmp = MODEL.with_suffix('.part')
        urllib.request.urlretrieve(MODEL_URL, tmp)
        tmp.rename(MODEL)
    return ort.InferenceSession(str(MODEL), providers=['CPUExecutionProvider'])


def mask_of(sess, img):
    x = np.asarray(img.convert('RGB').resize((SIZE, SIZE), Image.BICUBIC), np.float32) / 255.0
    x = (x - (0.485, 0.456, 0.406)) / (0.229, 0.224, 0.225)
    x = x.transpose(2, 0, 1)[None].astype(np.float32)
    y = sess.run(None, {sess.get_inputs()[0].name: x})[0][0, 0]
    y = 1.0 / (1.0 + np.exp(-y))
    y = (y - y.min()) / max(y.max() - y.min(), 1e-6)
    m = Image.fromarray((y * 255).astype(np.uint8)).resize(img.size, Image.BILINEAR)
    return np.asarray(m, np.float32) / 255.0


def keep_main(m):
    """Drop stray specks: keep only blobs at least a tenth the size of the biggest one."""
    small = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).resize((256, 256), Image.BILINEAR)) > 96
    h, w = small.shape
    label = np.zeros((h, w), np.int32)
    sizes = [0]
    for sy in range(h):
        for sx in range(w):
            if not small[sy, sx] or label[sy, sx]:
                continue
            n = len(sizes)
            stack = [(sy, sx)]
            label[sy, sx] = n
            count = 0
            while stack:
                y, x = stack.pop()
                count += 1
                for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                    if 0 <= ny < h and 0 <= nx < w and small[ny, nx] and not label[ny, nx]:
                        label[ny, nx] = n
                        stack.append((ny, nx))
            sizes.append(count)
    if len(sizes) == 1:
        return m
    biggest = max(sizes)
    keep = np.array([s >= biggest * 0.1 for s in sizes])
    keep[0] = False
    region = Image.fromarray((keep[label] * 255).astype(np.uint8)).resize(m.shape[::-1], Image.BILINEAR)
    # grow the kept region a little so soft hair edges next to it survive
    region = np.asarray(region.resize((64, 64), Image.BILINEAR).resize(m.shape[::-1], Image.BILINEAR), np.float32)
    return m * np.clip(region / 64.0, 0.0, 1.0)


def main():
    sess = model()
    OUT.mkdir(exist_ok=True)
    files = sorted(p for p in SRC.iterdir() if p.suffix.lower() in ('.webp', '.jpg', '.jpeg', '.png'))
    if not files:
        sys.exit(f'No photos found in {SRC}')
    for p in files:
        img = Image.open(p).convert('RGB')
        m = keep_main(mask_of(sess, img))
        ys, xs = np.nonzero(m > 0.08)
        side = max(img.size)
        pad = int(side * PAD)
        box = (max(0, xs.min() - pad), max(0, ys.min() - pad),
               min(img.width, xs.max() + pad + 1), min(img.height, ys.max() + pad + 1))
        rgba = img.copy()
        rgba.putalpha(Image.fromarray((m * 255).astype(np.uint8)))
        rgba = rgba.crop(box)
        k = min(1.0, MAX_SIDE / max(rgba.size))
        rgba = rgba.resize((round(rgba.width * k), round(rgba.height * k)), Image.LANCZOS)
        dst = OUT / (p.stem + '.webp')
        rgba.save(dst, quality=90, alpha_quality=100, exact=True, method=6)
        print(f'{p.name}: kept {box} -> {dst.relative_to(ROOT)} {rgba.size}')


if __name__ == '__main__':
    main()
