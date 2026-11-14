import React from "react"
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

interface CategoryCardProps {
  name: string;
  description: string;
  icon?: React.ReactNode;
  image?: string;
  href: string;
}

export function CategoryCard({
  name,
  description,
  icon,
  image,
  href,
}: CategoryCardProps) {
  return (
    <Link href={href}>
      <div className="group bg-card rounded-lg p-6 border border-border shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-300 cursor-pointer h-full">
        <div className="mb-4 h-12 flex items-center">
          {image ? (
            <img
              src={image}
              alt={name}
              className="w-12 h-12 object-cover rounded-md border border-border"
            />
          ) : (
            <span className="text-primary text-4xl transition-transform inline-block">
              {icon || '📦'}
          </span>
          )}
        </div>
        <h3 className="text-xl font-bold text-foreground mb-2">{name}</h3>
        <p className="text-muted-foreground text-sm mb-4">{description}</p>
        <div className="flex items-center gap-2 text-primary font-medium group-hover:translate-x-1 transition-transform">
          <span>Shop Now</span>
          <ArrowRight className="w-4 h-4" />
        </div>
      </div>
    </Link>
  );
}
