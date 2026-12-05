const SITE_URL = process.env.SITE_URL || 'https://lootmarket.store';
const SITE_NAME = 'NGO Club';

const pageMeta = {
  '/': {
    title: 'NGO Club - Win Big with Numbers, Play Instant Games & Earn Rewards',
    description: 'NGO Club is the ultimate number-based prize platform. Buy lucky numbers, play instant games like Coin Flip, Dice Roll & Balloon Pop, invest for daily returns, and win real prizes every day.',
  },
  '/games': {
    title: 'Instant Games | NGO Club',
    description: 'Play instant games including Coin Flip, Dice Roll, Lucky Spin, Balloon Pop, Arrow Roulette and Egg Hatch. Win real prizes instantly!',
  },
  '/games/coin-flip': {
    title: 'Coin Flip | NGO Club',
    description: 'Play Coin Flip on NGO Club. Pick heads or tails and double your bet instantly!',
  },
  '/games/dice-roll': {
    title: 'Dice Roll | NGO Club',
    description: 'Play Dice Roll on NGO Club. Predict the outcome and win big rewards!',
  },
  '/games/lucky-spin': {
    title: 'Lucky Spin | NGO Club',
    description: 'Spin the wheel on NGO Club and win amazing prizes with Lucky Spin!',
  },
  '/games/jewels': {
    title: 'Jewels Slot | NGO Club',
    description: 'Play the Jewels slot on NGO Club: 5 reels, 20 lines, wilds and free spins at 3x. Every spin drawn by the server.',
  },
  '/games/big-six': {
    title: 'Live Big Six Wheel | NGO Club',
    description: 'Spin the live Big Six money wheel on NGO Club: one shared wheel, provably fair spins, Joker pays 40:1.',
  },
  '/games/roulette': {
    title: 'Live Roulette | NGO Club',
    description: 'Live European roulette on NGO Club: one shared table, provably fair spins, straight up pays 35:1.',
  },
  '/games/limbo': {
    title: 'Limbo | NGO Club',
    description: 'Pick a target multiplier and see if the result beats it. Limbo on NGO Club: up to 100x.',
  },
  '/games/balloon-pop': {
    title: 'Balloon Pop | NGO Club',
    description: 'Pop balloons and win prizes on NGO Club. How far can you go before it bursts?',
  },
  '/games/arrow-roulette': {
    title: 'Arrow Roulette | NGO Club',
    description: 'Play Arrow Roulette on NGO Club. Spin and win with multiplied rewards!',
  },
  '/games/egg-hatch': {
    title: 'Egg Hatch | NGO Club',
    description: 'Hatch eggs and discover prizes on NGO Club. Every egg holds a surprise!',
  },
  '/options-trade': {
    title: 'Options Trade | NGO Club',
    description: 'Trade a live price on NGO Club: predict Up or Down over 3 to 30 seconds and win 1.9x.',
  },
  '/leaderboard': {
    title: 'Leaderboard | NGO Club',
    description: 'See the top winners on NGO Club. Check the leaderboard and compete for the top spot!',
  },
  '/faq': {
    title: 'FAQ | NGO Club',
    description: 'Frequently asked questions about NGO Club. Learn how to play, win, and withdraw your prizes.',
  },
  '/rules': {
    title: 'Rules | NGO Club',
    description: 'Read the rules and guidelines for playing on NGO Club. Fair play guaranteed.',
  },
  '/privacy': {
    title: 'Privacy Policy | NGO Club',
    description: 'NGO Club privacy policy. Learn how we protect your data and respect your privacy.',
  },
  '/terms': {
    title: 'Terms of Service | NGO Club',
    description: 'NGO Club terms of service. Read our terms and conditions.',
  },
  '/contact': {
    title: 'Contact Us | NGO Club',
    description: 'Get in touch with NGO Club support. We are available 24/7 via email and live chat.',
  },
  '/about': {
    title: 'About Us | NGO Club',
    description: 'Learn about NGO Club — the ultimate number-based prize platform with instant games and daily rewards.',
  },
  '/responsible-gaming': {
    title: 'Responsible Gaming | NGO Club',
    description: 'NGO Club is committed to responsible gaming. Learn about our tools and resources.',
  },
  '/security': {
    title: 'Security | NGO Club',
    description: 'Learn about NGO Club security measures. Your safety and data protection is our priority.',
  },
  '/login': {
    title: 'Login | NGO Club',
    description: 'Log in to your NGO Club account to play games, buy numbers, and win prizes.',
  },
  '/register': {
    title: 'Register | NGO Club',
    description: 'Create your NGO Club account and start winning today. Join thousands of players!',
  },
};

const defaultMeta = {
  title: 'NGO Club - Win Big with Numbers & Instant Games',
  description: 'Buy lucky numbers, play instant games, and win real prizes daily on NGO Club.',
};

const CRAWLER_USER_AGENTS = [
  'facebookexternalhit', 'Facebot', 'Twitterbot', 'WhatsApp',
  'TelegramBot', 'LinkedInBot', 'Slackbot', 'Discordbot',
  'Pinterest', 'Embedly', 'Iframely', 'vkShare', 'Viber',
  'Line', 'SkypeUriPreview',
];

function isCrawler(userAgent) {
  if (!userAgent) return false;
  return CRAWLER_USER_AGENTS.some(bot => userAgent.toLowerCase().includes(bot.toLowerCase()));
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderMeta(path) {
  const meta = pageMeta[path] || defaultMeta;
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  const imageUrl = SITE_URL + '/og-image.png';
  const pageUrl = SITE_URL + path;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${title}</title>
  <meta name="description" content="${description}" />
  <link rel="canonical" href="${escapeHtml(pageUrl)}" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${escapeHtml(pageUrl)}" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:image" content="${escapeHtml(imageUrl)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:site_name" content="${escapeHtml(SITE_NAME)}" />
  <meta property="og:locale" content="en_US" />
  <meta property="twitter:card" content="summary_large_image" />
  <meta property="twitter:url" content="${escapeHtml(pageUrl)}" />
  <meta property="twitter:title" content="${title}" />
  <meta property="twitter:description" content="${description}" />
  <meta property="twitter:image" content="${escapeHtml(imageUrl)}" />
  <link rel="icon" type="image/png" sizes="32x32" href="${SITE_URL}/favicon-32.png" />
  <link rel="icon" type="image/png" sizes="48x48" href="${SITE_URL}/favicon-48.png" />
  <link rel="apple-touch-icon" sizes="180x180" href="${SITE_URL}/apple-touch-icon.png" />
  <link rel="manifest" href="${SITE_URL}/manifest.json" />
</head>
<body>
  <h1>${title}</h1>
  <p>${description}</p>
</body>
</html>`;
}

function prerenderMiddleware(req, res) {
  // Extract the page path from /api/og/PATH
  const pagePath = req.path.replace(/^\/api\/og/, '') || '/';
  const cleanPath = pagePath.replace(/\/+$/, '') || '/';
  res.set('Content-Type', 'text/html');
  res.send(renderMeta(cleanPath));
}

module.exports = prerenderMiddleware;
