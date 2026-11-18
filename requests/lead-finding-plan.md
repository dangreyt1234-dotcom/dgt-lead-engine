# Lead finding: owner chose BOTH (2026-11-18)
Owner: "this is supposed to be what the website does... not me putting in the details". Later asked: what if hundreds of customers scan?

## Part 1 (main way, scales): datasets - project task #8
Owner downloads free OpenStreetMap regional file once; one command loads it into the database; Find leads searches it locally. No manual CSV conversion. Refresh every 1-2 months. Companies House already supported as a CSV import.

## Part 2 (small extra): live search
Find leads: pick area + industry, search OpenStreetMap live. Max 25 results, one search at a time per account, global queue, 24h cache, clear error if busy, nothing invented, each lead keeps map link + ODbL notice. Only for a few customers: shared free servers would block heavy use.

## Not included yet
Finding each company's public contact email from its own site (task #11). Hosting hundreds of users needs a real server, not a phone.

## Order proposed: Part 1 first, then Part 2. Awaiting owner approval of order.

## Progress 2026-11-18
Part 1 built in Replit (not yet pushed): source:import now reads .osm.pbf directly (--source=osm --country=GB). Tested with synthetic pbf files; 30 tests pass. Not tested against a real Geofabrik/BBBike file yet - owner's phone is the first real run.
