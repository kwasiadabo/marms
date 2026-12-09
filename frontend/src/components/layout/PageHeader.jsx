/**
 * Page heading with breadcrumbs, used at the top of every staff page. Inside the staff layout the title is shown in
 * the top bar (through TitleSlotContext); the rest of the heading stays at the top of the page. On phones and
 * portrait tablets a long title (a record's name, say) stays on the page instead, where it can wrap: the top bar
 * would cut it short, and then shows the section's name.
 *
 * @author Kwasi Adabo Boakye
 */

import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { createContext, useContext, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useMediaQuery } from '../../hooks/useMediaQuery.js';

/** The top-bar element that receives the page title, provided by the staff layout; null elsewhere. */
export const TitleSlotContext = createContext(null);

/**
 * Renders the breadcrumb trail; the last item is marked as the current page.
 *
 * @param {object} props
 * @param {Array<{ label: string, to?: string }>} props.items Trail from the top down.
 * @returns {JSX.Element|null}
 */
export function Breadcrumbs({ items }) {
  if (!items?.length) return null;
  return (
    <nav aria-label="Breadcrumb" className="mb-2">
      <ol className="flex flex-wrap items-center gap-1 text-xs text-ink-soft">
        {items.map((b, i) => (
          <li key={`${b.label}-${i}`} className="flex items-center gap-1">
            {i > 0 && <ChevronRight className="h-3 w-3" aria-hidden />}
            {b.to && i < items.length - 1 ? (
              <Link to={b.to} className="hover:text-brand-700 hover:underline">
                {b.label}
              </Link>
            ) : (
              <span aria-current={i === items.length - 1 ? 'page' : undefined} className="max-w-[24ch] truncate">
                {b.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * Renders the page title with breadcrumbs, an optional eyebrow, description, metadata and actions, and sets the
 * browser tab title.
 *
 * @param {object} props
 * @param {import('react').ReactNode} props.title Title.
 * @param {string} [props.documentTitle] Tab title when the title is not plain text.
 * @returns {JSX.Element|null}
 */
export function PageHeader({ title, description, actions, breadcrumbs, eyebrow, meta, documentTitle }) {
  const topBar = useContext(TitleSlotContext);
  const wide = useMediaQuery('(min-width: 1024px)');
  // Short plain titles ("Records", "Cashier") fit the top bar on any screen.
  const slot = topBar && (wide || (typeof title === 'string' && title.length <= 22)) ? topBar : null;
  useEffect(() => {
    const t = documentTitle ?? (typeof title === 'string' ? title : null);
    if (t) document.title = `${t} · Manhyia Archives`;
  }, [title, documentTitle]);
  const heading = (
    <h1
      className={
        slot
          ? 'truncate text-[17px] font-semibold leading-tight sm:text-lg'
          : 'text-2xl font-semibold leading-tight sm:text-[26px]'
      }
    >
      {title}
    </h1>
  );
  const rest = eyebrow || description || meta;
  return (
    <header className="mb-6">
      {slot && createPortal(heading, slot)}
      <Breadcrumbs items={breadcrumbs} />
      {(rest || actions || !slot) && (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            {eyebrow && <p className="mb-1 text-xs font-semibold tracking-wide text-brand-700">{eyebrow}</p>}
            {!slot && heading}
            {description && (
              <p className={slot ? 'max-w-3xl text-sm text-ink-soft' : 'mt-1.5 max-w-3xl text-sm text-ink-soft'}>
                {description}
              </p>
            )}
            {meta && <div className="mt-2.5 flex flex-wrap items-center gap-2">{meta}</div>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
    </header>
  );
}
