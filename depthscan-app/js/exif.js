// exif.js — pull focal length / pitch / GPS / time when present.
import exifr from "https://cdn.jsdelivr.net/npm/exifr@7.1.3/+esm";

export async function readExif(file, longSidePx) {
  try {
    const d = await exifr.parse(file, { gps: true, tiff: true, exif: true });
    if (!d) return {};
    let fPx = null;
    if (d.FocalLengthIn35mmFormat) {
      // 35mm frame long edge = 36 mm; map along the image long side
      fPx = (longSidePx * d.FocalLengthIn35mmFormat) / 36;
    }
    return {
      focalMm: d.FocalLength ?? null,
      focal35: d.FocalLengthIn35mmFormat ?? null,
      fPx,
      pitchDeg: null, // most phones don't store pitch in EXIF; IMU is roadmap
      gps:
        d.latitude != null && d.longitude != null
          ? { lat: d.latitude, lng: d.longitude }
          : null,
      time: d.DateTimeOriginal || d.CreateDate || null,
      make: d.Make ?? null,
      model: d.Model ?? null,
    };
  } catch {
    return {};
  }
}
