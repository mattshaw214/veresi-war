#!/bin/sh
set -eu
mkdir -p .cache
for x in 2267 2268; do 
 for y in 1429 1430; do
  curl -fsSL --retry 2 --max-time 25 "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/$x/$y.png" -o ".cache/$x-$y.png"
 done
done
curl -fsSG --compressed --max-time 95 -A 'VeresiWar/0.1 (map research in Hungary)' 'https://overpass-api.de/api/interpreter' --data-urlencode 'data@scripts/region.overpass' -o .cache/features.json
wc -c .cache/features.json
