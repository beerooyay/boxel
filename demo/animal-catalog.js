import { tarnids } from './tarnids.js';
// Both the player and the free-roaming animals use these world scales.
export const animals = [
  ['Fox', 'Fox', 0.32], ['Deer', 'Deer', 0.35], ['Stag', 'Stag', 0.38],
  ['Wolf', 'Wolf', 0.35], ['Husky', 'Husky', 0.28], ['ShibaInu', 'Shiba Inu', 0.24],
  ['Alpaca', 'Alpaca', 0.35], ['Bull', 'Bull', 0.38], ['Cow', 'Cow', 0.37],
  ['Donkey', 'Donkey', 0.37], ['Horse', 'Horse', 0.42], ['Horse_White', 'Unicorn', 0.41],
].map(([id, label, scale]) => ({ id, label, scale,
  url: new URL(id === 'Fox' ? './fox.glb' : './animals/' + id + '.glb', import.meta.url) }));

export const playableAnimals = [...tarnids,...animals.filter(a=>a.id==='Horse_White')];

export function animalById(id) {
  const currentId=id==='Reedwake'?'Ajax':id;
  return tarnids.find(animal => animal.id === currentId) ?? animals.find(animal => animal.id === currentId);
}

export const primaryAnimal = animalById('Rivergale');
