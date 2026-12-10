"""Fotos de averías: guardar sin EXIF y armar la versión pública tapada.

- La original se guarda ya girada según EXIF y sin metadatos (sin GPS del
  teléfono, sin modelo), achicada a 1600 px.
- La pública tapa caras y patentes que detecta OpenCV (cascadas de Haar) más
  las zonas que marca a mano la moderación. La detección automática no es
  perfecta: por eso la moderación revisa cada foto antes de publicarla.
"""
import io
import os
import uuid

from PIL import Image, ImageFilter, ImageOps

from app.config import settings

MAX_SIDE = 1600
JPEG_QUALITY = 85


def media_path(rel: str) -> str:
    return os.path.join(settings.MEDIA_DIR, rel)


def remove_media(*rels: str | None) -> None:
    """Borra archivos de fotos; si alguno ya no está, sigue con los demás."""
    for rel in rels:
        if not rel:
            continue
        try:
            os.remove(media_path(rel))
        except FileNotFoundError:
            pass


def _detect_boxes(img: Image.Image) -> list[tuple[int, int, int, int]]:
    """Caras y patentes en píxeles (x, y, w, h). Sin OpenCV, lista vacía."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        return []
    gray = cv2.cvtColor(np.array(img.convert("RGB")), cv2.COLOR_RGB2GRAY)
    boxes: list[tuple[int, int, int, int]] = []
    for name, min_size in (("haarcascade_frontalface_default.xml", 24),
                           ("haarcascade_profileface.xml", 24),
                           ("haarcascade_russian_plate_number.xml", 20)):
        cascade = cv2.CascadeClassifier(os.path.join(cv2.data.haarcascades, name))
        if cascade.empty():
            continue
        found = cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(min_size, min_size))
        boxes.extend(tuple(int(v) for v in b) for b in found)
    return boxes


def _blur(img: Image.Image, boxes_px: list[tuple[int, int, int, int]]) -> Image.Image:
    out = img.copy()
    for x, y, w, h in boxes_px:
        # un poco más grande que lo detectado
        pad_w, pad_h = int(w * 0.15), int(h * 0.15)
        box = (max(0, x - pad_w), max(0, y - pad_h), min(img.width, x + w + pad_w), min(img.height, y + h + pad_h))
        if box[2] <= box[0] or box[3] <= box[1]:
            continue
        region = out.crop(box)
        radius = max(8, (box[2] - box[0]) // 6)
        out.paste(region.filter(ImageFilter.GaussianBlur(radius)), box)
    return out


def _fraction_boxes_to_px(boxes: list | None, width: int, height: int) -> list[tuple[int, int, int, int]]:
    result = []
    for b in boxes or []:
        try:
            x, y, w, h = (float(v) for v in b)
        except (TypeError, ValueError):
            continue
        result.append((int(x * width), int(y * height), int(w * width), int(h * height)))
    return result


def _save_jpeg(img: Image.Image, rel: str) -> None:
    path = media_path(rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.convert("RGB").save(path, "JPEG", quality=JPEG_QUALITY, optimize=False)


def store_hazard_photo(data: bytes) -> tuple[str, str]:
    """Guardar la foto recibida. Devuelve (original, pública), relativas a MEDIA_DIR.

    Lanza ValueError si no es una imagen.
    """
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception as e:
        raise ValueError("no es una imagen") from e
    img = ImageOps.exif_transpose(img)  # girada como se sacó
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    clean = Image.new("RGB", img.size)  # copia sin metadatos
    clean.paste(img.convert("RGB"))

    name = uuid.uuid4().hex
    original = f"hazards/{name}.jpg"
    public = f"hazards/{name}-p.jpg"
    _save_jpeg(clean, original)
    _save_jpeg(_blur(clean, _detect_boxes(clean)), public)
    return original, public


def rebuild_public_photo(original: str, public: str, manual_boxes: list | None) -> None:
    """Rehacer la pública: detección automática + zonas marcadas a mano."""
    img = Image.open(media_path(original))
    img.load()
    boxes = _detect_boxes(img) + _fraction_boxes_to_px(manual_boxes, img.width, img.height)
    _save_jpeg(_blur(img, boxes), public)


def delete_photos(*rels: str) -> None:
    for rel in rels:
        try:
            os.remove(media_path(rel))
        except FileNotFoundError:
            pass
