-- Media uploads: the two private buckets now also hold the new file types.
-- Until now campaign-files took only PDF and JPEG and work-proof only WebP,
-- all at most 5 MB, so a business logo (WebP) and every video (MP4) was
-- refused by Supabase Storage. The Cloudflare R2 driver has no such bucket
-- settings, so this matters only while STORAGE_PROVIDER is "supabase".
--
-- The size limit is bucket-wide, so it is now 20 MB (the video limit); the app
-- still holds PDFs and images to 5 MB in code (src/lib/campaign.ts, proof.ts).
-- Uploaded videos are always signed as video/mp4 (src/lib/media-storage.ts).

update storage.buckets
set file_size_limit = 20971520,
    allowed_mime_types = array[
      'application/pdf', 'image/jpeg', 'image/webp', 'video/mp4'
    ]
where id = 'campaign-files';

update storage.buckets
set file_size_limit = 20971520,
    allowed_mime_types = array['image/webp', 'video/mp4']
where id = 'work-proof';
