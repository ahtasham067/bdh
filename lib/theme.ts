// Dark mode (DESIGN.md "Dark mode"): where the choice is stored, and where it doesn't apply.

/** Where next-themes keeps the choice in localStorage ("light", "dark" or "system"). */
export const THEME_STORAGE_KEY = 'theme';

/** The admin keeps the light theme; dark mode is for the storefront. */
export const isThemeLocked = (pathname: string | null | undefined) => pathname === '/admin' || Boolean(pathname?.startsWith('/admin/'));
