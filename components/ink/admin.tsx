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
  Truck,
  Users,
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
import { allowedActions, RULES, type Action } from '@/lib/admin-permissions';
import { ADMIN_ACCESS_CHANGED_EVENT, clearAdminAccess, readAdminAccess, saveAdminAccess } from '@/lib/client/admin-access';
import { authFetch, logOut, readSession, SESSION_CHANGED_EVENT } from '@/lib/client/auth-session';
import { cn } from '@/lib/utils';

const ROLE_LABEL: Record<string, string> = { super_admin: 'Super admin', admin: 'Admin', stock_manager: 'Stock manager', staff: 'Staff' };

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Shown only to accounts allowed one of these (lib/admin-permissions.ts); the API enforces them too. */
  requires?: Action[];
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
      { href: '/admin/products', label: 'Products', icon: Package, requires: ['product.update'], matches: (path) => path.startsWith('/admin/products') },
      {
        href: '/admin/categories',
        label: 'Categories',
        icon: FolderTree,
        requires: ['product.update', 'category.update'],
        matches: (path) => path.startsWith('/admin/categories'),
      },
      { href: '/admin/brands', label: 'Brands', icon: Tags, requires: ['brand.update'], matches: (path) => path === '/admin/brands' },
      { href: '/admin/deleted', label: 'Deleted items', icon: ArchiveRestore, requires: ['archive.index'], matches: (path) => path === '/admin/deleted' },
    ],
  },
  {
    label: 'Sales',
    items: [
      {
        href: '/admin/orders',
        label: 'Orders',
        icon: ReceiptText,
        requires: ['order.index'],
        matches: (path) => path.startsWith('/admin/orders') && path !== '/admin/orders/new',
      },
      { href: '/admin/orders/new', label: 'New manual order', icon: PlusCircle, requires: ['order.create'], matches: (path) => path === '/admin/orders/new' },
    ],
  },
  {
    label: 'Tools',
    items: [
      {
        href: '/admin/import-export',
        label: 'Import / Export',
        icon: FileSpreadsheet,
        requires: ['product.export'],
        matches: (path) => path === '/admin/import-export',
      },
    ],
  },
  {
    label: 'Store',
    items: [
      {
        href: '/admin/settings',
        label: 'Settings',
        icon: Settings,
        requires: ['settings.update'],
        matches: (path) => path === '/admin/settings',
      },
      {
        href: '/admin/delivery-charges',
        label: 'Delivery charges (Leopards)',
        icon: Truck,
        requires: ['delivery.update'],
        matches: (path) => path === '/admin/delivery-charges',
      },
      {
        href: '/admin/delivery-times',
        label: 'Delivery times',
        icon: Clock,
        requires: ['delivery.update'],
        matches: (path) => path === '/admin/delivery-times',
      },
      { href: '/admin/days-off', label: 'Days off', icon: CalendarOff, requires: ['delivery.update'], matches: (path) => path === '/admin/days-off' },
      { href: '/admin/store-hours', label: 'Store hours', icon: Store, requires: ['settings.update'], matches: (path) => path === '/admin/store-hours' },
      { href: '/admin/staff', label: 'Team', icon: Users, requires: ['staff.manage'], matches: (path) => path === '/admin/staff' },
    ],
  },
];

export interface AdminIdentity {
  /** The username. */
  name: string;
  role: string;
  /** What the account may do (lib/admin-permissions.ts). */
  actions: Action[];
  /**
   * Whether `actions` is the server's answer. The original roles' rights follow from the role the
   * login stored; a staff account's are known only once GET /api/admin/session has answered.
   */
  known: boolean;
}

/** Who is signed in to the admin and what they may do, followed live (another tab can sign out). */
export function useAdminIdentity(): AdminIdentity | null {
  const [admin, setAdmin] = useState<AdminIdentity | null>(null);
  useEffect(() => {
    const read = () => {
      const session = readSession('admin');
      if (!session) {
        setAdmin(null);
        return;
      }
      const name = String(session.username ?? '');
      const access = readAdminAccess(name);
      const role = access?.role ?? String(session.role ?? '');
      setAdmin({ name, role, actions: access?.actions ?? allowedActions(role), known: access !== null || role !== 'staff' });
    };
    read();
    window.addEventListener(SESSION_CHANGED_EVENT, read);
    window.addEventListener(ADMIN_ACCESS_CHANGED_EVENT, read);
    return () => {
      window.removeEventListener(SESSION_CHANGED_EVENT, read);
      window.removeEventListener(ADMIN_ACCESS_CHANGED_EVENT, read);
    };
  }, []);
  return admin;
}

