// Shared control styles (see CLAUDE.md "Control deck"), in the website theme: the same solid
// theme tokens as the rest of the site (dark-400 buttons, dark-700 inputs, solid accent primary,
// accent/20 selected pills), no off-palette gradients. What makes them feel premium is depth:
// each key has a faint top highlight and a darker ledge below it that it presses down onto,
// and inputs sit in recessed wells. Use these for every game's controls instead of ad-hoc classes.

const PRESS = 'select-none transition-[transform,box-shadow,background-color,border-color,color,filter] duration-100 ease-out active:translate-y-[2px] disabled:opacity-40 disabled:pointer-events-none';

/** Secondary key: solid dark-400 (site button surface), raised on a dark-700 ledge. */
export const KEY = `${PRESS} border border-white/[0.06] bg-dark-400 text-gray-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_2px_0_#010e15] hover:bg-[#33495a] hover:border-white/[0.1] active:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_0_0_#010e15]`;

/** Selected key: the site's selected pill (accent/20 fill, accent border, light green text), on a green ledge. */
export const KEY_ON = `${PRESS} border border-accent/50 bg-accent/20 text-accent-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_2px_0_#14532d] active:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_0_0_#14532d]`;

/** Selected key, neutral variant (e.g. Tails): slate tint in the same style. */
export const KEY_ON_SLATE = `${PRESS} border border-slate-300/50 bg-slate-300/15 text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_2px_0_#010e15] active:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_0_0_#010e15]`;

/** Primary action: the site's solid accent button (dark text, hover brightness), on a darker green ledge. */
export const PRIMARY = 'select-none transition-[transform,box-shadow,filter] duration-100 ease-out active:translate-y-[3px] disabled:opacity-40 disabled:pointer-events-none bg-accent text-dark-900 font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_3px_0_#15803d] hover:brightness-110 active:shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_0_0_#15803d]';

/** Danger action (Stop): solid red in the same style. */
export const DANGER = 'select-none transition-[transform,box-shadow,filter] duration-100 ease-out active:translate-y-[3px] bg-red-500 text-white font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_3px_0_#991b1b] hover:brightness-110 active:shadow-[inset_0_1px_0_rgba(255,255,255,0.15),0_0_0_#991b1b]';

/** Recessed well for inputs, like the site's input (dark-700, dark-600 border, accent focus ring). */
export const WELL = 'flex items-center rounded-xl border border-dark-600 bg-dark-700 shadow-[inset_0_2px_4px_rgba(0,0,0,0.35)] transition-[border-color,box-shadow] hover:border-dark-400 focus-within:!border-accent/50 focus-within:ring-2 focus-within:ring-accent/20';
export const WELL_INPUT = 'flex-1 min-w-0 h-full bg-transparent text-white font-bold tabular-nums placeholder-gray-500 focus:outline-none disabled:opacity-60';
