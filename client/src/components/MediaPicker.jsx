import { useEffect, useState } from 'react';
import { FiX, FiImage } from 'react-icons/fi';
import { adminGetMedia } from '../services/api';

// Modal that lists images from the Media library; calls onSelect(url).
export default function MediaPicker({ onSelect, onClose }) {
  const [items, setItems] = useState(null);

  useEffect(() => {
    adminGetMedia('image')
      .then((res) => setItems(res.data?.data || []))
      .catch(() => setItems([]));
  }, []);

  return (
    <div className="fixed inset-0 bg-black/80 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-dark-800 border border-dark-600 rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b border-dark-600">
          <h3 className="text-lg font-bold text-white">Choose from Media</h3>
          <button type="button" onClick={onClose} className="p-2 text-gray-400 hover:text-white rounded hover:bg-dark-700">
            <FiX className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 overflow-y-auto">
          {items === null ? (
            <div className="text-center text-gray-500 py-8">Loading...</div>
          ) : items.length === 0 ? (
            <div className="text-center text-gray-500 py-8">
              No images yet. Upload some in Admin → Media first.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {items.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => onSelect(item.url)}
                  className="group text-left bg-dark-700 border border-dark-600 rounded-lg overflow-hidden hover:border-accent"
                >
                  <div className="aspect-video flex items-center justify-center bg-dark-900">
                    <img src={item.url} alt="" loading="lazy" className="w-full h-full object-cover" />
                  </div>
                  <div className="px-2 py-1.5 flex items-center gap-1 text-xs text-gray-300">
                    <FiImage className="w-3 h-3 shrink-0" />
                    <span className="truncate">{item.title || item.original_name || item.filename}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
