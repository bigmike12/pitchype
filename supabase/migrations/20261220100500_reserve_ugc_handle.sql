-- /ugc is now a page (the UGC jobs list for creators), so nobody may take it
-- as a handle. Same list as 20261209100200_reserve_ratings_handle.sql plus
-- "ugc"; src/lib/handles.ts holds it too and src/lib/handles.test.ts keeps
-- them equal by reading the newest migration that carries the block. Only new
-- picks are refused: a slug someone already has is left alone.
create or replace function public.handle_is_reserved(h text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select h = any ($reserved_handles${about,account,admin,api,app,apple-icon,applications,auth,billing,blog,
   business,businesses,campaigns,careers,checkout,claim,contact,creator,
   creators,dashboard,docs,explore,faq,favicon,feedback,for-business,
   for-creators,forgot-password,help,home,how-escrow-works,hub,hype,hypes,
   icon,inbox,jobs,l,legal,link-expired,login,logout,manifest,me,my-page,
   not-found,notifications,official,onboarding,opengraph-image,payments,
   payouts,pitchype,press,pricing,privacy,profile,r,ratings,requests,reset-password,
   robots,security,settings,signin,signup,sitemap,status,support,team,terms,
   twitter-image,ugc,wallet,www}$reserved_handles$::text[])
$$;
