// The survey describes the valley horizontally. Renderers, collision, navigation,
// and world-space effects consume metres. Heights and local object sizes are metres.
import * as survey from './landmarks.js';
import * as channels from './lake-outlets.js';

export const LAYOUT_SCALE = 2;
export const metres = value => value * LAYOUT_SCALE;
export const surveyed = value => value / LAYOUT_SCALE;
export const locationOf = ([x, z, ...attributes]) => [metres(x), metres(z), ...attributes];
const route = points => points.map(locationOf);
const routes = walks => Object.fromEntries(Object.entries(walks).map(([key, points]) => [key, route(points)]));

export const WORLD_HALF = metres(survey.WORLD_HALF), VALLEY_HALF = metres(survey.VALLEY_HALF);
export const hollowArch = locationOf(survey.hollowArch), caveCenter = locationOf(survey.caveCenter);
export const caveMouth = locationOf(survey.caveMouth), summit = locationOf(survey.summit);
export const shoreWalk = route(survey.shoreWalk), trail = route(survey.trail), crestWalk = route(survey.crestWalk);
export const valleyWalks = routes(survey.valleyWalks), rangeWalks = routes(survey.rangeWalks), approachWalks = routes(survey.approachWalks);
export const groundTrails = [trail, ...Object.values(valleyWalks), ...Object.values(rangeWalks), shoreWalk, ...Object.values(approachWalks), crestWalk];
export const overlooks = survey.overlooks.map(([x,z,y,rx,rz]) => [metres(x),metres(z),y,metres(rx),metres(rz)]);
export const spring = {x:metres(survey.spring.x), z:metres(survey.spring.z), level:survey.spring.level};
export const falls = {lip:metres(survey.falls.lip), reach:metres(survey.falls.reach), halfWidth:metres(survey.falls.halfWidth)};

export const archStrike = survey.archStrike;
export const inRestArea = (x,z,radius=0) => survey.inRestArea(surveyed(x), surveyed(z), surveyed(radius));
export const trailDistance = (x,z) => metres(survey.trailDistance(surveyed(x), surveyed(z)));
export const trailCover = (x,z) => survey.trailCover(surveyed(x), surveyed(z), LAYOUT_SCALE);
export const meadowDistance = (x,z) => survey.meadowDistance(surveyed(x), surveyed(z));
export const riverX = z => metres(survey.riverX(surveyed(z)));
export const riverLevel = z => survey.riverLevel(surveyed(z));
export const riverCurrent = (x,z,level,out) => survey.riverCurrent(surveyed(x), surveyed(z), level, out);
export const terrainHeight = (x,z,base,shapedBanks=true) => survey.terrainHeight(surveyed(x), surveyed(z), base, shapedBanks);
export const waterLevel = (x,z,shapedBanks=true) => survey.waterLevel(surveyed(x), surveyed(z), shapedBanks);

export const lakeOutlets = channels.lakeOutlets.map(source => ({
  source, name:source.name, west:source.west, x:metres(source.x), z:metres(source.z), length:metres(source.length)
}));
export const outletPoint = (reach, station) => locationOf(channels.outletPoint(reach.source, surveyed(station)));
export function outletAt(x,z) {
  const hit = channels.outletAt(surveyed(x), surveyed(z));
  if (!hit) return null;
  return {
    ...hit, x:metres(hit.x), z:metres(hit.z), width:metres(hit.width), d:metres(hit.d),
    skirt:metres(hit.skirt), station:metres(hit.station), bankSide:metres(hit.bankSide)
  };
}
