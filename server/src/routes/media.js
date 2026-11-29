const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const db = require('../config/database');
const { optimizeVideo, generateHls, hasHls, hlsDirFor } = require('../lib/videoOptimize');

// Mounted by admin.js at /media, i.e. behind admin auth + RBAC ('media' module).
const router = express.Router();

const MEDIA_DIR = path.join(__dirname, '..', '..', 'uploads', 'media');
fs.mkdirSync(MEDIA_DIR, { recursive: true });

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;   // 10MB
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;  // 200MB

// SVG is deliberately excluded: it can carry scripts and is served same-origin.
const TYPE_BY_MIME = {
  'image/jpeg': 'image', 'image/png': 'image', 'image/webp': 'image', 'image/gif': 'image',
  'video/mp4': 'video', 'video/webm': 'video', 'video/quicktime': 'video',
};
const EXT_BY_MIME = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
  'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov',
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, MEDIA_DIR),
    filename: (_req, file, cb) => {
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${EXT_BY_MIME[file.mimetype]}`);
    },
  }),
  limits: { fileSize: MAX_VIDEO_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!TYPE_BY_MIME[file.mimetype]) {
      return cb(new Error('Only JPG, PNG, WEBP, GIF images and MP4, WEBM, MOV videos are allowed'));
    }
    cb(null, true);
  },
});

const publicUrl = (req, p) => `${req.protocol}://${req.get('host')}${p}`;
const withUrl = (req, row) => ({
  ...row,
  url: publicUrl(req, row.path),
  poster_url: row.poster_path ? publicUrl(req, row.poster_path) : null,
  // true once the adaptive (HLS) renditions have finished generating in the background
  adaptive: row.type === 'video' && hasHls(row.filename),
});

router.get('/', async (req, res) => {
  try {
    const type = req.query.type;
    const where = type === 'image' || type === 'video' ? 'WHERE type = ?' : '';
    const [rows] = await db.pool.query(
      `SELECT id, title, type, filename, original_name, mime_type, size_bytes, path, poster_path, created_at
         FROM media ${where} ORDER BY id DESC`,
      where ? [type] : []
    );
    res.json({ success: true, data: rows.map((r) => withUrl(req, r)) });
  } catch (error) {
    console.error('Get media error:', error);
    res.status(500).json({ success: false, message: 'Failed to get media' });
  }
});

router.post('/', (req, res) => {
  upload.single('file')(req, res, async (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large' : (err.message || 'Upload failed');
      return res.status(400).json({ success: false, message: msg });
    }
    const file = req.file;
    if (!file) {
      return res.status(400).json({ success: false, message: 'No file received (expected field "file")' });
    }
    const type = TYPE_BY_MIME[file.mimetype];
    const remove = () => fs.unlink(file.path, () => {});
    if (type === 'image' && file.size > MAX_IMAGE_BYTES) {
      remove();
      return res.status(400).json({ success: false, message: 'Images must be under 10 MB' });
    }
    let finalName = file.filename;
    let finalMime = file.mimetype;
    let finalSize = file.size;
    let posterRel = null;
    if (type === 'video') {
      // Compress for fast loading + make a poster frame (keeps original on failure).
      const out = await optimizeVideo(file.path);
      finalName = path.basename(out.filePath);
      finalSize = out.size;
      if (out.optimized) finalMime = 'video/mp4';
      if (out.posterPath) posterRel = `/uploads/media/${path.basename(out.posterPath)}`;
    }
    try {
      const title = (req.body.title || '').toString().trim().slice(0, 160) || null;
      const relative = `/uploads/media/${finalName}`;
      const [result] = await db.pool.query(
        `INSERT INTO media (title, type, filename, original_name, mime_type, size_bytes, path, poster_path)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [title, type, finalName, (file.originalname || '').slice(0, 255), finalMime, finalSize, relative, posterRel]
      );
      const [[row]] = await db.pool.query('SELECT * FROM media WHERE id = ?', [result.insertId]);
      res.json({ success: true, data: withUrl(req, row) });
      // Adaptive renditions are slow to encode, so build them after replying;
      // pages keep using the MP4 until they exist.
      if (type === 'video') generateHls(path.join(MEDIA_DIR, finalName)).catch(() => {});
    } catch (error) {
      // optimizeVideo may have renamed the upload and created a poster
      for (const f of [file.path, path.join(MEDIA_DIR, finalName), posterRel && path.join(MEDIA_DIR, path.basename(posterRel))]) {
        if (f) fs.unlink(f, () => {});
      }
      console.error('Create media error:', error);
      res.status(500).json({ success: false, message: 'Failed to save media' });
    }
  });
});

router.put('/:id', async (req, res) => {
  try {
    const title = (req.body.title || '').toString().trim().slice(0, 160) || null;
    const [result] = await db.pool.query('UPDATE media SET title = ? WHERE id = ?', [title, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ success: false, message: 'Media not found' });
    res.json({ success: true });
  } catch (error) {
    console.error('Update media error:', error);
    res.status(500).json({ success: false, message: 'Failed to update media' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const [[row]] = await db.pool.query('SELECT filename, poster_path FROM media WHERE id = ?', [req.params.id]);
    if (!row) return res.status(404).json({ success: false, message: 'Media not found' });
    await db.pool.query('DELETE FROM media WHERE id = ?', [req.params.id]);
    // basename guards against a tampered filename escaping MEDIA_DIR
    fs.unlink(path.join(MEDIA_DIR, path.basename(row.filename)), () => {});
    if (row.poster_path) fs.unlink(path.join(MEDIA_DIR, path.basename(row.poster_path)), () => {});
    fs.rm(hlsDirFor(row.filename), { recursive: true, force: true }, () => {});
    res.json({ success: true });
  } catch (error) {
    console.error('Delete media error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete media' });
  }
});

module.exports = router;
