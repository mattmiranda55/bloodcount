-- Loads a CSV file from `bloodcount export` into Umami as a new website. See README.md.
--   psql -v n=NAME -f load.sql < FILE.csv
-- Each Bloodcount visitor becomes an Umami session and each visit keeps its events, so both should count the same.
-- As in Umami itself, only the first event of a visit has a referrer from outside the site.
\set ON_ERROR_STOP on
create unlogged table stage(id bigint generated always as identity, ts bigint, visit bigint, visitor bigint, page text, event text, source text, campaign text, country text, browser text, system text, device text, entry text);
\copy stage(ts,visit,visitor,page,event,source,campaign,country,browser,system,device,entry) from pstdin with (format csv, header)
create temp table w as select overlay(overlay(md5('site'||:'n') placing '4' from 13) placing '8' from 17)::uuid id;
insert into website(website_id,name,domain,user_id,created_by,created_at) select w.id, 'Demo '||:'n','demo.example',(select user_id from "user" limit 1),(select user_id from "user" limit 1), now()-interval '91 days' from w;
insert into share(share_id,entity_id,name,share_type,slug,parameters) select gen_random_uuid(), w.id, 'bench', 1, 'bench'||:'n', '{}' from w;
insert into session(session_id,website_id,browser,os,device,screen,language,country,created_at)
 select distinct on (visitor) overlay(overlay(md5(:'n'||'v'||visitor) placing '4' from 13) placing '8' from 17)::uuid, w.id, lower(browser), system, lower(device), '1920x1080','en-US', nullif(country,''), to_timestamp(ts) from stage, w order by visitor, id;
insert into website_event(event_id,website_id,session_id,visit_id,created_at,url_path,url_query,utm_campaign,referrer_domain,event_type,event_name,hostname)
 select gen_random_uuid(), w.id, overlay(overlay(md5(:'n'||'v'||visitor) placing '4' from 13) placing '8' from 17)::uuid, overlay(overlay(md5(:'n'||'s'||visit) placing '4' from 13) placing '8' from 17)::uuid, to_timestamp(ts)+ (s.id%1000)*interval '1 microsecond', page, '', nullif(campaign,''),
  case when first then nullif(source,'') end, case when event='' then 1 else 2 end, nullif(event,''), 'demo.example'
 from (select *, id = min(id) over (partition by visit) as first from stage) s, w order by s.id;
drop table stage;
