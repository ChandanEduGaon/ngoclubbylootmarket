import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FiChevronLeft, FiChevronRight } from '../icons/fi';
import { Link } from 'react-router-dom';
import { getBanners } from '../services/api';

const AUTO_INTERVAL = 5000;
const SWIPE_THRESHOLD = 50;

function BannerSlide({ banner, priority = false, sizeClass = 'aspect-[16/9] rounded-xl' }) {
  const inner = (
    <div className={`relative w-full ${sizeClass} overflow-hidden bg-dark-700 select-none`}>
      <img
        src={banner.image_url}
        alt={banner.title || 'banner'}
        className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        draggable={false}
        // The first banner is above-the-fold — load eagerly with high
        // priority so the browser doesn't put it behind other resources.
        // Subsequent banners are pre-warmed via new Image() in the
        // parent, so by the time they swap in the browser already has
        // them cached.
        loading={priority ? 'eager' : 'eager'}
        fetchpriority={priority ? 'high' : 'auto'}
        decoding="async"
      />
      {banner.title && (
        <div className="absolute inset-x-0 bottom-0 p-3 sm:p-5 bg-gradient-to-t from-black/70 via-black/30 to-transparent">
          <p className="text-white font-bold text-sm sm:text-lg drop-shadow">{banner.title}</p>
        </div>
      )}
    </div>
  );

  if (!banner.link_url) return inner;

  const isExternal = /^https?:\/\//i.test(banner.link_url);
  if (isExternal) {
    return (
      <a href={banner.link_url} target="_blank" rel="noopener noreferrer" className="block h-full">
        {inner}
      </a>
    );
  }
  return <Link to={banner.link_url} className="block h-full">{inner}</Link>;
}

// sizeClass: size of each slide (default 16:9). fallback: rendered when the
// admin has not uploaded any banners.
export default function BannerCarousel({ sizeClass, className = '', fallback = null }) {
  const [banners, setBanners] = useState([]);
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [paused, setPaused] = useState(false);
  const dragged = useRef(false);

  useEffect(() => {
    getBanners()
      .then((res) => {
        const list = res.data?.data || [];
        setBanners(list);
        // Pre-warm every banner image into the browser cache so swapping
        // slides is instant. Without this, only the visible slide is in
        // the DOM (AnimatePresence mounts/unmounts), so each transition
        // starts a brand-new network fetch.
        list.forEach((b) => {
          if (!b?.image_url) return;
          const img = new Image();
          img.decoding = 'async';
          img.src = b.image_url;
        });
      })
      .catch(() => {});
  }, []);

  // Auto-slide. Depends on index so the timer restarts after any manual change.
  useEffect(() => {
    if (paused || banners.length <= 1) return;
    const id = setTimeout(() => {
      setDirection(1);
      setIndex((i) => (i + 1) % banners.length);
    }, AUTO_INTERVAL);
    return () => clearTimeout(id);
  }, [paused, banners.length, index]);

  if (banners.length === 0) return fallback;

  const goTo = (next) => {
    if (banners.length === 0) return;
    const wrapped = (next + banners.length) % banners.length;
    setDirection(wrapped > index || (index === banners.length - 1 && wrapped === 0) ? 1 : -1);
    setIndex(wrapped);
  };

  const next = () => goTo(index + 1);
  const prev = () => goTo(index - 1);

  // Swipe (touch) and drag (mouse) both go through framer-motion's drag, so a
  // swipe changes slide exactly once. Touch only pauses auto-slide meanwhile.
  const onTouchStart = () => setPaused(true);
  const onTouchEnd = () => setPaused(false);

  const onDragEnd = (_, info) => {
    setPaused(false);
    if (Math.abs(info.offset.x) > 5) dragged.current = true;
    if (Math.abs(info.offset.x) < SWIPE_THRESHOLD) return;
    if (info.offset.x < 0) next(); else prev();
  };
  // Don't open the banner's link when the gesture was a drag/swipe.
  const onClickCapture = (e) => {
    if (dragged.current) {
      e.preventDefault();
      e.stopPropagation();
      dragged.current = false;
    }
  };

  const slideVariants = {
    enter: (dir) => ({ x: dir > 0 ? '100%' : '-100%', opacity: 0.6 }),
    center: { x: 0, opacity: 1 },
    exit: (dir) => ({ x: dir > 0 ? '-100%' : '100%', opacity: 0.6 }),
  };

  const banner = banners[index];

  return (
    <div
      className={`group/banner relative touch-pan-y ${className}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onClickCapture={onClickCapture}
    >
      <div className="relative overflow-hidden rounded-[inherit] h-full">
        <AnimatePresence initial={false} custom={direction} mode="popLayout">
          <motion.div
            key={banner.id}
            custom={direction}
            variants={slideVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ x: { type: 'spring', stiffness: 280, damping: 30 }, opacity: { duration: 0.2 } }}
            drag={banners.length > 1 ? 'x' : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.2}
            onDragStart={() => setPaused(true)}
            onDragEnd={onDragEnd}
            className="cursor-grab active:cursor-grabbing h-full"
          >
            <BannerSlide banner={banner} priority={index === 0} sizeClass={sizeClass} />
          </motion.div>
        </AnimatePresence>
      </div>

      {banners.length > 1 && (
        <>
          {/* Dark corner fade behind the arrows, fades in with them on hover */}
          <div className="pointer-events-none absolute inset-0 z-[2] hidden md:block opacity-0 transition-opacity duration-300 group-hover/banner:opacity-100 bg-[radial-gradient(130%_120%_at_100%_100%,rgba(0,0,0,0.75)_0%,rgba(0,0,0,0.35)_28%,transparent_50%)]" />
          {/* Prev / next — bottom-right corner; shown on hover (desktop); swipe on mobile */}
          <div className="absolute z-[3] right-3 bottom-3 hidden md:flex gap-1.5 p-1.5 rounded-[22px] bg-white/10 backdrop-blur-md opacity-0 translate-y-1 transition duration-200 group-hover/banner:opacity-100 group-hover/banner:translate-y-0 focus-within:opacity-100 focus-within:translate-y-0">
            <button
              onClick={prev}
              aria-label="Previous banner"
              className="w-8 h-8 sm:w-10 sm:h-10 rounded-2xl bg-white/15 hover:bg-white/30 text-white flex items-center justify-center transition-colors"
            >
              <FiChevronLeft className="w-5 h-5" />
            </button>
            <button
              onClick={next}
              aria-label="Next banner"
              className="w-8 h-8 sm:w-10 sm:h-10 rounded-2xl bg-white/25 hover:bg-white/40 text-white flex items-center justify-center transition-colors"
            >
              <FiChevronRight className="w-5 h-5" />
            </button>
          </div>

          <div className="absolute bottom-2 left-0 right-0 flex items-center justify-center gap-1.5 pointer-events-none">
            {banners.map((b, i) => (
              <button
                key={b.id}
                onClick={() => goTo(i)}
                aria-label={`Go to banner ${i + 1}`}
                className={`pointer-events-auto h-1.5 rounded-full transition-all ${
                  i === index ? 'bg-white w-5' : 'bg-white/40 w-1.5 hover:bg-white/60'
                }`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
