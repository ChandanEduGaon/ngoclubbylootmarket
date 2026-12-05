// Game pages with a game container (not the /games list or the lottery page), plus Options Trade.
export const GAME_ROUTE = /^(?:\/games\/(?!lottery(?:\/|$))[^/]+|\/options-trade)\/?$/;

export const isGameRoute = (pathname) => GAME_ROUTE.test(pathname);
