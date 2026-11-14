import type { ComponentType, SVGProps } from 'react';
import { ClipboardIcon, EraserIcon, FolderIcon, MarkerIcon, PaletteIcon, PaperIcon, PenIcon } from '@/components/ink/icons';

type Icon = ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;

export interface Kind {
  /** Tailwind classes for the pale well/chip background. */
  tint: string;
  /** Tailwind text color for the icon stroke. */
  ink: string;
  icon: Icon;
}

// The six cool category tints of DESIGN.md §2, each with its mockup glyph.
const PEN: Kind = { tint: 'bg-tint-blue', ink: 'text-tint-blue-ink', icon: PenIcon };
const MARKER: Kind = { ...PEN, icon: MarkerIcon };
const PAPER: Kind = { tint: 'bg-tint-sky', ink: 'text-tint-sky-ink', icon: PaperIcon };
const ERASER: Kind = { tint: 'bg-tint-teal', ink: 'text-tint-teal-ink', icon: EraserIcon };
const FILE: Kind = { tint: 'bg-tint-green', ink: 'text-tint-green-ink', icon: FolderIcon };
const ART: Kind = { tint: 'bg-tint-violet', ink: 'text-tint-violet-ink', icon: PaletteIcon };
const OFFICE: Kind = { tint: 'bg-tint-stone', ink: 'text-tint-stone-ink', icon: ClipboardIcon };

const CYCLE = [PEN, PAPER, ERASER, FILE, ART, OFFICE];

// First match wins, so the more specific words come first ("sharpener" contains "pen",
// "Colored Paper" is paper, not art).
const RULES: [RegExp, Kind][] = [
  [/marker|highlighter/i, MARKER],
  [/eraser|sharpener|rubber/i, ERASER],
  [/\bpens?\b|pencil|ball ?point|stationery|قلم/i, PEN],
  [/\bfiles?\b|folder|binder/i, FILE],
  [/paper|\bcards?\b|notebook|\bpads?\b|register/i, PAPER],
  [/\bart\b|craft|colou?rs?\b|paint|clay|brush|crayon|sketch/i, ART],
  [/office|whiteboard|stapler|glue|tape|geometry|ruler|general/i, OFFICE],
];

function match(text: string | null | undefined): Kind | undefined {
  return RULES.find(([pattern]) => pattern.test(text ?? ''))?.[1];
}

/** Tint and icon for a category, by keyword; unknown names cycle through the palette. */
export function kindFor(name: string | null | undefined, fallbackIndex = 0): Kind {
  return match(name) ?? CYCLE[Math.abs(fallbackIndex) % CYCLE.length];
}

/** A product's kind: its own name first, then its category's. */
export function productKind(name: string, category: string | null | undefined, fallbackIndex = 0): Kind {
  return match(name) ?? kindFor(category, fallbackIndex);
}
