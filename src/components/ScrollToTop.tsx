import { useEffect } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

/** Each new page opens at the top. Going back keeps the browser's own scroll position. */
export const ScrollToTop = () => {
  const { pathname } = useLocation();
  const nav = useNavigationType();
  useEffect(() => {
    if (nav !== "POP") window.scrollTo(0, 0);
  }, [pathname, nav]);
  return null;
};
