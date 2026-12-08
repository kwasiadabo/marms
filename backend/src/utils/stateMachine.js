/**
 * A small helper for explicit state machines: one table of named transitions per record type, used both to enforce
 * a change and to list the actions a screen may offer, so the two can never disagree.
 *
 * Each transition names the states it starts from and the state it leads to. `to` may be a function of the record
 * when the result depends on it (finishing digitisation leads to approval or back to cataloguing). Any other keys on
 * a transition (permission, whether a note is required, whether only the system may take it) are kept as metadata
 * for the caller.
 *
 * The table is checked when the machine is defined: an unknown state in `from` or `to` is a programming error and
 * fails at start-up rather than at the first request.
 *
 * @author Kwasi Adabo Boakye
 */

import { AppError } from './errors.js';

/**
 * Defines a state machine.
 *
 * @param {object} spec
 * @param {string} spec.name Name used in error messages, such as "item".
 * @param {string[]} spec.states Every state.
 * @param {Record<string, { from: string[], to: string|((record: object) => string), system?: boolean }>} spec.transitions
 *   Transitions by action name. `system: true` marks steps taken by the application itself, never offered as buttons.
 * @param {(state: string) => string} [spec.describe] Wording of a state for error messages.
 * @returns {{
 *   name: string, states: string[], transitions: object,
 *   can: (state: string, action: string) => boolean,
 *   assert: (state: string, action: string, message?: string) => void,
 *   next: (state: string, action: string, record?: object) => string,
 *   actions: (state: string, filter?: (def: object, action: string) => boolean) => string[],
 *   targets: (state: string) => string[],
 * }}
 * @throws {Error} When a transition names an unknown state.
 */
export function defineMachine({ name, states, transitions, describe = (s) => s.replace(/_/g, ' ') }) {
  for (const [action, def] of Object.entries(transitions)) {
    if (!Array.isArray(def.from) || !def.from.length) throw new Error(`${name}.${action}: "from" must list states`);
    for (const s of def.from) if (!states.includes(s)) throw new Error(`${name}.${action}: unknown state "${s}"`);
    if (typeof def.to === 'string' && !states.includes(def.to))
      throw new Error(`${name}.${action}: unknown state "${def.to}"`);
  }

  /**
   * Tells whether an action may be taken from a state.
   *
   * @param {string} state Current state.
   * @param {string} action Action name.
   * @returns {boolean}
   */
  const can = (state, action) => Boolean(transitions[action]?.from.includes(state));

  /**
   * Throws a 409 when an action may not be taken from a state.
   *
   * @param {string} state Current state.
   * @param {string} action Action name.
   * @param {string} [message] Message for the person who tried.
   * @returns {void}
   */
  const assert = (state, action, message) => {
    if (!transitions[action]) throw new Error(`${name}: unknown action "${action}"`);
    if (!can(state, action))
      throw new AppError(
        409,
        'INVALID_TRANSITION',
        message || `This ${name} cannot be changed in that way while it is ${describe(state)}`,
      );
  };

  /**
   * Returns the state an action leads to, after checking it is allowed.
   *
   * @param {string} state Current state.
   * @param {string} action Action name.
   * @param {object} [record] The record, for transitions whose result depends on it.
   * @returns {string}
   */
  const next = (state, action, record) => {
    assert(state, action);
    const { to } = transitions[action];
    const target = typeof to === 'function' ? to(record) : to;
    if (!states.includes(target)) throw new Error(`${name}.${action}: led to unknown state "${target}"`);
    return target;
  };

  /**
   * Lists the actions possible from a state, leaving out system steps.
   *
   * @param {string} state Current state.
   * @param {(def: object, action: string) => boolean} [filter] Further condition, such as a permission check.
   * @returns {string[]}
   */
  const actions = (state, filter = () => true) =>
    Object.entries(transitions)
      .filter(([action, def]) => !def.system && def.from.includes(state) && filter(def, action))
      .map(([action]) => action);

  /**
   * Lists the states reachable in one step by a person (not a system step) from a state.
   *
   * @param {string} state Current state.
   * @returns {string[]}
   */
  const targets = (state) => [
    ...new Set(
      Object.values(transitions)
        .filter((d) => !d.system && d.from.includes(state) && typeof d.to === 'string')
        .map((d) => d.to),
    ),
  ];

  return { name, states, transitions, can, assert, next, actions, targets };
}
