// Everything you might want to change lives here: the words, and which photo gets which reveal.
// The photos live in /photos, which git ignores so they never reach the public repository.
// photos/cut holds them with the background removed: run  python scripts/cutout.py  to remake it.
import photo1 from '../photos/cut/1.webp';
import photo2 from '../photos/cut/2.webp';
import photo3 from '../photos/cut/3.webp';
import photo4 from '../photos/cut/4.webp';
import photo5 from '../photos/cut/5.webp';

export const CONFIG = {
  start: 'touch the light',
  intro: { eyebrow: 'A LITTLE SOMETHING', line: 'Some flowers,', em: 'just for you.' },
  hint: { touch: 'swipe to wander', mouse: 'drag to wander' },
  locked: 'still a bud — it opens in its own time',
  ending: {
    eyebrow: 'FULL CIRCLE',
    line: 'Every memory here',
    em: 'grew from you.',
    note: 'And I can’t wait to see what blooms next.',
    replay: 'Bloom again',
  },
  // The photos are drawn in moonlit characters. 0 = pure moonlight, 1 = each photo's own colours.
  colour: 0.15,
  // mode: petals | code | scan | focus | ink
  // seed: where the reveal starts, as [across, up] from the bottom-left corner of the cut-out (0..1)
  photos: [
    { src: photo1, mode: 'petals', seed: [0.43, 0.84], alt: 'A kiss hidden behind a pink bouquet.' },
    { src: photo2, mode: 'code', seed: [0.52, 0.86], alt: 'A kiss on the cheek, one foot lifted.' },
    { src: photo3, mode: 'scan', seed: [0.58, 0.55], alt: 'A graduation cap held up to hide a kiss.' },
    { src: photo4, mode: 'focus', seed: [0.4, 0.76], alt: 'A big smile and a string of pearls.' },
    { src: photo5, mode: 'ink', seed: [0.5, 0.85], alt: 'Sitting quietly, looking away toward the blossoms.' },
  ],
};