/** Whether the signed-in admin may do one of `actions`. */
export function allows(admin: AdminIdentity | null, ...actions: Action[]): boolean {
  return admin !== null && actions.some((action) => admin.actions.includes(action));
}

/**
 * Whether the signed-in admin may do one of `actions`, for a page to wait on before it asks the API
 * (AdminShell hides a page from everyone else, but the page's own requests would still go out and be
 * refused): null until the account's rights are known.
 */
export function useAdminAllowed(...actions: Action[]): boolean | null {
  const admin = useAdminIdentity();
  if (admin === null || !admin.known) return null;
  return allows(admin, ...actions);
}

function Logo() {
  return <StoreLogo tone="light" href="/admin/dashboard" subtitle="Admin panel" className="min-w-0" />;
}

function AdminSidebar({ admin }: { admin: AdminIdentity | null }) {
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const { setOpenMobile } = useSidebar();
  const handleLogout = () => {
    clearAdminAccess();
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
            const items = group.items.filter((item) => !item.requires || allows(admin, ...item.requires));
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

/** Pages only the super admin opens (every action they need is the super admin's alone). */
const superAdminPage = (actions: Action[]) => actions.length > 0 && actions.every((action) => RULES[action].length === 1 && RULES[action][0] === 'super_admin');

/**
 * Admin page frame: the sidebar menu (a sheet behind a menu button on phones), then the page on
 * paper. `narrow` keeps single forms to a 760px column. Without an admin session it shows nothing
 * and sends the visitor to the admin login, so no admin page opens (or fetches) for someone who
 * isn't signed in. A page that `requires` actions (any one of them) tells everyone else it isn't for
 * them (the API refuses them either way), and waits until a staff account's rights are known.
 */
export function AdminShell({ children, narrow = false, requires }: { children: ReactNode; narrow?: boolean; requires?: Action | Action[] }) {
  const router = useRouter();
  const admin = useAdminIdentity();
  const [signedIn, setSignedIn] = useState(false);
  const needed = requires === undefined ? [] : Array.isArray(requires) ? requires : [requires];

  useEffect(() => {
    if (!readSession('admin')) {
      router.replace('/admin/login');
      return;
    }
    setSignedIn(true);
    // A stored session can have ended since (signed out elsewhere, account removed or switched off):
    // authFetch clears it and goes to the login page when the server rejects it. The answer also
    // brings the account's current rights. Offline, the page stays.
    authFetch('admin', '/api/admin/session')
      .then(async (response) => {
        if (response.ok) saveAdminAccess(((await response.json()) as { admin?: unknown }).admin);
      })
      .catch(() => {});
  }, [router]);

  const waiting = needed.length > 0 && (admin === null || !admin.known);
  const refused = needed.length > 0 && !waiting && !allows(admin, ...needed);
  const refusal = superAdminPage(needed)
    ? 'This page is for the super admin only.'
    : admin?.role === 'stock_manager'
      ? 'This page is for admins only. Please ask an admin if you need something here.'
      : "You don't have access to this page. Please ask the owner if you need it.";

  return (
    // data-admin-skin: the buttons in the storefront's palette (app/theme-admin.css).
    <SidebarProvider data-admin-skin="" className="bg-paper" style={{ '--sidebar-width': '16.5rem' } as React.CSSProperties}>
      <AdminSidebar admin={admin} />
      <SidebarInset className="min-w-0 bg-paper">
        <MobileBar />
        <div className="w-full flex-1 px-4 pb-16 pt-6 sm:px-6 md:pt-8 lg:px-10 lg:pt-10">
          {signedIn &&
            !waiting &&
            (refused ? (
              <AdminMessage>{refusal}</AdminMessage>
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
          <button
            type="button"
            onClick={() => onPage(page - 1)}
            disabled={page <= 1 || disabled}
            className={inkButton({ tone: 'outline', size: 'md', className: 'px-4' })}
          >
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
