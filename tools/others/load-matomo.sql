-- Loads a CSV file from `bloodcount export`, with its lines numbered, into Matomo's tables. See README.md.
--   awk 'NR > 1 { print NR "," $0 }' FILE.csv > numbered.csv
--   (echo "set time_zone = '+00:00', @site = NUMBER, @base = FIRST_ID;"; cat load-matomo.sql) | mariadb --local-infile=1 matomo
-- The rows hold what Matomo's own tracker writes for the same facts. @base keeps the ids of several sites apart.
set session unique_checks = 0, foreign_key_checks = 0;
create temporary table stage(id bigint, ts int unsigned, visit bigint, visitor bigint, page varchar(200), event varchar(80), source varchar(80), campaign varchar(80), country varchar(4), browser varchar(20), os varchar(20), device varchar(10), entry varchar(200), key(visit, id)) engine = myisam default charset utf8mb4;
load data local infile 'numbered.csv' into table stage fields terminated by ',' optionally enclosed by '"';
insert into matomo_log_action(name, hash, type, url_prefix)
select n, crc32(n), t, p from (
 select distinct concat('demo.example', page) n, 1 t, 2 p from stage where event = '' union all
 select distinct concat('demo.example', page), 10, 2 from stage where event <> '' union all
 select distinct event, 11, null from stage where event <> '' union all select 'site', 10, null) x
where not exists (select 1 from matomo_log_action a where a.hash = crc32(n) and a.type = t and a.name = n);
create temporary table act(name varchar(220), type int, id int, primary key(name, type)) engine = memory default charset utf8mb4 as select left(name, 220) name, type, min(idaction) id from matomo_log_action where type in (1, 10, 11) group by 1, 2;
create temporary table act2 engine = memory as select * from act;
create temporary table act3 engine = memory as select * from act;
create temporary table v(visit bigint primary key, visitor bigint, t0 int unsigned, t1 int unsigned, n int, events int, first_page bigint, last_page bigint, first_row bigint, nth int, key(first_page), key(last_page)) engine = myisam as
select *, row_number() over (partition by visitor order by visit) nth from (
 select visit, min(visitor) visitor, min(ts) t0, max(ts) t1, count(*) n, sum(event <> '') events, min(if(event = '', id, null)) first_page, max(if(event = '', id, null)) last_page, min(id) first_row from stage group by visit) g;
insert into matomo_log_link_visit_action(idsite, idvisitor, idvisit, pageview_position, server_time, idaction_url_ref, idaction_name_ref, idaction_name, idaction_url, idaction_event_action, idaction_event_category, time_spent_ref_action)
select @site, unhex(lpad(hex(visitor + 1), 16, '0')), @base + visit, row_number() over (partition by visit order by s.id), from_unixtime(ts), 0, 0, null, a.id, b.id, c.id, 0
from stage s join act a on a.name = concat('demo.example', page) and a.type = if(event = '', 1, 10)
left join act2 b on b.name = event and b.type = 11 and event <> '' left join act3 c on c.name = 'site' and c.type = 10 and event <> '' order by s.id;
insert into matomo_log_visit(idvisit, idsite, idvisitor, visit_last_action_time, config_id, location_ip, profilable, visit_first_action_time, visit_goal_buyer, visit_goal_converted, visitor_returning, visitor_seconds_since_first, visitor_count_visits, visit_entry_idaction_url, visit_exit_idaction_url, visit_total_actions, visit_total_interactions, visit_total_searches, visit_total_events, referer_type, referer_name, referer_url, referer_keyword, location_browser_lang, config_browser_engine, config_browser_name, config_browser_version, config_client_type, config_device_brand, config_device_model, config_device_type, config_os, config_os_version, visitor_localtime, visitor_seconds_since_last, config_resolution, visit_total_time, location_country)
select @base + v.visit, @site, unhex(lpad(hex(v.visitor + 1), 16, '0')), from_unixtime(t1), unhex(lpad(hex(v.visitor + 1), 16, '0')), unhex('0a000000'), 1, from_unixtime(t0), 0, 0, nth > 1, 0, nth,
 (select a.id from stage x join act a on a.type = 1 and a.name = concat('demo.example', x.page) where x.visit = v.visit and x.id = first_page),
 (select a.id from stage x join act2 a on a.type = 1 and a.name = concat('demo.example', x.page) where x.visit = v.visit and x.id = last_page),
 n, n - events, 0, events,
 if(campaign <> '', 6, case when source = '' then 1 when source in ('google.com', 'bing.com', 'duckduckgo.com') then 2 when source in ('github.com', 'news.ycombinator.com', 'linkedin.com', 'reddit.com') then 7 else 3 end),
 if(campaign <> '', campaign, case source when 'google.com' then 'Google' when 'bing.com' then 'Bing' when 'duckduckgo.com' then 'DuckDuckGo' when 'github.com' then 'GitHub' when 'news.ycombinator.com' then 'Hacker News' when 'linkedin.com' then 'LinkedIn' when 'reddit.com' then 'reddit' else source end),
 if(source = '', '', concat('https://', source, '/')), '', 'en-us', case browser when 'Safari' then 'WebKit' when 'Firefox' then 'Gecko' else 'Blink' end,
 case browser when 'Chrome' then 'CH' when 'Safari' then 'SF' when 'Firefox' then 'FF' when 'Edge' then 'PS' else 'SB' end, '143.0', 1, '', '', case device when 'Desktop' then 0 when 'Mobile' then 1 else 2 end,
 case os when 'Windows' then 'WIN' when 'macOS' then 'MAC' when 'iOS' then 'IOS' when 'iPadOS' then 'IPA' when 'Android' then 'AND' else 'LIN' end, '10', time(from_unixtime(t0)), 0, '1920x1080', t1 - t0, lower(country)
from v join stage s on s.visit = v.visit and s.id = v.first_row order by v.visit;
drop temporary table stage, act, act2, act3, v;
analyze table matomo_log_visit, matomo_log_link_visit_action, matomo_log_action;
