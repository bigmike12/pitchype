// The maths behind ImageCrop (image-crop.tsx), kept pure so it can be tested.
// A crop is a zoom and the picture point shown at the frame's centre, as
// fractions of the picture's width and height, so it doesn't depend on how
// big the frame is drawn on screen. At 1x the frame shows the largest part of
// the picture in its shape; the picture always covers the frame.

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;

export type Crop = {
  zoom: number;
  /** The picture point at the frame's centre, 0 to 1 across. */
  centreX: number;
  /** The same, 0 to 1 down. */
  centreY: number;
};

export type Size = { width: number; height: number };
export type Rect = { x: number; y: number; width: number; height: number };

export const CENTRED: Crop = { zoom: 1, centreX: 0.5, centreY: 0.5 };

function clamp(value: number, low: number, high: number) {
  return Math.min(high, Math.max(low, value));
}

/** The part of the picture, in its own pixels, that the frame shows. */
export function cropRect(image: Size, aspect: number, crop: Crop): Rect {
  const zoom = clamp(crop.zoom, MIN_ZOOM, MAX_ZOOM);
  // At 1x the frame's shape just fits inside the picture.
  const fullWidth = Math.min(image.width, image.height * aspect);
  const width = fullWidth / zoom;
  const height = width / aspect;
  const x = clamp(
    crop.centreX * image.width - width / 2,
    0,
    image.width - width,
  );
  const y = clamp(
    crop.centreY * image.height - height / 2,
    0,
    image.height - height,
  );
  return { x, y, width, height };
}

/** The same crop, moved back so the picture covers the frame. */
function settle(image: Size, aspect: number, crop: Crop): Crop {
  const zoom = clamp(crop.zoom, MIN_ZOOM, MAX_ZOOM);
  const rect = cropRect(image, aspect, { ...crop, zoom });
  return {
    zoom,
    centreX: (rect.x + rect.width / 2) / image.width,
    centreY: (rect.y + rect.height / 2) / image.height,
  };
}

/**
 * Drags the picture by (dx, dy) screen pixels in a frame `frameWidth` pixels
 * wide: dragging right shows more of the picture's left.
 */
export function panCrop(
  image: Size,
  aspect: number,
  crop: Crop,
  dx: number,
  dy: number,
  frameWidth: number,
): Crop {
  const rect = cropRect(image, aspect, crop);
  const picturePerScreen = rect.width / frameWidth;
  return settle(image, aspect, {
    zoom: crop.zoom,
    centreX: crop.centreX - (dx * picturePerScreen) / image.width,
    centreY: crop.centreY - (dy * picturePerScreen) / image.height,
  });
}

/** Zooms about the frame's centre, between MIN_ZOOM and MAX_ZOOM. */
export function zoomCrop(
  image: Size,
  aspect: number,
  crop: Crop,
  zoom: number,
): Crop {
  return settle(image, aspect, { ...crop, zoom });
}
