# Hub background and image cropping (design, 2026-12-05)

## Why

Creators can't control what shows in their pictures. The Hub's hero is a tall
4:5 picture, but it is drawn from the marketplace cover, which is stored wide
(16:9) and also shown at 3:1 and 4:3 elsewhere, so a tall hero shows only a
narrow slice of it. The owner wants creators to crop their pictures so they
fit the space they're shown in, and chose (2026-12-05) a Hub background of
its own over one cover with a focus point.

## Goals, non-goals

- Goal: a creator picks and crops a tall picture for their Hub's hero, and
  sees exactly what will show, including where it fades into the page.
- Goal: the profile photo and the marketplace cover are cropped by the
  creator at upload too, each to its own shape.
- Non-goal: re-cropping a picture already uploaded without choosing the file
  again (we don't keep originals; see "Limits").
- Non-goal: focus points, filters, rotation.
- Anti-goal: a new package for cropping; anything that weakens the server's
  checks on uploaded images.

## Approaches

1. **A Hub background of its own (chosen).** A tall picture uploaded and
   cropped on My page; the cover stays the marketplace's wide banner. Every
   place fits exactly.
2. One cover with a focus point: no second upload, but not a crop, and the
   tall hero still shows a slice of a wide picture.

## The design

### Hub background
- New column `influencer_profiles.hub_background_version` (integer > 0,
  null = none), set only by the server (admin client, like `cover_version`).
- Stored as WebP in the public `profile-photos` bucket at
  `<media key>/hub-bg-<version>.webp`, 1200×1500 (4:5); a new `processImage`
  kind `"hub_background"` (fit cover, so a skipped crop is still centred).
- `hub_page()` returns its version; the hero (and the desktop backdrop) use
  **Hub background, else cover, else photo, else the accent glow**.
- The hero becomes exactly 4:5 at every width (no height cap), so the
  cropped picture shows edge to edge with nothing cut off.
- Changing or removing it refreshes the cached page, like the cover.

### Cropping (one shared component, three uses)
- `ImageCrop` (`src/components/ui/image-crop.tsx`, client): after a file is
  chosen, a frame of the target shape shows the picture; the creator drags
  to move it, uses a zoom slider (1–4×), pinches on touch, or uses the arrow
  keys and +/−. The picture always covers the frame (no empty edges).
  "Use this" draws the framed part onto a canvas at the output size and
  uploads that as JPEG; "Choose another" picks again.
- Uses: profile photo 1:1 with a circle guide (output 1024px), cover 16:9
  (2000×1125), Hub background 4:5 (1200×1500) with the bottom fade and a
  "your name goes here" band drawn over the frame, so creators see what the
  page will cover.
- The browser's crop replaces `shrinkForUpload` for these three uploads; the
  server pipeline (format check, size limit, decompression-bomb limit,
  metadata stripped, resize, WebP) is unchanged and still runs. If the
  canvas fails, the original file is uploaded as today and the server crops
  it (centre or "attention").
- Accessible: the frame is a focusable element with instructions, the zoom
  slider is a labelled range input, and every gesture has a key or a button.

### Where creators find it
- **My page → Look → Background**: the current background (or "None: your
  page uses your cover"), Add/Change (opens the cropper), Remove.
- **Your profile**: the photo and cover forms open the cropper after a file
  is chosen; otherwise they work as now.

### Moderation
- The admin reports page shows a reported creator's Hub background with the
  other pictures and a Remove with a reason (2–200 characters), through a new
  `clear_hub_background(creator, reason)` (admin only): it clears the
  version, writes `moderation_events` (`hub_background_removed`) and notifies
  the creator (`hub_background_removed`, emailed `always`, like
  `cover_removed`); the server then deletes the file and refreshes the page.
  The new enum values go in their own migration, as before.

## Built by Claude's calls

- The cropper is hand-written (pointer events, a range input, a canvas): the
  three uses justify one shared component, and it is small enough not to
  need a package (CLAUDE.md §2).
- Output JPEG at quality 0.9; the server re-encodes to WebP anyway.
- Tests: pgTAP for the column, `hub_page()` and `clear_hub_background()`
  (admin only, reason length, notice, event); unit tests for the crop maths
  (keeping the picture covering the frame, zoom about the centre, the output
  rectangle); notification and email cases for the new kind.
- Docs: CLAUDE.md §5 (Hub), §8 (the notice), DESIGN_SYSTEM (the cropper and
  the hero), PROVIDERS.md (the new storage path).

## Limits

- To re-crop, a creator chooses the file again: we store only the cropped
  result, not the original.
- Pictures uploaded before this change keep their server crop until replaced.
