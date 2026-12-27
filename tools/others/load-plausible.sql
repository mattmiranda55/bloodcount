-- Loads a CSV file from `bloodcount export`, with its lines numbered, into Plausible's ClickHouse tables. See README.md.
--   awk 'NR > 1 { print NR "," $0 }' FILE.csv > numbered.csv
--   clickhouse client -d plausible --param_site=SITE_NUMBER --queries-file load-plausible.sql < /dev/null
-- Plausible also stores an "engagement" event for most page views, for scroll depth and time on page. The export has no such
-- facts, so they are left out, which leaves Plausible less to read than it would have in real use.
drop table if exists stage;
create table stage(id UInt64, ts UInt32, visit UInt64, visitor UInt64, page String, event String, source String, campaign String, country String, browser String, system String, device String, entry String) engine = MergeTree order by id;
insert into stage from infile 'numbered.csv' format CSV;
insert into events_v2(timestamp, name, site_id, user_id, session_id, hostname, pathname, referrer, referrer_source, country_code, screen_size, operating_system, browser, utm_campaign)
select toDateTime(ts, 'UTC'), if(event = '', 'pageview', event), {site:UInt64}, cityHash64('v', visitor), cityHash64('s', visit), 'demo.example', page, source, source, country, device, system, browser, campaign
from stage order by id;
insert into sessions_v2(session_id, sign, site_id, user_id, hostname, timestamp, start, is_bounce, entry_page, exit_page, exit_page_hostname, pageviews, events, duration, referrer, referrer_source, country_code, screen_size, operating_system, browser, utm_campaign)
select cityHash64('s', visit), 1, {site:UInt64}, cityHash64('v', any(visitor)), 'demo.example', toDateTime(max(ts), 'UTC'), toDateTime(min(ts), 'UTC'), count() = 1, argMinIf(page, id, event = ''), argMaxIf(page, id, event = ''), 'demo.example',
 countIf(event = ''), count(), max(ts) - min(ts), any(source), any(source), any(country), any(device), any(system), any(browser), any(campaign)
from stage group by visit;
drop table stage;
optimize table events_v2 final;
optimize table sessions_v2 final;
