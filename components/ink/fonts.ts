import { Inter, Nunito, Poppins } from 'next/font/google';

// Emerald & Mint fonts (DESIGN.md §3), set on <html> by app/layout.tsx. The classes set the CSS
// variables the `font-ink` (Inter, UI and body) and `font-display` (Poppins, headings and prices)
// utilities read (app/globals.css).
const inter = Inter({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-inter' });
const poppins = Poppins({ subsets: ['latin'], weight: ['500', '600', '700'], variable: '--font-poppins' });
// The pastel home page's font (app/theme-pastel.css), a variable font. Not preloaded: only the home
// page uses it, and a browser fetches a font only for a page that shows text in it.
const nunito = Nunito({ subsets: ['latin'], variable: '--font-nunito', preload: false });

export const inkFontVariables = `${inter.variable} ${poppins.variable} ${nunito.variable}`;
