import type { SVGProps } from 'react';

// Decorations of the pastel storefront (DESIGN.md §12 "Pastel skin"): the home banner's, the WhatsApp
// band's and the page heads' soft blobs, sparkles and squiggle, in the color of their text class
// (`text-pastel-pink`…). Hidden from assistive technology, and behind the content when their box is
// `-z-10` inside an `isolate` section.

type DecorProps = Omit<SVGProps<SVGSVGElement>, 'children'>;

const BLOBS = [
  'M44.7,-58.8C57.1,-48.8,65.6,-34.3,69.6,-18.4C73.6,-2.5,73.1,14.8,66.1,29.1C59.1,43.4,45.6,54.7,30.4,61.8C15.2,68.9,-1.7,71.8,-18.5,68.6C-35.3,65.4,-52,56.1,-62.4,41.9C-72.8,27.7,-76.9,8.6,-73.4,-8.8C-69.9,-26.2,-58.8,-41.9,-44.6,-51.9C-30.4,-61.9,-15.2,-66.2,0.6,-67C16.4,-67.8,32.3,-68.8,44.7,-58.8Z',
  'M38.9,-49.4C50.3,-37.9,59.2,-25.3,63.1,-10.6C67,4.1,65.9,20.9,58.1,33.8C50.3,46.7,35.8,55.7,20.1,61.4C4.4,67.1,-12.5,69.5,-27.6,64.3C-42.7,59.1,-56,46.3,-63.8,30.7C-71.6,15.1,-73.9,-3.3,-68.4,-18.7C-62.9,-34.1,-49.6,-46.5,-35.3,-57.6C-21,-68.7,-5.7,-78.5,6.4,-76.1C18.5,-73.7,27.5,-60.9,38.9,-49.4Z',
];

/** A soft organic shape; `variant` picks one of two outlines. */
export function Blob({ variant = 0, ...props }: DecorProps & { variant?: 0 | 1 }) {
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true" focusable="false" {...props}>
      <path d={BLOBS[variant]} transform="translate(100 100)" fill="currentColor" />
    </svg>
  );
}

/** A four-pointed sparkle. */
export function Sparkle(props: DecorProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...props}>
      <path d="M12 0c.6 6.1 5.9 11.4 12 12-6.1.6-11.4 5.9-12 12-.6-6.1-5.9-11.4-12-12 6.1-.6 11.4-5.9 12-12Z" fill="currentColor" />
    </svg>
  );
}

/** A hand-drawn wavy line. */
export function Squiggle(props: DecorProps) {
  return (
    <svg viewBox="0 0 120 24" aria-hidden="true" focusable="false" fill="none" {...props}>
      <path d="M3 12c9-9 18 9 27 0s18 9 27 0 18 9 27 0 18 9 27 0" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
