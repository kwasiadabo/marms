/**
 * Shared layout of the sign-in, registration and password pages: a translucent panel with the form over a picture of
 * archive shelves, with the archive's message beside it on wide screens.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useMemo } from 'react';
import { Logo } from '../../components/layout/Logo.jsx';
import { Credits } from '../../components/layout/Credits.jsx';

const SPINES = ['#d9cdb3', '#c9b28a', '#b89a6a', '#8a6f4a', '#cfc4a8', '#a7b59a', '#6f7f5e', '#e6dcc4', '#b5a07a'];

/**
 * Rows of record boxes and bound volumes on shelves, drawn as SVG so the page needs no photograph. A fixed seed
 * gives the same picture on every visit.
 *
 * @returns {JSX.Element}
 */
function ShelvesBackdrop() {
  const shelves = useMemo(() => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    return Array.from({ length: 6 }, (_, row) => {
      const items = [];
      for (let x = 0; x < 1600;) {
        const w = 18 + Math.round(rand() * 34);
        const h = 92 + Math.round(rand() * 48);
        items.push({ x, w, h, fill: SPINES[Math.floor(rand() * SPINES.length)], label: rand() > 0.35 });
        x += w + (rand() > 0.88 ? 26 : 2);
      }
      return { y: row * 170, items };
    });
  }, []);
  return (
    <svg
      className="absolute inset-0 size-full scale-105 blur-[2px]"
      viewBox="0 0 1600 1000"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
    >
      <rect width="1600" height="1000" fill="#efe7d6" />
      {shelves.map((s) => (
        <g key={s.y}>
          {s.items.map((b) => (
            <g key={b.x}>
              <rect x={b.x} y={s.y + 150 - b.h} width={b.w} height={b.h} rx="2" fill={b.fill} />
              {b.label && (
                <rect
                  x={b.x + b.w * 0.2}
                  y={s.y + 150 - b.h * 0.72}
                  width={b.w * 0.6}
                  height="16"
                  fill="#f7f1e3"
                  opacity=".7"
                />
              )}
            </g>
          ))}
          <rect x="0" y={s.y + 150} width="1600" height="14" fill="#7a6648" />
          <rect x="0" y={s.y + 164} width="1600" height="6" fill="#5c4c35" opacity=".5" />
        </g>
      ))}
    </svg>
  );
}

/**
 * Renders the form panel over the shelves, with the page title, subtitle, form and an optional footer.
 *
 * @param {object} props
 * @param {string} props.title Page title.
 * @param {string} [props.subtitle] Supporting text.
 * @param {import('react').ReactNode} [props.footer] Links under the form.
 * @returns {JSX.Element}
 */
export function AuthShell({ title, subtitle, children, footer }) {
  useEffect(() => {
    document.title = `${title} · Manhyia Archives`;
  }, [title]);
  return (
    <div className="relative min-h-screen overflow-hidden bg-canvas">
      <ShelvesBackdrop />
      {/* Lightens the right side so the headline reads clearly, as a photograph's out-of-focus background would. */}
      <div className="absolute inset-0 bg-gradient-to-r from-canvas/30 via-canvas/75 to-canvas/90" aria-hidden />

      <div className="relative flex min-h-screen">
        <section className="auth-panel flex w-full flex-col bg-brand-950/92 px-8 py-10 text-white shadow-2xl backdrop-blur-sm sm:px-12 lg:ml-[5vw] lg:w-[440px] lg:shrink-0">
          <div className="flex justify-center">
            <Logo inverted to="/" />
          </div>
          <div className="mx-auto my-auto w-full max-w-sm py-10">
            <div className="border-b border-white/15 pb-6 text-center">
              <h1 className="text-lg font-semibold text-white">{title}</h1>
              {subtitle && <p className="mt-1 text-sm text-white/70">{subtitle}</p>}
            </div>
            <div className="mt-8">{children}</div>
            {footer && <div className="mt-8 text-center text-sm text-white/70">{footer}</div>}
          </div>
          <div className="space-y-1.5 text-center">
            <p className="text-xs text-white/50">Every action in the staff workspace is recorded in the audit trail.</p>
            <Credits className="text-white/40" />
          </div>
        </section>

        <div className="hidden flex-1 flex-col items-end justify-center px-12 text-right lg:flex xl:px-20">
          <h2 className="text-[clamp(2.25rem,3.6vw,4rem)] leading-[1.05] font-extrabold tracking-tight whitespace-nowrap uppercase">
            <span className="block text-brand-600">Preserving the records</span>
            <span className="block text-night">of Asanteman</span>
          </h2>
          <div className="mt-10 w-full max-w-lg">
            <p className="border-b-2 border-accent-400 pb-2 text-sm font-bold text-night">With MARMS you can:</p>
            <ul className="mt-3 space-y-1.5 text-[15px] text-ink">
              <li>Register, describe and release the archive's records</li>
              <li>Digitise files and volumes, and search their text</li>
              <li>Transcribe and translate recorded court cases</li>
              <li>Request copies and follow your requests online</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
