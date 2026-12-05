export const roomPlaces = [
  { name: 'Window', slot: 0 },
  { name: 'Sofa', slot: 2 },
  { name: 'Bookshelf', slot: 4 },
];
export const roomSeats = ['orbit', 'sprig', 'pip', 'stack', 'comet'];

export function moveInRoom(seats, character, target, animated) {
  const from = seats.indexOf(character);
  if (from === -1 || !Number.isInteger(target) || target < 0 || target >= seats.length || from === target) return null;
  const home = [...seats];
  [home[from], home[target]] = [home[target], home[from]];
  const distance = Math.abs(target - from);
  return {
    seats: home,
    trip: animated ? {
      character, guest: seats[target], from, target,
      duration: 1100 + distance * 240,
    } : null,
  };
}
