/**
 * Home page of the public portal: a search box, the size of the catalogue, browsing by type, the latest additions
 * and how to visit, request copies or ask a question.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search, CalendarDays, Copy, MessageCircleQuestion } from 'lucide-react';
import { useApi } from '../../lib/query.js';
import { useInstitution } from '../../store/institution.js';
import { Skeleton } from '../../components/ui/index.js';
import { fmtNumber } from '../../utils/format.js';
import { ITEM_TYPES } from '../items/labels.js';
import { ItemCard } from './ItemCard.jsx';

const HOW = [
  {
    icon: CalendarDays,
    title: 'Visit the search room',
    text: 'Choose the records you want to see from their pages and book a day. Staff confirm the time by email.',
  },
  {
    icon: Copy,
    title: 'Ask for a copy or scan',
    text: 'Request copies of pages or parts of a record. When the copy is ready you download it from your account.',
  },
  {
    icon: MessageCircleQuestion,
    title: 'Ask a question',
    text: 'Not sure what we hold? Send an enquiry and a librarian will reply.',
  },
];

/**
 * Renders the home page.
 *
 * @returns {JSX.Element}
 */
export default function HomePage() {
  const navigate = useNavigate();
  const { name } = useInstitution();
  const [q, setQ] = useState('');
  const { data, isLoading } = useApi('public-summary', '/public/summary');
  const s = data?.data;
  useEffect(() => {
    document.title = `${name} · Archives`;
  }, [name]);
  return (
    <div>
      <section className="bg-night text-white">
        <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6 sm:py-20">
          <p className="label-eyebrow !text-accent-300">{name}</p>
          <h1 className="mt-3 max-w-3xl text-3xl font-extrabold leading-tight text-white sm:text-5xl">
            The records of the Asante kingdom, from Manhyia
          </h1>
          <p className="mt-4 max-w-2xl text-brand-100/85">
            Search the finding aids of the Kumasi Traditional Council, the Asanteman Council, the Asantehene's courts
            and offices. Registered searchers can view digitised open records, book a visit to the search room and ask
            for copies.
          </p>
          <form
            role="search"
            className="mt-8 flex max-w-2xl gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              navigate(`/search?q=${encodeURIComponent(q)}`);
            }}
          >
            <label htmlFor="hero-q" className="sr-only">
              Search the finding aids
            </label>
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-soft"
                aria-hidden
              />
              <input
                id="hero-q"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Title, person, place or subject"
                className="h-12 w-full rounded-xl border-0 bg-white pl-12 pr-4 text-ink shadow-lg focus:outline-none focus:ring-4 focus:ring-accent-400/50"
              />
            </div>
            <button
              type="submit"
              className="h-12 rounded-xl bg-accent-500 px-6 font-bold text-brand-950 shadow-lg hover:bg-accent-400"
            >
              Search
            </button>
          </form>
          {s && (
            <p className="mt-4 text-sm text-brand-100/80">
              {fmtNumber(s.itemCount)} records described, {fmtNumber(s.scannedCount)} digitised.
            </p>
          )}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <h2 className="text-xl font-extrabold">Browse by type</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          {isLoading && <Skeleton className="h-9 w-80" />}
          {s &&
            Object.entries(s.typeCounts)
              .sort((a, b) => b[1] - a[1])
              .map(([type, n]) => (
                <Link
                  key={type}
                  to={`/search?itemType=${type}`}
                  className="rounded-full border border-line px-4 py-2 text-sm font-semibold hover:border-brand-300 hover:bg-brand-50"
                >
                  {ITEM_TYPES[type] || type} <span className="text-ink-soft">({fmtNumber(n)})</span>
                </Link>
              ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-xl font-extrabold">Recently added</h2>
          <Link to="/search?sort=newest" className="text-sm font-semibold text-brand-700 hover:underline">
            See more
          </Link>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {isLoading && [1, 2, 3].map((i) => <Skeleton key={i} className="h-36" />)}
          {s?.recent.map((item) => (
            <ItemCard key={item.id} item={item} compact />
          ))}
          {s && s.recent.length === 0 && <p className="text-sm text-ink-soft">Nothing has been published yet.</p>}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
        <h2 className="text-xl font-extrabold">Using the collections</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          {HOW.map((h) => (
            <div key={h.title} className="card p-5">
              <h.icon className="h-6 w-6 text-accent-600" aria-hidden />
              <h3 className="mt-3 font-bold">{h.title}</h3>
              <p className="mt-1 text-sm text-ink-soft">{h.text}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 text-sm text-ink-soft">
          Requests need a free account.{' '}
          <Link to="/help" className="font-semibold text-brand-700 hover:underline">
            How visits and copies work
          </Link>
        </p>
      </section>
    </div>
  );
}
