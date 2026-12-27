-- Sends page views as fast as a platform takes them, from 50,000 made-up visitors.
--   wrk -t2 -c64 -d15 --latency -s intake.lua URL -- bloodcount SITE_ID
--   ... -- umami WEBSITE_ID | plausible DOMAIN | matomo SITE_NUMBER | goatcounter HOST
-- wrk counts answers. Check afterwards how many events were really stored.
local kind, site, n, token = "", "", 0, nil
first = 0
local threads = 0
function setup(t) t:set("first", threads * 25000) threads = threads + 1 end
function init(args)
  kind, site = args[1], args[2]
  -- Umami hands out a token that saves it looking up the visitor again, and its script sends that along.
  if kind == "umami" then response = function(_, _, body) token = token or body:match('"cache":"([^"]+)"') end end
end

local AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"
function request()
  n = n + 1
  local who, page = first + n % 25000, "/in/" .. (math.floor(n / 7) % 50)
  local head = { ["User-Agent"] = AGENT, ["Content-Type"] = "application/json", ["X-Forwarded-For"] = "81.2." .. math.floor(who / 250) .. "." .. (who % 250 + 1) }
  if kind == "bloodcount" then
    return wrk.format("POST", "/api/send", head, '{"site":"' .. site .. '","url":"https://demo.example' .. page .. '"}')
  elseif kind == "umami" then
    head["x-umami-cache"] = token
    return wrk.format("POST", "/api/send", head, '{"type":"event","payload":{"website":"' .. site .. '","url":"' .. page .. '","hostname":"demo.example","language":"en-US","screen":"1920x1080","title":"x"}}')
  elseif kind == "plausible" then
    return wrk.format("POST", "/api/event", head, '{"name":"pageview","url":"https://' .. site .. page .. '","domain":"' .. site .. '"}')
  elseif kind == "matomo" then
    return wrk.format("POST", "/matomo.php?idsite=" .. site .. "&rec=1&send_image=0&res=1920x1080&_id=" .. string.format("%016x", who + 1) .. "&url=https%3A%2F%2Fdemo.example" .. page, head)
  end
  head.Host = site
  return wrk.format("GET", "/count?p=" .. page .. "&s=1920,1080,1", head)
end
