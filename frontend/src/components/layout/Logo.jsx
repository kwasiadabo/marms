/**
 * The Manhyia Archives mark and the application logo.
 *
 * @author Kwasi Adabo Boakye
 */

import { Link } from 'react-router-dom';
import { cn } from '../ui/index.js';
import { useInstitution } from '../../store/institution.js';

/**
 * The Manhyia Archives emblem (the Asante stool beside the crest of the University of Ghana), served from
 * /brand/logo.png. It is about twice as wide as it is tall, so size it by one dimension and let the other follow.
 */
export const MARK_SRC = `${import.meta.env.BASE_URL}brand/logo.png`;

/**
 * Renders the mark (decorative, so hidden from screen readers).
 *
 * @param {object} props
 * @param {string} [props.className] Size classes.
 * @returns {JSX.Element|null}
 */
export function Mark({ className }) {
  return <img src={MARK_SRC} alt="" aria-hidden className={cn('object-contain', className)} draggable={false} />;
}

/**
 * Renders the mark with the library's name and tagline as a home link.
 *
 * @param {object} props
 * @param {boolean} [props.compact] Show the mark only.
 * @param {boolean} [props.inverted] Use light text on dark backgrounds.
 * @param {string} [props.to='/staff'] Link target.
 * @returns {JSX.Element|null}
 */
export function Logo({ compact, inverted, to = '/staff' }) {
  const { name: shortName, tagline } = useInstitution();
  return (
    <Link to={to} className="flex items-center gap-2.5" aria-label={`${shortName} home`}>
      <Mark className="h-9 w-auto shrink-0" />
      {!compact && (
        <span className="leading-tight">
          <span className={cn('block text-[13.5px] font-extrabold', inverted ? 'text-white' : 'text-ink')}>
            {shortName}
          </span>
          <span
            className={cn(
              'block whitespace-nowrap text-[10px] font-semibold uppercase tracking-[0.08em]',
              inverted ? 'text-accent-300' : 'text-accent-600',
            )}
          >
            {tagline}
          </span>
        </span>
      )}
    </Link>
  );
}
