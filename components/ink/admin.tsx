'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ArchiveRestore,
  CalendarOff,
  Clock,
  FileSpreadsheet,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  PlusCircle,
  ReceiptText,
  Settings,
  Store,
  Tags,
  type LucideIcon,
} from 'lucide-react';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
} from '@/components/ui/sidebar';
import { inkButton } from '@/components/ink/button';
import { StoreLogo } from '@/components/ink/logo';
import { BackLink } from '@/components/ink/page-head';
import { authFetch, logOut, readSession, SESSION_CHANGED_EVENT } from '@/lib/client/auth-session';
import { cn } from '@/lib/utils';

const ROLE_LABEL: Record<string, string> = { super_admin: 'Super admin', admin: 'Admin', stock_manager: 'Stock manager' };

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Only admins (and the super admin) see it: stock managers can't open orders or settings. */
  adminOnly?: boolean;
  /** Only the super admin sees it (deleted products and categories). The API enforces it too. */
  superAdminOnly?: boolean;
  /** Whether a path belongs to this item. */
  matches: (path: string) => boolean;
}

const NAV: { label: string; items: NavItem[] }[] = [
  {
    label: 'Overview',
    items: [{ href: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard, matches: (path) => path === '/admin/dashboard' }],
  },
  {
    label: 'Catalog',
    items: [
      { href: '/admin/products', label: 'Products', icon: Package, matches: (path) => path.startsWith('/admin/products') },
      { href: '/admin/categories', label: 'Categories', icon: FolderTree, matches: (path) => path.startsWith('/admin/categories') },
      { href: '/admin/brands', label: 'Brands', icon: Tags, adminOnly: true, matches: (path) => path === '/admin/brands' },
      { href: '/admin/deleted', label: 'Deleted items', icon: ArchiveRestore, superAdminOnly: true, matches: (path) => path === '/admin/deleted' },
    ],
  },
  {
    label: 'Sales',
    items: [
      {
        href: '/admin/orders',
        label: 'Orders',
        icon: ReceiptText,
        adminOnly: true,
        matches: (path) => path.startsWith('/admin/orders') && path !== '/admin/orders/new',
      },
      { href: '/admin/orders/new', label: 'New manual order', icon: PlusCircle, adminOnly: true, matches: (path) => path === '/admin/orders/new' },
    ],
  },
  {
    label: 'Tools',
    items: [{ href: '/admin/import-export', label: 'Import / Export', icon: FileSpreadsheet, matches: (path) => path === '/admin/import-export' }],
  },
  {
    label: 'Store',
    items: [
      { href: '/admin/settings', label: 'Settings', icon: Settings, adminOnly: true, matches: (path) => path === '/admin/settings' },
      { href: '/admin/delivery-times', label: 'Delivery times', icon: Clock, adminOnly: true, matches: (path) => path === '/admin/delivery-times' },
      { href: '/admin/days-off', label: 'Days off', icon: CalendarOff, adminOnly: true, matches: (path) => path === '/admin/days-off' },
      { href: '/admin/store-hours', label: 'Store hours', icon: Store, adminOnly: true, matches: (path) => path === '/admin/store-hours' },
    ],
  },
];

interface AdminIdentity {
  name: string;
  role: string;
}

/** Who is signed in to the admin, followed live (another tab can sign out). */
export function useAdminIdentity(): AdminIdentity | null {
  const [admin, setAdmin] = useState<AdminIdentity | null>(null);
  useEffect(() => {
    const read = () => {
      const session = readSession('admin');
      setAdmin(session ? { name: String(session.username ?? ''), role: String(session.role ?? '') } : null);
    };
    read();
    window.addEventListener(SESSION_CHANGED_EVENT, read);
    return () => window.removeEventListener(SESSION_CHANGED_EVENT, read);
  }, []);
  return admin;
}

function Logo() {
  return <StoreLogo tone="light" href="/admin/dashboard" subtitle="Admin panel" className="min-w-0" />;
}

