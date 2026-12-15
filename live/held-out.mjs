// Freeze these inputs and expectations before collecting Vertex evaluation outputs.
export const cases = [
  {
    id: 'autumn-gate',
    brief: 'Design a one-thumb sample for an autumn picnic puzzle. Matching three plums opens the reserve compartment.',
    criteria: 'Keep the first plum triple available. Hide at least three pieces in the reserve compartment.',
    concept: { title: 'Picnic Reserve', pitch: 'The plum set opens the reserve compartment.', art: 'Warm autumn picnic cloth.', behavior: 'unlock', trigger: 'plum' },
    expected: { minimumLocked: 3, witness: 'unlock' },
  },
  {
    id: 'lunchbox-rescue',
    brief: 'Design a school lunchbox sorting sample. A pear match returns the oldest stray piece to its original position.',
    criteria: 'Keep all tiles initially available. Make the first pear match capable of rescuing a stray.',
    concept: { title: 'Second Serving', pitch: 'A pear triple rescues an earlier pick.', art: 'A matte lunchbox with pastel dividers.', behavior: 'rescue', trigger: 'pear' },
    expected: { minimumLocked: 0, maximumLocked: 0, witness: 'returnOldest' },
  },
  {
    id: 'delivery-crate',
    brief: 'Prototype a fruit delivery advert for a sleepy port town. Matching apples opens the reserve and sends a stray tile back.',
    criteria: 'Reserve both a pear and a plum. Let the apple match trigger both effects in the same turn.',
    concept: { title: 'Dockside Delivery', pitch: 'An apple match opens the reserve and returns a stray.', art: 'A wood crate in morning light.', behavior: 'cascade', trigger: 'apple' },
    expected: { minimumLocked: 2, lockedKinds: ['pear', 'plum'], witness: 'returnOldest', simultaneous: true },
  },
]
