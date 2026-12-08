/**
 * A catalogue entry in a list on the public portal: a thumbnail of the first scan when the item is open and scanned,
 * otherwise an icon for its type, with the title, creator, dates and reference code.
 *
 * @author Kwasi Adabo Boakye
 */

import { Link } from 'react-router-dom';
import { BookOpen, FileText, Image, Map, Mail, Newspaper, ScrollText, Film, Images } from 'lucide-react';
import { apiUrl } from '../../lib/api.js';
import { Badge } from '../../components/ui/index.js';
import { ITEM_TYPES, itemDates } from '../items/labels.js';

const TYPE_ICONS = {
  file: FileText,
  volume: BookOpen,
  court_docket: ScrollText,
  record_book: BookOpen,
  minute_book: BookOpen,
  correspondence: Mail,
  stool_history: ScrollText,
  account_book: BookOpen,
  report: FileText,
  map_plan: Map,
  photograph: Image,
  publication: Newspaper,
  newspaper: Newspaper,
  recording: Film,
  other: FileText,
};

/**
 * Renders one item as a link to its page.
 *
 * @param {object} props
 * @param {object} props.item The item from the public API.
 * @param {boolean} [props.compact] Smaller layout for grids.
 * @returns {JSX.Element}
 */
export function ItemCard({ item, compact = false }) {
  const Icon = TYPE_ICONS[item.itemType] || FileText;
  return (
    <Link
      to={`/items/${item.id}`}
      className="group flex gap-4 rounded-[var(--radius-card)] border border-line bg-white p-4 transition hover:border-brand-300 hover:shadow-[var(--shadow-card)]"
    >
      <div
        className={`${compact ? 'h-20 w-16' : 'h-28 w-20'} shrink-0 overflow-hidden rounded-md border border-line bg-canvas`}
      >
        {item.thumbnailFileId ? (
          <img
            src={apiUrl(`/api/v1/public/files/${item.thumbnailFileId}/thumbnail`)}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="flex h-full items-center justify-center text-brand-600">
            <Icon className="h-6 w-6" aria-hidden />
          </span>
        )}
      </div>
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-accent-600">{ITEM_TYPES[item.itemType]}</p>
        <h3 className="mt-0.5 line-clamp-2 font-bold text-ink group-hover:text-brand-700">{item.title}</h3>
        <p className="mt-1 text-sm text-ink-soft">{[item.creator, itemDates(item)].filter(Boolean).join(' · ')}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-xs text-ink-soft">{item.referenceCode}</span>
          {item.scanCount > 0 && (
            <Badge tone="green">
              <Images className="h-3 w-3" aria-hidden /> {item.scanCount} scan{item.scanCount === 1 ? '' : 's'} online
            </Badge>
          )}
        </div>
      </div>
    </Link>
  );
}