function AdminSidebar({ admin }: { admin: AdminIdentity | null }) {
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const { setOpenMobile } = useSidebar();
  const isAdmin = admin?.role !== 'stock_manager';
  const isSuperAdmin = admin?.role === 'super_admin';

  const handleLogout = () => {
    logOut('admin');
    router.push('/admin/login');
  };

  return (
    <Sidebar>
      <SidebarHeader className="border-b border-sidebar-border px-4 py-[14px]">
        <Logo />
      </SidebarHeader>
      <SidebarContent className="gap-0 py-2">
        <nav aria-label="Admin menu" className="flex flex-col">
          {NAV.map((group) => {
            const items = group.items.filter((item) => (isAdmin || !item.adminOnly) && (isSuperAdmin || !item.superAdminOnly));
            if (items.length === 0) return null;
            return (
              <SidebarGroup key={group.label} className="py-1.5">
                <SidebarGroupLabel className="text-[12px] font-bold uppercase tracking-[0.06em] text-ink-muted">{group.label}</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu className="gap-1">
                    {items.map((item) => {
                      const active = item.matches(pathname);
                      return (
                        <SidebarMenuItem key={item.href}>
                          <SidebarMenuButton
                            asChild
                            isActive={active}
                            className="h-11 gap-3 rounded-[8px] px-3 text-[15px] font-bold text-ink-soft data-[active=true]:bg-brand data-[active=true]:text-on-brand hover:bg-paper-hover hover:text-ink data-[active=true]:hover:bg-brand-hover data-[active=true]:hover:text-on-brand [&>svg]:size-[19px]"
                          >
                            <Link href={item.href} aria-current={active ? 'page' : undefined} onClick={() => setOpenMobile(false)}>
                              <item.icon strokeWidth={1.8} aria-hidden="true" />
                              <span>{item.label}</span>
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            );
          })}
        </nav>
      </SidebarContent>
      <SidebarFooter className="gap-3 border-t border-sidebar-border p-4">
        {admin?.name && (
          <p className="min-w-0 text-[14px] leading-[1.4] text-ink-soft">
            Signed in as <span className="break-all font-bold text-ink">{admin.name}</span>
            {ROLE_LABEL[admin.role] && <span className="block text-ink-muted">{ROLE_LABEL[admin.role]}</span>}
          </p>
        )}
        <button type="button" onClick={handleLogout} className={inkButton({ tone: 'outline', size: 'md', className: 'w-full' })}>
          <LogOut size={18} strokeWidth={2} aria-hidden="true" />
          Log out
        </button>
      </SidebarFooter>
    </Sidebar>
  );
}

/** The phone and tablet top bar: the menu button that opens the sidebar, and the logo. */
function MobileBar() {
  const { toggleSidebar, openMobile } = useSidebar();
  return (
    <header className="sticky top-0 z-40 flex h-[64px] items-center gap-3 border-b border-line bg-paper px-4 md:hidden">
      <button
        type="button"
        onClick={toggleSidebar}
        aria-label="Open the admin menu"
        aria-expanded={openMobile}
        className={inkButton({ tone: 'control', size: 'md', className: 'w-[46px] shrink-0 px-0' })}
      >
        <Menu size={22} aria-hidden="true" />
      </button>
      <Logo />
    </header>
  );
}

/**
 * Admin page frame: the sidebar menu (a sheet behind a menu button on phones), then the page on
 * paper. `narrow` keeps single forms to a 760px column. Without an admin session it shows nothing
 * and sends the visitor to the admin login, so no admin page opens (or fetches) for someone who
 * isn't signed in. `adminOnly` pages tell a stock manager they are for admins; `superAdminOnly` pages
 * tell everyone but the super admin (the API refuses them either way).
 */
export function AdminShell({
  children,
  narrow = false,
  adminOnly = false,
  superAdminOnly = false,
}: {
  children: ReactNode;
  narrow?: boolean;
  adminOnly?: boolean;
  superAdminOnly?: boolean;
}) {
  const router = useRouter();
  const admin = useAdminIdentity();
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    if (!readSession('admin')) {
      router.replace('/admin/login');
      return;
    }
    setSignedIn(true);
    // A stored session can have ended since (signed out elsewhere, account removed): authFetch
    // clears it and goes to the login page when the server rejects it. Offline, the page stays.
    authFetch('admin', '/api/admin/session').catch(() => {});
  }, [router]);

  const refusedToStaff = adminOnly && admin?.role === 'stock_manager';
  const refusedToAdmins = superAdminOnly && admin !== null && admin.role !== 'super_admin';
  // A super-admin page waits for the role before it renders (and fetches) anything.
  const waiting = superAdminOnly && admin === null;

  return (
    // data-admin-skin: the buttons in the storefront's palette (app/theme-admin.css).
    <SidebarProvider data-admin-skin="" className="bg-paper" style={{ '--sidebar-width': '16.5rem' } as React.CSSProperties}>
      <AdminSidebar admin={admin} />
      <SidebarInset className="min-w-0 bg-paper">
        <MobileBar />
        <div className="w-full flex-1 px-4 pb-16 pt-6 sm:px-6 md:pt-8 lg:px-10 lg:pt-10">
          {signedIn &&
            !waiting &&
            (refusedToAdmins ? (
              <AdminMessage>This page is for the super admin only.</AdminMessage>
            ) : refusedToStaff ? (
              <AdminMessage>This page is for admins only. Please ask an admin if you need something here.</AdminMessage>
            ) : (
              <div className={cn('mx-auto flex w-full max-w-[1200px] flex-col gap-8', narrow && 'max-w-[760px]')}>{children}</div>
            ))}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

/** An admin page's title row: optional back link, Poppins H1 and lead, actions on the right. */
export function AdminTitle({
  title,
  lead,
  back,
  actions,
}: {
  title: ReactNode;
  lead?: ReactNode;
  back?: { href: string; label: string };
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="flex min-w-0 flex-col gap-3">
        {back && <BackLink href={back.href}>{back.label}</BackLink>}
        <h1 className="font-display text-[26px] font-semibold leading-[1.15] text-ink sm:text-[28px]">{title}</h1>
        {lead && <p className="text-[16px] leading-[1.55] text-ink-soft">{lead}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3 lg:shrink-0">{actions}</div>}
    </div>
  );
}

/** A centered loading or empty message on an admin page. */
export function AdminMessage({ children }: { children: ReactNode }) {
  return <div className="flex min-h-[40vh] items-center justify-center text-center text-[17px] text-ink-muted">{children}</div>;
}

/** A dashboard number: label, Poppins figure and a tinted icon chip. */
export function StatTile({ label, value, icon, tint, href }: { label: string; value: ReactNode; icon: ReactNode; tint: string; href?: string }) {
  const body = (
    <>
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="text-[15px] text-ink-soft">{label}</p>
        <p className="font-display text-[28px] font-semibold leading-none sm:text-[30px]">{value}</p>
      </div>
      <span className={cn('flex size-[52px] shrink-0 items-center justify-center rounded-control', tint)}>{icon}</span>
    </>
  );
  const box = 'flex items-center justify-between gap-4 rounded-card border border-line bg-surface p-5 sm:p-6';
  return href ? (
    <Link href={href} className={cn(box, 'text-ink no-underline transition-colors hover:bg-paper')}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

/** Previous / page numbers / Next, with "Showing x of y". */
export function AdminPagination({
  page,
  totalPages,
  shown,
  total,
  noun,
  disabled,
  onPage,
}: {
  page: number;
  totalPages: number;
  shown: number;
  total: number;
  noun: string;
  disabled?: boolean;
  onPage: (page: number) => void;
}) {
  const pages = Array.from({ length: totalPages }, (_, i) => i + 1).filter((n) => n === 1 || n === totalPages || Math.abs(n - page) <= 1);
  const pageButton = 'h-11 min-w-11 px-3';
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-[15px] text-ink-muted">
        Showing {shown} of {total} {noun}
        {totalPages > 1 && ` (page ${page} of ${totalPages})`}
      </p>
      {totalPages > 1 && (
        <nav aria-label="Pages" className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 1 || disabled} className={inkButton({ tone: 'outline', size: 'md', className: 'px-4' })}>
            Previous
          </button>
          {pages.map((n, index) => (
            <span key={n} className="flex items-center gap-2">
              {index > 0 && n - pages[index - 1] > 1 && <span className="text-ink-muted">…</span>}
              <button
                type="button"
                aria-current={n === page ? 'page' : undefined}
                onClick={() => onPage(n)}
                disabled={disabled}
                className={inkButton({ tone: n === page ? 'solid' : 'outline', size: 'md', className: pageButton })}
              >
                {n}
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => onPage(page + 1)}
            disabled={page >= totalPages || disabled}
            className={inkButton({ tone: 'outline', size: 'md', className: 'px-4' })}
          >
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
