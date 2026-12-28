export const THEME_STORAGE_KEY = "unisync-theme";

/**
 * Runs before first paint (inlined in layout.tsx) so the correct theme is
 * applied without a light-mode flash. A stored choice wins; otherwise the OS
 * preference is used.
 */
export const themeInitScript = `(function(){try{var s=localStorage.getItem("${THEME_STORAGE_KEY}");var d=s==="dark"||(s!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light";}catch(e){}})();`;
