import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { FiUpload, FiTrash2, FiCopy, FiEdit2, FiFilm, FiImage } from 'react-icons/fi';
import {
  adminGetMedia,
  adminUploadMedia,
  adminUpdateMedia,
  adminDeleteMedia,
} from '../../services/api';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime';

const formatSize = (bytes) => {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
};

export default function AdminMedia() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [progress, setProgress] = useState(null); // null = idle, 0-100 while uploading
  const fileInputRef = useRef(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminGetMedia();
      setItems(res.data?.data || []);
    } catch {
      toast.error('Failed to load media');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    for (const file of files) {
      const isImage = file.type.startsWith('image/');
      const isVideo = file.type.startsWith('video/');
      if (!isImage && !isVideo) {
        toast.error(`${file.name}: only images and videos are allowed`);
        continue;
      }
      if (file.size > (isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES)) {
        toast.error(`${file.name}: too large (max ${isVideo ? '200' : '10'} MB)`);
        continue;
      }
      setProgress(0);
      try {
        await adminUploadMedia(file, '', (e) => {
          if (e.total) setProgress(Math.round((e.loaded / e.total) * 100));
        });
        toast.success(`${file.name} uploaded`);
      } catch (err) {
        toast.error(err?.response?.data?.message || `${file.name}: upload failed`);
      }
    }
    setProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    load();
  };

  const copyUrl = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('URL copied');
    } catch {
      toast.error('Could not copy');
    }
  };

  const rename = async (item) => {
    const title = prompt('Title', item.title || '');
    if (title === null) return;
    try {
      await adminUpdateMedia(item.id, { title });
      load();
    } catch { toast.error('Update failed'); }
  };

  const remove = async (item) => {
    if (!confirm('Delete this file? Anywhere on the website that uses its URL will break.')) return;
    try {
      await adminDeleteMedia(item.id);
      toast.success('Deleted');
      load();
    } catch { toast.error('Delete failed'); }
  };

  const visible = filter === 'all' ? items : items.filter((i) => i.type === filter);

  return (
    <div className="space-y-4">
      <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-white">Media</h1>
          <p className="text-gray-400 text-xs sm:text-sm mt-1">
            Upload images and videos, then copy the URL to use them anywhere on your website.
            Images up to 10 MB, videos (MP4, WEBM, MOV) up to 200 MB.
          </p>
        </div>
        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPT}
            multiple
            onChange={(e) => handleFiles(e.target.files)}
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={progress !== null}
            className="shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2 bg-accent text-dark-900 font-semibold rounded-lg hover:opacity-90 text-sm sm:text-base disabled:opacity-50"
          >
            <FiUpload className="w-4 h-4" />
            {progress === null ? 'Upload' : progress >= 100 ? 'Optimizing…' : `Uploading ${progress}%`}
          </button>
        </div>
      </div>

      <div className="flex gap-2">
        {['all', 'image', 'video'].map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-lg text-sm capitalize ${filter === f ? 'bg-accent text-dark-900 font-semibold' : 'bg-dark-700 text-gray-300 hover:bg-dark-600'}`}
          >
            {f === 'all' ? 'All' : `${f}s`}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bg-dark-800 border border-dark-600 rounded-xl p-8 text-center text-gray-500">Loading...</div>
      ) : visible.length === 0 ? (
        <div className="bg-dark-800 border border-dark-600 rounded-xl p-8 text-center text-gray-500">
          No media yet. Click Upload to add images or videos.
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {visible.map((item) => (
            <div key={item.id} className="bg-dark-800 border border-dark-600 rounded-xl overflow-hidden flex flex-col">
              <div className="aspect-video bg-dark-700 flex items-center justify-center">
                {item.type === 'video' ? (
                  <video src={item.url} controls preload="metadata" className="w-full h-full object-contain bg-black" />
                ) : (
                  <img src={item.url} alt={item.title || item.original_name} loading="lazy" className="w-full h-full object-cover" />
                )}
              </div>
              <div className="p-3 space-y-2">
                <div className="flex items-center gap-2 min-w-0">
                  {item.type === 'video'
                    ? <FiFilm className="w-4 h-4 text-gray-400 shrink-0" />
                    : <FiImage className="w-4 h-4 text-gray-400 shrink-0" />}
                  <span className="text-sm text-white truncate" title={item.title || item.original_name}>
                    {item.title || item.original_name || item.filename}
                  </span>
                </div>
                <div className="text-xs text-gray-500 flex items-center gap-2">
                  <span>{formatSize(item.size_bytes)}</span>
                  {item.type === 'video' && (
                    <span
                      className={item.adaptive ? 'text-green-400' : 'text-yellow-400'}
                      title={item.adaptive ? 'Adaptive quality ready: starts low and adjusts to the viewer’s internet' : 'Building adaptive quality levels in the background; pages use the normal video until ready'}
                    >
                      {item.adaptive ? '● Adaptive' : '○ Processing…'}
                    </span>
                  )}
                </div>
                <div className="flex gap-1">
                  <button
                    onClick={() => copyUrl(item.url)}
                    className="flex-1 flex items-center justify-center gap-1 py-1.5 text-xs bg-dark-700 text-gray-200 rounded hover:bg-dark-600"
                  >
                    <FiCopy className="w-3 h-3" /> Copy URL
                  </button>
                  <button onClick={() => rename(item)} title="Rename" className="p-2 text-gray-400 hover:text-white rounded hover:bg-dark-600">
                    <FiEdit2 className="w-4 h-4" />
                  </button>
                  <button onClick={() => remove(item)} title="Delete" className="p-2 text-gray-400 hover:text-red-400 rounded hover:bg-dark-600">
                    <FiTrash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
