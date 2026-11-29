import { useState, useEffect } from 'react';
import { FiSave, FiTrendingUp } from 'react-icons/fi';
import toast from 'react-hot-toast';
import { getSmmPanel, saveSmmPanel } from '../services/api';

function SmmPanelEditor() {
  const [schema, setSchema] = useState([]);
  const [config, setConfig] = useState({});
  const [defaults, setDefaults] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await getSmmPanel();
        if (res.data.success) {
          setSchema(res.data.data.schema || []);
          setConfig(res.data.data.config || {});
          setDefaults(res.data.data.defaults || {});
        }
      } catch (err) {
        toast.error('Failed to load SMM panel config');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleChange = (key, value) => setConfig(c => ({ ...c, [key]: value }));

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await saveSmmPanel(config);
      if (res.data.success) {
        setConfig(res.data.data.config);
        toast.success('SMM panel config saved');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const renderField = (field) => {
    const v = config[field.key];
    if (field.type === 'boolean') {
      return (
        <button
          type="button"
          onClick={() => handleChange(field.key, !v)}
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
            v ? 'bg-accent' : 'bg-dark-600'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
              v ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      );
    }
    if (field.type === 'number') {
      return (
        <input
          type="number"
          min={0}
          value={v ?? ''}
          onChange={(e) => handleChange(field.key, e.target.value)}
          placeholder={field.placeholder}
          className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-accent outline-none"
        />
      );
    }
    if (field.secret) {
      return (
        <div className="flex gap-2 flex-wrap">
          <input
            type={showKey ? 'text' : 'password'}
            value={v ?? ''}
            onChange={(e) => handleChange(field.key, e.target.value)}
            placeholder={field.placeholder}
            className="flex-1 bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-accent outline-none font-mono"
          />
          <button
            type="button"
            onClick={() => setShowKey(s => !s)}
            className="px-3 py-2 bg-dark-700 hover:bg-dark-600 text-gray-300 rounded-lg border border-dark-600 text-xs"
          >
            {showKey ? 'Hide' : 'Show'}
          </button>
        </div>
      );
    }
    return (
      <input
        value={v ?? ''}
        onChange={(e) => handleChange(field.key, e.target.value)}
        placeholder={field.placeholder}
        className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-accent outline-none"
      />
    );
  };

  if (loading) {
    return (
      <div className="bg-dark-800 border border-dark-600 rounded-lg p-4">
        <div className="text-gray-500">Loading SMM panel config…</div>
      </div>
    );
  }

  return (
    <div className="bg-dark-800 border border-dark-600 rounded-lg p-4">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <FiTrendingUp className="w-5 h-5 text-accent" />
          <div>
            <h2 className="font-bold text-white">SMM Panel — Auto Views & Reactions</h2>
            <p className="text-xs text-gray-500">
              Places orders on cheapestsmmpanels.com (or any v2-compatible panel) for every Telegram post.
              Stored in <code className="text-accent">settings.smm_panel_config</code>.
              Requires a <b>public</b> Telegram channel (with username) for orders to accept the link.
            </p>
          </div>
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-2 px-4 py-2 bg-accent hover:bg-accent/90 text-dark-900 text-sm font-bold rounded-lg disabled:opacity-50"
        >
          <FiSave className="w-4 h-4" />
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">
        {schema.map(field => (
          <div key={field.key} className={field.type === 'boolean' ? 'flex items-center justify-between bg-dark-900 border border-dark-600 rounded-lg px-3 py-2' : ''}>
            <label className={field.type === 'boolean'
              ? 'text-sm text-gray-300 font-medium'
              : 'block text-xs text-gray-500 uppercase tracking-wide mb-1'}>
              {field.label}
            </label>
            {renderField(field)}
            {field.type !== 'boolean' && defaults[field.key] !== undefined && defaults[field.key] !== '' && (
              <div className="text-[10px] text-gray-600 mt-1 font-mono">
                default: {String(defaults[field.key])}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default SmmPanelEditor;
