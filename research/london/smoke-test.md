# London: first-load smoke test (2026-12-06, data-london)

Scene `public/scenes/london.json`: vienna buildings, streets, streetLife, avenueTrees, parkTrees, parkLamps, lawn,
leftHand, no ferns. Stills in `shots/london/` (gitignored). Machine load average was 10 to 46 while shooting (other
agents), so fps numbers are only comparable between rows measured together.

| still | fps (log) | notes |
|---|---|---|
| 3647 chase noon (15 %) | 55 | Hyde Park/Serpentine side, autumn trees, park lamp, lake with people |
| 12155 chase noon (50 %) | 59 | Regent Street area, Vienna blocks both sides, pavement |
| 21879 chase noon (90 %) | 48 | Stamford Street side, block buildings, no river in view |
| 14603 drone noon | 31 | Embankment: Thames water mask works, road next to it dry |
| 700 / 3000 / 9000 / 12500 / 16375 / 18450 / 22900 / 23150 chase noon | 24 / 23 / 19 / 33 / 35 / 60 / 18 / 23 | under heavy host load |

Scene (all visible meshes, no culling): 7.1 to 7.5 M triangles, about 5,300 meshes; Central Park at the same moment
and load 6.3 M, 3,500 meshes, 24.8 fps vs London 24.6 to 37 fps. Heap 0.8 to 1.8 GB. Load (page start to `__ready`)
7 to 28 s depending on host load; no console errors, only `THREE.Color: Unknown color yellow-brown / darkbrown /
light_brown` warnings (OSM `building:colour` values three.js cannot parse).
