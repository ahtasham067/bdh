import { Fragment } from 'react';
import { descriptionBlocks } from '@/lib/description';
import { cn } from '@/lib/utils';

/**
 * A product description on the product page: bullet and numbered lines as lists, other lines as
 * paragraphs with their line breaks (lib/description.ts). Everything is rendered as text.
 */
export function ProductDescription({ text, className }: { text: string; className?: string }) {
  const blocks = descriptionBlocks(text);
  if (blocks.length === 0) return null;
  return (
    <div className={cn('flex flex-col gap-3 text-[17px] leading-[1.6] text-ink-soft', className)}>
      {blocks.map((block, index) => {
        if (block.kind === 'paragraph') {
          return (
            <p key={index}>
              {block.lines.map((line, at) => (
                <Fragment key={at}>
                  {at > 0 && <br />}
                  {line}
                </Fragment>
              ))}
            </p>
          );
        }
        const List = block.ordered ? 'ol' : 'ul';
        return (
          <List key={index} className={cn('flex flex-col gap-1 pl-6 marker:text-ink-muted', block.ordered ? 'list-decimal' : 'list-disc')}>
            {block.items.map((item, at) => (
              <li key={at} className="pl-1">
                {item}
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
