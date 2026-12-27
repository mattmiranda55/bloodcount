-- Loads a CSV file from `bloodcount export`, with its lines numbered, into Umami's ClickHouse tables, for the website
-- `load.sql` made. See README.md.
--   awk 'NR > 1 { print NR "," $0 }' FILE.csv > numbered.csv
--   clickhouse client -d umami --param_n=NAME --queries-file load-clickhouse.sql < /dev/null
-- The ids are the ones `load.sql` gives. As in Umami itself, only the first event of a visit has a referrer from outside
-- the site. Umami repeats what it knows about the visitor on every event here.
drop table if exists stage;
create table stage(id UInt64, ts UInt32, visit UInt64, visitor String, page String, event String, source String, campaign String, country String, browser String, system String, device String, entry String) engine = MergeTree order by id;
insert into stage from infile 'numbered.csv' format CSV;
insert into website_event(website_id, session_id, visit_id, event_id, hostname, browser, os, device, screen, language, country, url_path, utm_campaign, referrer_domain, event_type, event_name, created_at)
with (x -> toUUID(concat(substring(x, 1, 8), '-', substring(x, 9, 4), '-4', substring(x, 14, 3), '-8', substring(x, 18, 3), '-', substring(x, 21)))) as id_of,
 firsts as (select min(id) from stage group by visit)
select id_of(lower(hex(MD5(concat('site', {n:String}))))), id_of(lower(hex(MD5(concat({n:String}, 'v', visitor))))), id_of(lower(hex(MD5(concat({n:String}, 's', toString(visit)))))), generateUUIDv4(),
 'demo.example', lower(browser), system, lower(device), '1920x1080', 'en-US', country, page, campaign, if(id in firsts, source, ''), if(event = '', 1, 2), event, toDateTime(ts, 'UTC')
from stage order by id;
drop table stage;
optimize table website_event final;
optimize table website_event_stats_hourly final;
