import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CENTRED,
  cropRect,
  MAX_ZOOM,
  MIN_ZOOM,
  panCrop,
  zoomCrop,
} from "./image-crop-math.ts";

const wide = { width: 2000, height: 1000 };
const square = { width: 1000, height: 1000 };

test("a centred crop at 1x takes the largest middle part of the frame's shape", () => {
  assert.deepEqual(cropRect(wide, 4 / 5, CENTRED), {
    x: 600,
    y: 0,
    width: 800,
    height: 1000,
  });
  assert.deepEqual(cropRect(wide, 1, CENTRED), {
    x: 500,
    y: 0,
    width: 1000,
    height: 1000,
  });
});

test("zooming keeps the middle in the middle", () => {
  const crop = zoomCrop(square, 1, CENTRED, 2);
  assert.deepEqual(cropRect(square, 1, crop), {
    x: 250,
    y: 250,
    width: 500,
    height: 500,
  });
});

test("zoom stays between 1x and 4x", () => {
  assert.equal(zoomCrop(square, 1, CENTRED, 0.2).zoom, MIN_ZOOM);
  assert.equal(zoomCrop(square, 1, CENTRED, 9).zoom, MAX_ZOOM);
});

test("dragging right shows more of the left, in picture pixels", () => {
  // The frame is 500px wide on screen and shows 1000 picture pixels.
  const crop = panCrop(wide, 1, CENTRED, 100, 0, 500);
  assert.equal(cropRect(wide, 1, crop).x, 300);
});

test("the picture always covers the frame, however far it is dragged", () => {
  const far = panCrop(wide, 1, CENTRED, 99_999, -99_999, 500);
  const rect = cropRect(wide, 1, far);
  assert.equal(rect.x, 0);
  assert.equal(rect.y, 0);
  assert.equal(rect.width, 1000);
});

test("zooming out near an edge pulls the picture back to cover the frame", () => {
  const zoomedIn = zoomCrop(square, 1, CENTRED, 4);
  const atEdge = panCrop(square, 1, zoomedIn, -99_999, -99_999, 400);
  const rect = cropRect(square, 1, zoomCrop(square, 1, atEdge, 1));
  assert.deepEqual(rect, { x: 0, y: 0, width: 1000, height: 1000 });
});

test("every crop keeps the frame's shape and stays inside the picture", () => {
  const tall = { width: 900, height: 1600 };
  for (const aspect of [1, 16 / 9, 4 / 5]) {
    for (const zoom of [1, 1.7, 4]) {
      for (const [dx, dy] of [
        [0, 0],
        [500, -300],
        [-5000, 5000],
      ]) {
        const crop = panCrop(
          tall,
          aspect,
          zoomCrop(tall, aspect, CENTRED, zoom),
          dx,
          dy,
          320,
        );
        const rect = cropRect(tall, aspect, crop);
        assert.ok(Math.abs(rect.width / rect.height - aspect) < 1e-9);
        assert.ok(rect.x >= 0 && rect.y >= 0);
        assert.ok(rect.x + rect.width <= tall.width + 1e-9);
        assert.ok(rect.y + rect.height <= tall.height + 1e-9);
      }
    }
  }
});
