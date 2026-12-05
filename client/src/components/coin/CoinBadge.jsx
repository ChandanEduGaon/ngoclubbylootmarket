import { GiTwoCoins } from 'react-icons/gi';

// Small glossy silver coin face matching the 3D coin: polished silver rim,
// green enamel band, muted silver brand mark (heads = coin logo, tails = "NGO").
// Used by the Heads/Tails buttons and the 2D fallback coin.
export default function CoinBadge({ side, className = 'w-6 h-6', label = false }) {
  return (
    <span
      className={`relative inline-flex items-center justify-center rounded-full shrink-0 overflow-hidden bg-[radial-gradient(circle_at_38%_32%,#ffffff,#d9e0e7_55%,#9eaab6)] shadow-[inset_0_0_0_1px_rgba(40,52,66,0.6),inset_1px_1px_0_1.5px_rgba(255,255,255,0.7),0_1px_2px_rgba(0,0,0,0.4)] ${className}`}
    >
      {/* green enamel band */}
      <span className="absolute inset-[8%] rounded-full bg-[linear-gradient(135deg,#4ade80,#22c55e_45%,#15803d)] shadow-[inset_0_0_0_1px_rgba(245,248,250,0.9)]" />
      {/* polished silver field */}
      <span className="absolute inset-[16%] rounded-full bg-[radial-gradient(circle_at_40%_35%,#f6f8fa,#b9c3cd)] shadow-[inset_0_0_0_1px_rgba(40,52,66,0.45)]" />
      {side === 'heads' ? (
        <GiTwoCoins className="relative w-[48%] h-[48%] text-[#4f5d6b] drop-shadow-[0_1px_0_rgba(255,255,255,0.7)]" />
      ) : (
        <span className="relative font-black leading-none text-[#4f5d6b] drop-shadow-[0_1px_0_rgba(255,255,255,0.7)]" style={{ fontSize: '0.32em' }}>NGO</span>
      )}
      {label && (
        <span className="absolute bottom-[20%] font-bold tracking-[0.2em] text-[#6b7885]" style={{ fontSize: '0.07em' }}>
          {side === 'heads' ? 'HEADS' : 'TAILS'}
        </span>
      )}
      {/* gloss: soft top sheen + a crisp diagonal highlight */}
      <span aria-hidden className="pointer-events-none absolute inset-0 rounded-full bg-[linear-gradient(160deg,rgba(255,255,255,0.45),rgba(255,255,255,0)_45%)]" />
      <span aria-hidden className="pointer-events-none absolute left-[12%] top-[22%] w-[60%] h-[14%] rounded-full bg-white/40 blur-[0.5px] -rotate-45" />
    </span>
  );
}
