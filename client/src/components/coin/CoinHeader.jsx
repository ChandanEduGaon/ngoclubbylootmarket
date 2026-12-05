import { useState } from 'react';
import { GiTwoCoins } from 'react-icons/gi';
import { HeaderTools } from '../gameShell/GameShell';
import PayoutTags from '../gameShell/PayoutTag';

// Top utility bar: title lockup (left); sound, rules, balance (right).
export default function CoinHeader({ muted, onToggleMute, balance, formatCurrency, payouts }) {
  const [rulesOpen, setRulesOpen] = useState(false);

  return (
    <div className="relative flex items-center justify-between gap-2 px-1.5 py-1">
      <div className="flex items-center gap-2 min-w-0">
        <GiTwoCoins className="w-6 h-6 text-yellow-400 shrink-0 drop-shadow-[0_0_8px_rgba(250,204,21,0.6)]" />
        <h1 className="shrink-0 text-base sm:text-lg font-bold text-white">Coin Flip</h1>
        <PayoutTags items={payouts} />
      </div>

      <HeaderTools
        muted={muted}
        onToggleMute={onToggleMute}
        onRules={() => setRulesOpen(o => !o)}
        rulesOpen={rulesOpen}
        balance={balance}
        balanceTo="/wallet"
      />

      {rulesOpen && (
        <div className="absolute right-2 top-full mt-2 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl bg-dark-400 border border-white/10 shadow-2xl p-3 text-xs text-gray-300 space-y-1.5">
          <p className="text-white font-bold text-sm">How to play</p>
          <p>1. Pick <b>Heads</b> or <b>Tails</b>.</p>
          <p>2. Set your bet and press Flip.</p>
          <p>3. Call it right and you win <b className="text-yellow-300">1.95x</b> your bet. Each flip is a 50% chance.</p>
          <p>4. Every result is decided by the server; the coin animation only shows it.</p>
          <p className="text-gray-500">DEMO mode is practice play when your balance is empty.</p>
          <button onClick={() => setRulesOpen(false)} className="mt-1 text-accent-300 font-semibold">Got it</button>
        </div>
      )}
    </div>
  );
}
