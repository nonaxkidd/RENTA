"""Stitch overlapping phone photos. A partial view is kept on a 2:1 canvas; the gap stays dark."""

import json
import sys
from pathlib import Path


def place_on_sphere(pano):
    """Pad a partial stitch to 2:1 without stretching it. The empty area stays dark."""
    import cv2

    height, width = pano.shape[:2]
    if width < 320 or height < 160:
        return None
    canvas_h = max(height, (width + 1) // 2)
    canvas_w = max(width, canvas_h * 2)
    canvas_h = (canvas_w + 1) // 2
    canvas_w = canvas_h * 2
    if canvas_w < width:
        canvas_h = (width + 1) // 2
        canvas_w = canvas_h * 2
    top = max(0, (canvas_h - height) // 2)
    bottom = max(0, canvas_h - height - top)
    left = max(0, (canvas_w - width) // 2)
    right = max(0, canvas_w - width - left)
    placed = cv2.copyMakeBorder(pano, top, bottom, left, right, cv2.BORDER_CONSTANT, value=(36, 40, 44))
    return placed, left + right + top + bottom > 0


def main() -> int:
    if len(sys.argv) < 5:
        print("Need an output path, a thumbnail path, and at least two photos.", file=sys.stderr)
        return 1
    out = Path(sys.argv[1])
    thumb = Path(sys.argv[2])
    paths = [Path(item) for item in sys.argv[3:]]
    try:
        import cv2
    except ImportError:
        print("OpenCV is not installed. Run: python -m pip install opencv-python-headless", file=sys.stderr)
        return 4

    images = []
    for path in paths:
        image = cv2.imread(str(path))
        if image is None:
            print("A capture could not be read.", file=sys.stderr)
            return 1
        images.append(image)

    if hasattr(cv2, "Stitcher_create"):
        stitcher = cv2.Stitcher_create(cv2.Stitcher_PANORAMA)
    else:
        stitcher = cv2.createStitcher(False)
    status, pano = stitcher.stitch(images)
    if status != cv2.Stitcher_OK or pano is None:
        print("The photos do not overlap enough to stitch.", file=sys.stderr)
        return 2

    placed = place_on_sphere(pano)
    if placed is None:
        print("The photos overlapped too little to make a usable view.", file=sys.stderr)
        return 3
    sphere, partial = placed
    height, width = sphere.shape[:2]

    wrote = cv2.imwrite(str(out), sphere, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
    thumb_width = 480
    thumb_height = max(1, round(thumb_width * height / width))
    small = cv2.resize(sphere, (thumb_width, thumb_height), interpolation=cv2.INTER_AREA)
    wrote = wrote and cv2.imwrite(str(thumb), small, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
    if not wrote:
        print("The panorama could not be saved.", file=sys.stderr)
        return 1
    print(json.dumps({"width": int(width), "height": int(height), "partial": partial}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
