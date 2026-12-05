import { createContext, useContext } from 'react';

// Route-change loading state, published by RouteLoader (App.jsx).
//   show: a page change is still loading (paint + its API requests)
//   mode: 'full'    → full-screen overlay (first app boot)
//         'content' → only the content area; Layout draws the loader inside
//                     <main> so the sidebar/header/bottom nav stay in place.
//         'game'    → a game page; GameLoader draws the loader inside the
//                     game container only.
export const RouteLoadingContext = createContext({ show: false, mode: 'full' });

export const useRouteLoading = () => useContext(RouteLoadingContext);
