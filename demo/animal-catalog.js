import { tarnids } from './tarnids.js';

export const playableAnimals = tarnids;
export const primaryAnimal = tarnids[0];

const previousNames = {
  Aven:['Rivergale','Aven1','Aven 1','Aven2'], Basko:['Pandan'],
  Selka:['Ajax','Reedwake']
};

export const explorer={id:'Sojourn',label:'Sojourn',human:true,affinity:'Valley explorer'};
const choices = new Map([['sojourn',explorer],['human',explorer],['explorer',explorer]]);
for (const animal of playableAnimals) {
  for (const name of [animal.id, ...(previousNames[animal.id] ?? [])]) {
    choices.set(name.toLowerCase(), animal);
  }
}
export function playableById(name) {
  return choices.get(name?.toLowerCase());
}
export const animalById = playableById;

export function individualSeed(species, readPreference) {
  for (const name of [species.id, ...(previousNames[species.id] ?? [])]) {
    const seed = readPreference('individual.' + name);
    if (seed != null) return Number(seed) >>> 0;
  }
  return 0;
}
