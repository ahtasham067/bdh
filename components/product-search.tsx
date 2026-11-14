'use client';

import { Input } from '@/components/ui/input';

interface ProductSearchProps {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

export function ProductSearch({
  searchTerm,
  onSearchChange,
  placeholder = 'Search products by name...',
  className = 'w-full md:w-80',
}: ProductSearchProps) {
  return (
    <div className={className}>
      <Input
        type="text"
        placeholder={placeholder}
        value={searchTerm}
        onChange={(e) => onSearchChange(e.target.value)}
        className="w-full h-11 rounded-lg border-primary/40 bg-background shadow-sm focus-visible:ring-primary focus-visible:border-primary"
      />
    </div>
  );
}

