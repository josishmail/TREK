import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from '../../i18n';

const COLLAPSED_MASK = 'linear-gradient(to bottom, #000 calc(100% - 28px), transparent 100%)';

/**
 * Wraps long rendered notes/descriptions so a multi-thousand-character body
 * never blows up a card, sheet, or sidebar row. When the natural height stays
 * under `maxHeight`, nothing changes and no toggle is rendered. When it exceeds
 * `maxHeight`, it clamps smoothly with a mask fade (surface-agnostic for light,
 * dark, and tinted cards) and a "Show more" / "Show less" button.
 */
export default function CollapsibleText({
  children,
  maxHeight = 160,
  className = '',
  buttonClassName = '',
}: {
  children: ReactNode;
  maxHeight?: number;
  className?: string;
  buttonClassName?: string;
  /** @deprecated Unused — fading now uses CSS mask-image so it matches any surface. */
  fadeFrom?: string;
}) {
  const { t } = useTranslation();
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const measure = () => {
      // Compare full content height against maxHeight (+8px tolerance so
      // a single trailing line margin doesn't trigger a pointless toggle).
      setOverflows(el.scrollHeight > maxHeight + 8);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [children, maxHeight]);

  const collapsed = overflows && !expanded;
  const collapsedStyle: CSSProperties | undefined = collapsed
    ? {
        maxHeight,
        overflow: 'hidden',
        maskImage: COLLAPSED_MASK,
        WebkitMaskImage: COLLAPSED_MASK,
      }
    : undefined;

  return (
    <div className={className}>
      <div ref={contentRef} style={collapsedStyle}>
        {children}
      </div>
      {overflows && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded((v) => !v);
          }}
          aria-expanded={expanded}
          className={`mt-1 inline-flex items-center gap-1 text-[0.75rem] font-semibold text-accent hover:underline focus-visible:outline-none focus-visible:underline ${buttonClassName}`}
        >
          {expanded ? t('common.showLess') : t('common.showMore')}
        </button>
      )}
    </div>
  );
}
