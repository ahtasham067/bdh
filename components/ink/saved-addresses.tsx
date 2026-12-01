'use client';

import { useEffect, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { authFetch } from '@/lib/client/auth-session';
import { cn } from '@/lib/utils';

// A logged-in customer's saved delivery addresses at checkout (added after the port; GET/POST/PATCH/DELETE
// /api/addresses, their own only): one tap fills the address and its city. An address saved before cities
// has none: the checkout asks for it and saves it with the order (setSavedAddressCity).

export interface SavedAddress {
  id: number;
  label: string;
  address: string;
  /** null for an address saved before cities. */
  city: string | null;
}

export async function loadSavedAddresses(): Promise<SavedAddress[]> {
  const response = await authFetch('customer', '/api/addresses');
  if (!response.ok) return [];
  const data = await response.json().catch(() => null);
  return Array.isArray(data) ? data : [];
}

/** Saves an address to the customer's account; the server's message when it can't. */
export async function saveAddress(entry: { label: string; address: string; city: string }): Promise<string | null> {
  const response = await authFetch('customer', '/api/addresses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  });
  if (response.ok) return null;
  const data = await response.json().catch(() => null);
  return typeof data?.message === 'string' ? data.message : 'The address could not be saved.';
}

/** Gives a saved address its city (one saved before cities); the server's message when it can't. */
export async function setSavedAddressCity(id: number, city: string): Promise<string | null> {
  const response = await authFetch('customer', `/api/addresses/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ city }),
  });
  if (response.ok) return null;
  const data = await response.json().catch(() => null);
  return typeof data?.message === 'string' ? data.message : 'The address could not be saved.';
}

export function SavedAddresses({ onPick, selected }: { onPick: (address: SavedAddress) => void; selected: number | null }) {
  const [addresses, setAddresses] = useState<SavedAddress[] | null>(null);

  useEffect(() => {
    let live = true;
    loadSavedAddresses()
      .then((list) => live && setAddresses(list))
      .catch(() => live && setAddresses([]));
    return () => {
      live = false;
    };
  }, []);

  if (!addresses || addresses.length === 0) return null;

  const remove = async (id: number) => {
    const response = await authFetch('customer', `/api/addresses/${id}`, { method: 'DELETE' });
    if (response.ok || response.status === 404) setAddresses((list) => (list ?? []).filter((entry) => entry.id !== id));
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[15px] font-bold text-ink">Your saved addresses</p>
      <ul aria-label="Saved addresses" className="flex flex-col gap-2">
        {addresses.map((entry) => (
          <li
            key={entry.id}
            className={cn('flex items-stretch gap-1 rounded-[14px] border-2', selected === entry.id ? 'border-brand bg-tint-green' : 'border-line bg-surface')}
          >
            <button
              type="button"
              aria-pressed={selected === entry.id}
              onClick={() => onPick(entry)}
              className="flex min-h-11 min-w-0 flex-1 items-start gap-2.5 px-3 py-2 text-left"
            >
              <MapPin size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-brand-strong" />
              <span className="flex min-w-0 flex-col">
                <span className="font-bold text-ink">{entry.label}</span>
                <span className="break-words text-[14px] text-ink-soft">{entry.city ? `${entry.address}, ${entry.city}` : entry.address}</span>
                {!entry.city && <span className="text-[13px] font-bold text-sale">No city saved: choose it below</span>}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void remove(entry.id)}
              aria-label={`Remove saved address ${entry.label}`}
              className="flex w-11 shrink-0 items-center justify-center rounded-r-[12px] text-ink-muted hover:bg-paper-hover hover:text-ink"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
