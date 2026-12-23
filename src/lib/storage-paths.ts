// Where each creator picture lives in the public bucket. One place, so the app
// (storage.ts) and scripts/find-orphan-media.mjs can't disagree. A new version
// gets a new name, so a picture's address never changes content.
export const photoPath = (mediaKey: string, version: number) =>
  `${mediaKey}/${version}.webp`;
export const coverPath = (mediaKey: string, version: number) =>
  `${mediaKey}/cover-${version}.webp`;
export const samplePath = (mediaKey: string, sampleId: string, version: number) =>
  `${mediaKey}/sample-${sampleId}-${version}.webp`;
export const hubBackgroundPath = (mediaKey: string, version: number) =>
  `${mediaKey}/hub-bg-${version}.webp`;
export const linkThumbnailPath = (
  mediaKey: string,
  linkId: string,
  version: number,
) => `${mediaKey}/link-${linkId}-${version}.webp`;
