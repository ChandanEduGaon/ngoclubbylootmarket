const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');

const execFileP = (cmd, args, timeout) => new Promise((resolve, reject) => {
  execFile(cmd, args, { timeout }, (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout)));
});

// Web-optimises an uploaded video so ad landing pages start playing fast:
//   - H.264 (main profile) + AAC in MP4, moov atom first (+faststart) so
//     playback begins before the file finishes downloading
//   - longest side capped at 1280px, capped bitrate (~0.9 Mbps)
//   - a first-frame JPEG poster so the page shows a picture instantly
// If anything fails the original file is kept untouched.

const run = (args, timeout = 10 * 60 * 1000) => new Promise((resolve, reject) => {
  execFile('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { timeout }, (err, _out, stderr) => {
    if (err) return reject(new Error(stderr || err.message));
    resolve();
  });
});

// One transcode at a time so a batch of uploads can't starve the API.
let queue = Promise.resolve();
const enqueue = (fn) => {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
};

const SCALE = "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))'";

// `inputPath` is any supported video. Returns { filePath, posterPath, size }.
// The result is always `<name>.mp4` next to the input (input removed if the
// extension changed) and `<name>.jpg` as poster.
function optimizeVideo(inputPath) {
  return enqueue(async () => {
    const dir = path.dirname(inputPath);
    const base = path.basename(inputPath, path.extname(inputPath));
    const tmpOut = path.join(dir, `${base}.opt.tmp.mp4`);
    const finalPath = path.join(dir, `${base}.mp4`);
    const posterPath = path.join(dir, `${base}.jpg`);
    const originalSize = fs.statSync(inputPath).size;

    try {
      await run([
        '-i', inputPath,
        '-vf', `${SCALE},format=yuv420p`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'main',
        '-crf', '28', '-maxrate', '900k', '-bufsize', '1800k',
        '-c:a', 'aac', '-b:a', '64k', '-ac', '2',
        '-movflags', '+faststart',
        tmpOut,
      ]);
      // Keep the smaller of (optimised, original). If the original is smaller,
      // just remux it with faststart so it still streams.
      if (fs.statSync(tmpOut).size >= originalSize) {
        await run(['-i', inputPath, '-c', 'copy', '-movflags', '+faststart', tmpOut]);
      }
    } catch (err) {
      fs.unlink(tmpOut, () => {});
      console.error('Video optimize failed, keeping original:', err.message.split('\n')[0]);
      return { filePath: inputPath, posterPath: null, size: originalSize, optimized: false };
    }

    if (inputPath !== finalPath) fs.unlinkSync(inputPath);
    fs.renameSync(tmpOut, finalPath);

    let poster = null;
    try {
      await run(['-ss', '0.1', '-i', finalPath, '-frames:v', '1', '-q:v', '4', posterPath], 60 * 1000);
      poster = posterPath;
    } catch (err) {
      console.error('Poster generation failed:', err.message.split('\n')[0]);
    }
    return { filePath: finalPath, posterPath: poster, size: fs.statSync(finalPath).size, optimized: true };
  });
}

// ---- Adaptive streaming (HLS) -------------------------------------------
// Builds a quality ladder (240p/360p/540p/720p by short side, never upscaling)
// in 2-second segments: uploads/media/hls/<name>/master.m3u8. The player starts
// on the lowest level (fast first frame) and switches up/down with bandwidth.
const HLS_ROOT = path.join(path.dirname(path.dirname(__dirname)), 'uploads', 'media', 'hls');
const LADDER = [
  { side: 240, kbps: 250 },
  { side: 360, kbps: 500 },
  { side: 540, kbps: 900 },
  { side: 720, kbps: 1500 },
];

const hlsDirFor = (name) => {
  const base = path.basename(String(name || ''), path.extname(String(name || '')));
  if (!base || base === '.' || base === '..') throw new Error('Invalid media name');
  return path.join(HLS_ROOT, base);
};
const hasHls = (name) => { try { return fs.existsSync(path.join(hlsDirFor(name), 'master.m3u8')); } catch (_) { return false; } };

function generateHls(mp4Path) {
  return enqueue(async () => {
    const finalDir = hlsDirFor(mp4Path);
    if (fs.existsSync(path.join(finalDir, 'master.m3u8'))) return finalDir;
    const tmpDir = `${finalDir}.tmp`;
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.mkdirSync(tmpDir, { recursive: true });
    try {
      const probe = JSON.parse(await execFileP('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', mp4Path], 60000));
      const v = probe.streams.find((x) => x.codec_type === 'video');
      const hasAudio = probe.streams.some((x) => x.codec_type === 'audio');
      const portrait = v.height > v.width;
      const shortSide = Math.min(v.width, v.height);
      let rungs = LADDER.filter((r) => r.side <= shortSide);
      if (!rungs.length) rungs = [{ side: shortSide - (shortSide % 2), kbps: LADDER[0].kbps }];
      // Don't spend more bits than the source has: cap each rung at the source
      // bitrate, and when two rungs end up at the same bitrate keep the larger one.
      const srcKbps = Math.round((Number(probe.format && probe.format.bit_rate) || Number(v.bit_rate) || 0) / 1000);
      if (srcKbps) {
        const capped = [];
        for (const r of rungs) {
          const kbps = Math.min(r.kbps, Math.max(srcKbps, LADDER[0].kbps));
          if (capped.length && kbps <= capped[capped.length - 1].kbps * 1.1) capped.pop();
          capped.push({ side: r.side, kbps });
        }
        rungs = capped;
      }

      const n = rungs.length;
      const scale = (r) => (portrait ? `scale=${r.side}:-2` : `scale=-2:${r.side}`);
      const filter = `[0:v]split=${n}${rungs.map((_, i) => `[s${i}]`).join('')};`
        + rungs.map((r, i) => `[s${i}]${scale(r)},format=yuv420p[v${i}]`).join(';');
      const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', mp4Path, '-filter_complex', filter];
      rungs.forEach((r, i) => {
        args.push('-map', `[v${i}]`);
        if (hasAudio) args.push('-map', '0:a:0');
      });
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'main', '-sc_threshold', '0',
        '-force_key_frames', 'expr:gte(t,n_forced*2)');
      rungs.forEach((r, i) => {
        args.push(`-b:v:${i}`, `${r.kbps}k`, `-maxrate:v:${i}`, `${Math.round(r.kbps * 1.1)}k`, `-bufsize:v:${i}`, `${r.kbps * 2}k`);
      });
      if (hasAudio) args.push('-c:a', 'aac', '-b:a', '64k', '-ac', '2');
      args.push('-f', 'hls', '-hls_time', '2', '-hls_playlist_type', 'vod',
        '-hls_segment_filename', path.join(tmpDir, 'v%v_%03d.ts'),
        '-master_pl_name', 'master.m3u8',
        '-var_stream_map', rungs.map((_, i) => (hasAudio ? `v:${i},a:${i}` : `v:${i}`)).join(' '),
        path.join(tmpDir, 'v%v.m3u8'));
      await run(args, 30 * 60 * 1000);
      fs.rmSync(finalDir, { recursive: true, force: true });
      fs.renameSync(tmpDir, finalDir);
      return finalDir;
    } catch (err) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      console.error('HLS generation failed:', String(err.message).split('\n')[0]);
      return null;
    }
  });
}

module.exports = { optimizeVideo, generateHls, hasHls, hlsDirFor };
