import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { FiDownload, FiPlus, FiX } from 'react-icons/fi';
import { getAdminDepositOptions, saveAdminDepositOptions } from '../../services/api';

// Admin editor for the deposit screen: minimum, maximum and the quick-pick
// amounts users can tap. Users can also type any whole amount in [min, max].
// The server validates and stores these (depositService.saveConfig).

const MAX_PRESETS = 12;
const fmt = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

export default function DepositOptionsCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [presets, setPresets] = useState([]);
  const [newPreset, setNewPreset] = useState('');
  const [saved, setSaved] = useState(null);

  const apply = (d) => {
    setMinAmount(String(d.minAmount));
    setMaxAmount(String(d.maxAmount));
    setPresets(d.presets || []);
    setSaved(d);
  };

  useEffect(() => {
    getAdminDepositOptions()
      .then((res) => apply(res.data.data))
      .catch(() => toast.error('Failed to load deposit options'))
      .finally(() => setLoading(false));
  }, []);

  const min = Number(minAmount);
  const max = Number(maxAmount);
  const minOk = Number.isInteger(min) && min >= 1;
  const maxOk = Number.isInteger(max) && max >= min;
  const outside = presets.filter((p) => (minOk && p < min) || (maxOk && p > max));

  const dirty = saved && (
    String(saved.minAmount) !== minAmount ||
    String(saved.maxAmount) !== maxAmount ||
    JSON.stringify(saved.presets) !== JSON.stringify(presets)
  );

  const addPreset = (e) => {
    e?.preventDefault();
    const v = Number(newPreset);
    if (!Number.isInteger(v) || v < 1) return toast.error('Enter a whole amount');
    if (presets.includes(v)) return toast.error('That option already exists');
    if (presets.length >= MAX_PRESETS) return toast.error(`At most ${MAX_PRESETS} options`);
    setPresets([...presets, v].sort((a, b) => a - b));
    setNewPreset('');
  };

  const save = async () => {
    if (!minOk) return toast.error('Minimum must be a whole amount of at least 1');
    if (!maxOk) return toast.error('Maximum must be at least the minimum');
    if (outside.length) return toast.error('Remove the options outside the min / max range');
    setSaving(true);
    try {
      const res = await saveAdminDepositOptions({ minAmount: min, maxAmount: max, presets });
      apply(res.data.data);
      toast.success('Deposit options saved');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save deposit options');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-dark-600 bg-dark-800 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2.5 sm:p-3 rounded-xl shrink-0 bg-accent/15 text-accent">
            <FiDownload className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-white">Deposit options</h2>
            <p className="text-gray-500 text-xs sm:text-sm">
              Amounts users can tap on the deposit screen. They can also type any amount between the minimum and maximum.
            </p>
          </div>
        </div>
        <button
          onClick={save}
          disabled={loading || saving || !dirty}
          className="shrink-0 px-4 py-2.5 rounded-lg font-semibold bg-accent text-dark-900 hover:brightness-110 transition disabled:opacity-40 disabled:cursor-not-allowed text-sm"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      {loading ? (
        <div className="h-24 rounded-lg bg-dark-700 animate-pulse" />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs text-gray-400 mb-1.5">Minimum deposit (₹)</span>
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={minAmount}
                onChange={(e) => setMinAmount(e.target.value)}
                className={`w-full bg-dark-700 border rounded-lg px-3 py-2.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-accent/20 ${
                  minOk ? 'border-dark-600 focus:border-accent/50' : 'border-red-500/60'
                }`}
              />
            </label>
            <label className="block">
              <span className="block text-xs text-gray-400 mb-1.5">Maximum deposit (₹)</span>
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={maxAmount}
                onChange={(e) => setMaxAmount(e.target.value)}
                className={`w-full bg-dark-700 border rounded-lg px-3 py-2.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-accent/20 ${
                  maxOk ? 'border-dark-600 focus:border-accent/50' : 'border-red-500/60'
                }`}
              />
            </label>
          </div>

          <div>
            <span className="block text-xs text-gray-400 mb-1.5">
              Quick options ({presets.length}/{MAX_PRESETS})
            </span>
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => {
                const bad = outside.includes(p);
                return (
                  <span
                    key={p}
                    className={`inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-lg text-sm font-semibold tabular-nums ${
                      bad ? 'bg-red-500/15 text-red-300' : 'bg-dark-700 text-white'
                    }`}
                    title={bad ? 'Outside the min / max range' : undefined}
                  >
                    {fmt(p)}
                    <button
                      type="button"
                      onClick={() => setPresets(presets.filter((x) => x !== p))}
                      aria-label={`Remove ${fmt(p)}`}
                      className="p-0.5 rounded hover:bg-white/10 text-gray-400 hover:text-white"
                    >
                      <FiX className="w-3.5 h-3.5" />
                    </button>
                  </span>
                );
              })}
              {presets.length === 0 && (
                <span className="text-xs text-gray-500 py-1.5">No quick options: users type the amount.</span>
              )}
            </div>
          </div>

          <form onSubmit={addPreset} className="flex gap-2 max-w-xs">
            <input
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              placeholder="Add amount"
              value={newPreset}
              onChange={(e) => setNewPreset(e.target.value)}
              className="flex-1 min-w-0 bg-dark-700 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-accent/50 focus:ring-2 focus:ring-accent/20"
            />
            <button
              type="submit"
              disabled={!newPreset || presets.length >= MAX_PRESETS}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-dark-600 text-white text-sm font-medium hover:bg-dark-500 disabled:opacity-40"
            >
              <FiPlus className="w-4 h-4" /> Add
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
